import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const respond = (data: object, status = 200) => Response.json(data, { status, headers: cors });
const key = (legacy: string, current: string) => Deno.env.get(legacy) || JSON.parse(Deno.env.get(current) || "{}").default;
const operationalRoles = ["operator", "supervisor"];
const profileFields = "id,name,email,role,base_id,portal_tabs,tabs_configured,portal_actions,must_change_password,shift_id,extra_base_ids,chat_visible";
const commonTabs = ["manuais","manuais-tecnologia","desbloqueio","analista","ferramenta-vgeo","ferramenta-nc-maker","ferramenta-sinal","mapa-risco","novidades","codigo-fonetico","sugestoes","received","history","anotacoes"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "Método inválido." }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const scoped = createClient(url, key("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS"), { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await scoped.auth.getUser();
    if (!user) return respond({ error: "Entre novamente no portal." }, 401);
    const { data: actor, error: actorError } = await scoped.from("profiles").select(profileFields).eq("id", user.id).single();
    if (actorError || !actor || actor.must_change_password) return respond({ error: "Perfil indisponível ou senha temporária pendente." }, 403);
    const isAdmin = actor.role === "admin";
    if ((!isAdmin && actor.role !== "coordinator") || (actor.tabs_configured && !actor.portal_tabs.includes("users"))) {
      return respond({ error: "Sem permissão para gerenciar usuários." }, 403);
    }

    const admin = createClient(url, key("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS"));
    const roles = isAdmin ? ["admin","coordinator", ...operationalRoles] : operationalRoles;
    const body = await req.json();
    const { action = "create", id, role, baseId = null, password, tabs, actions } = body;
    if (action === "list") {
      let query = admin.from("profiles").select(profileFields).order("name");
      if (!isAdmin) query = query.in("role", operationalRoles);
      const { data, error } = await query.range(0, 999);
      if (error) throw error;
      return respond({ users: data });
    }

    if (["update", "password", "delete"].includes(action)) {
      const { data: target, error } = await admin.from("profiles").select("role").eq("id", id).single();
      if (error || !target || id === user.id || !roles.includes(target.role)) {
        return respond({ error: "O seu perfil não pode alterar esse usuário." }, 403);
      }
      if (action === "delete") {
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) throw error;
        return respond({ deleted:true });
      }
      if (action === "password") {
        if (typeof password !== "string" || password.length < 8) return respond({ error: "Use uma senha com pelo menos 8 caracteres." }, 400);
        const { error: passwordError } = await admin.auth.admin.updateUserById(id, { password });
        if (passwordError) throw passwordError;
        const { error: flagError } = await admin.from("profiles").update({must_change_password:true}).eq("id",id);
        if (flagError) throw flagError;
        return respond({ updated: true });
      }
    } else if (action !== "create") {
      return respond({ error: "Ação inválida." }, 400);
    }

    if (!roles.includes(role)) return respond({ error: "Perfil inválido para este acesso." }, 403);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 80) return respond({ error: "Informe um nome de 2 a 80 caracteres." }, 400);
    const limitedRole = operationalRoles.includes(role);
    if (limitedRole && !baseId) return respond({ error: "Cadastre e selecione uma base para Operador ou Supervisor." }, 400);
    if (baseId) {
      const { data: base, error: baseError } = await scoped.from("operation_bases").select("id").eq("id", baseId).is("archived_at",null).maybeSingle();
      if (baseError) throw baseError;
      if (!base) return respond({ error: "Selecione uma base ativa." }, 400);
    }
    const allowed = [...commonTabs, ...['espelhamento',...(role !== 'operator' ? ['extras','trocas','faltas-geral'] : []),...(role === 'supervisor' ? ['faltas'] : []),...(!limitedRole ? ['gestao-dashboard'] : [])], ...(role !== "supervisor" ? ["register"] : []), ...(!limitedRole ? ["bases","users"] : []), ...(role === "admin" ? ["content","sugestoes-recebidas"] : [])];
    if (tabs !== undefined && (!Array.isArray(tabs) || !tabs.every((tab) => allowed.includes(tab)))) {
      return respond({ error: "Uma ou mais abas são incompatíveis com o perfil selecionado." }, 400);
    }
    const actionAreas: Record<string,string> = { keyboard:"manuais",technology:"manuais-tecnologia","risk-map":"mapa-risco",news:"novidades",cosmo:"analista",shifts:"bases",unlock:"desbloqueio" };
    if (actions !== undefined && (!Array.isArray(actions) || !Array.isArray(tabs) ||
      !actions.every((value) => Object.hasOwn(actionAreas,value) && tabs.includes(actionAreas[value]) && (value !== "shifts" || !limitedRole)))) {
      return respond({ error: "Confira as permissões de adicionar nas abas selecionadas." }, 400);
    }
    const extras = body.extraBaseIds ?? [];
    if (!Array.isArray(extras) || extras.length > 30) return respond({error:"Selecione até 30 bases adicionais."},400);
    const extraBaseIds = [...new Set(extras)].filter(value => value !== baseId);
    if (extraBaseIds.length) {
      const {data: bases,error} = await scoped.from("operation_bases").select("id").in("id",extraBaseIds).is("archived_at",null);
      if (error || bases?.length !== extraBaseIds.length) return respond({error:"Confira as bases adicionais."},400);
    }
    const attrs = { name, role, base_id: baseId, extra_base_ids:extraBaseIds, shift_id:body.shiftId || null, portal_tabs: tabs === undefined ? [] : [...new Set(tabs)],
      ...(typeof body.chatVisible === "boolean" ? {chat_visible:body.chatVisible} : {}),
      tabs_configured: tabs !== undefined, ...(actions === undefined ? {} : { portal_actions:[...new Set(actions)] }) };
    if (action === "update") {
      const { data, error } = await admin.from("profiles").update(attrs).eq("id", id).in("role", roles).select(profileFields).single();
      if (error) throw error;
      return respond({ user: data });
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || typeof password !== "string" || password.length < 8) {
      return respond({ error: "Informe o e-mail e uma senha com pelo menos 8 caracteres." }, 400);
    }
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (error) throw error;
    const { data: profile, error: profileError } = await admin.from("profiles").update({ ...attrs, email, must_change_password:true }).eq("id", data.user.id).select(profileFields).single();
    if (profileError) {
      const { error: rollbackError } = await admin.auth.admin.deleteUser(data.user.id);
      if (rollbackError) console.error("Não foi possível remover a conta após erro de perfil.");
      throw profileError;
    }
    return respond({ user: profile });
  } catch (error) {
    const detail = error as { message?: string; code?: string };
    if (detail.code === "email_exists" || detail.code === "user_already_exists") return respond({ error: "Já existe uma conta com esse e-mail." }, 409);
    return respond({ error: detail.message || "Falha ao gerenciar usuário." }, 400);
  }
});
