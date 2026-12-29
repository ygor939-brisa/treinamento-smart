(function () {
  const config = window.SMART_RISK_CONFIG || {};
  const configured = Boolean(config.supabaseUrl && config.supabasePublishableKey && window.supabase?.createClient);
  const client = configured
    ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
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
      const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
      if (error) throw error;
      const profile = await profileFor(data.user.id);
      return { session: data.session, user: data.user, profile };
    },
    async signOut() {
      const { error } = await requireClient().auth.signOut();
      if (error) throw error;
    },
    async currentUser() {
      if (!client) return null;
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) return null;
      return { user: data.user, profile: await profileFor(data.user.id) };
    },
    async askCosmo(question, conversation = [], references = []) {
      const data = await invoke("cosmo-chat", { question, conversation, references });
      return data?.answer || null;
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
      const { data, error } = await requireClient().from("suggestions").select("id,name,type,description,created_at").order("created_at", { ascending: false });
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
