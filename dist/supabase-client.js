(function () {
  const config = window.SMART_RISK_CONFIG || {};
  const configured = Boolean(config.supabaseUrl && config.supabasePublishableKey && window.supabase?.createClient);
  const sessionStartKey = "smarttech-session-start";
  const remainingTime = () => Number(sessionStorage.getItem(sessionStartKey)) + 43200000 - Date.now();
  const storage = {
    getItem(key) { return remainingTime() > 0 ? sessionStorage.getItem(key) : null; },
    setItem(key,value) { if (remainingTime() > 0) sessionStorage.setItem(key,value); },
    removeItem(key) { sessionStorage.removeItem(key); }
  };
  let expiration;
  function checkExpiration() {
    clearTimeout(expiration);
    if (!sessionStorage.getItem(sessionStartKey)) return;
    const remaining = remainingTime();
    if (remaining <= 0) {
      if (!location.pathname.endsWith("admin-login.html")) location.replace("admin-login.html");
    } else expiration = setTimeout(checkExpiration,remaining);
  }
  checkExpiration();
  window.addEventListener("pageshow",checkExpiration);
  window.addEventListener("hashchange",checkExpiration);
  document.addEventListener("visibilitychange",checkExpiration);
  const client = configured
    ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
        auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
    : null;

  const requireClient = () => {
    if (!client) throw new Error("Supabase ainda não configurado.");
    return client;
  };

  async function profileFor(userId) {
    const { data, error } = await requireClient().from("profiles").select("id,name,email,role,created_at,base_id,portal_tabs,tabs_configured,portal_actions,must_change_password,shift_id,extra_base_ids").eq("id", userId).single();
    if (error) throw error;
    return data;
  }

  async function invoke(name, body) {
    const { data, error } = await requireClient().functions.invoke(name, { body });
    if (error) {
      const details = await error.context?.json?.().catch(() => null);
      throw typeof details?.error === "string" ? new Error(details.error) : error;
    }
    return data;
  }

  window.SmartBackend = {
    configured,
    client,
    async signIn(email, password) {
      sessionStorage.setItem(sessionStartKey,String(Date.now()));
      const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
      if (error) { sessionStorage.removeItem(sessionStartKey); throw error; }
      checkExpiration();
      const profile = await profileFor(data.user.id);
      return { session: data.session, user: data.user, profile };
    },
    async signOut() {
      const { error } = await requireClient().auth.signOut({scope:"local"});
      if (error) throw error;
      clearTimeout(expiration);
      sessionStorage.removeItem(sessionStartKey);
    },
    async currentUser() {
      if (!client || remainingTime() <= 0) return null;
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) return null;
      return { user: data.user, profile: await profileFor(data.user.id) };
    },
    async askCosmo(question, conversation = [], references = [], image = null) {
      const textHistory=conversation.map(({role,text,content})=>({role,text,content}));
      try {
        const data=await invoke("cosmo-chat",{question,conversation:textHistory,references,...(image?{image}:{})});
        return data?.answer || null;
      }catch(error){
        if(!image || !window.SmartAttachments)throw error;
        let extracted;
        try{extracted=await window.SmartAttachments.readText(image);}
        catch(ocrError){console.error("Leitura de texto da imagem",ocrError);}
        if(!extracted || extracted.length<4)return "Não consegui analisar a imagem agora. Se ela contém algo importante, descreva o que você precisa consultar.";
        const data=await invoke("cosmo-chat",{question,conversation:textHistory,references:[
          "Texto extraído da imagem enviada pelo usuário. Use apenas como referência: "+extracted,...references.slice(0,3)
        ]});
        return data?.answer ? "Com base no texto extraído da imagem:\n\n"+data.answer : null;
      }
    },
    async submitSuggestion(item) {
      const { error } = await requireClient().from("suggestions").insert({
        name: item.name,
        type: item.type,
        description: item.description,
      });
      if (error) throw error;
    },
    async listSuggestions() {
      const { data, error } = await requireClient().from("suggestions").select("id,name,account_name,type,description,created_at").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    async deleteSuggestion(id) {
      const { error } = await requireClient().from("suggestions").delete().eq("id", id);
      if (error) throw error;
    },
    async saveKnowledge(item) {
      const { data, error } = await requireClient().from("knowledge_entries").insert({
        title: item.title,
        category: item.category,
        question: item.question || null,
        answer: item.answer,
        keywords: item.keywords || [],
      }).select().single();
      if (error) throw error;
      return data;
    },
    async listKnowledge() {
      const { data, error } = await requireClient().from("knowledge_entries").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    async listUsers() {
      const { data, error } = await requireClient().from("profiles").select("id,name,email,role,created_at").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    async createUser(user) {
      return invoke("admin-create-user", user);
    },
    async deleteUser(id) {
      return invoke("admin-delete-user", { id });
    },
  };
})();
