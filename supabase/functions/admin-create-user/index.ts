import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const readKey = (legacyName: string, modernName: string) => {
  const legacy = Deno.env.get(legacyName);
  if (legacy) return legacy;
  return JSON.parse(Deno.env.get(modernName) || "{}").default;
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") || "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = readKey("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
    const service = readKey("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
    const scoped = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await scoped.auth.getUser();
    if (!user) return Response.json({ error: "Não autorizado." }, { status: 401, headers: cors });
    const { data: profile } = await scoped.from("profiles").select("role").eq("id", user.id).single();
    const isAdmin = profile?.role === "admin";
    if (!isAdmin && profile?.role !== "coordinator") return Response.json({ error: "Sem permissão para criar usuários." }, { status: 403, headers: cors });
    const { name, email, password, role, baseId = null, tabs = [] } = await req.json();
    const limitedRole = role === "operator" || role === "supervisor";
    if (!limitedRole && !(isAdmin && ["admin", "coordinator"].includes(role))) {
      return Response.json({ error: "Perfil inválido para este acesso." }, { status: 403, headers: cors });
    }
    const allowedTabs = role === "operator" ? ["history", "register"] : ["history"];
    if (limitedRole && (!baseId || !Array.isArray(tabs) || !tabs.length || !tabs.every((tab) => allowedTabs.includes(tab)))) {
      return Response.json({ error: "Selecione uma base e abas válidas." }, { status: 400, headers: cors });
    }
    const admin = createClient(url, service);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (error) throw error;
    const { error: profileError } = await admin.from("profiles").update({
      name, email, role, base_id: limitedRole ? baseId : null, portal_tabs: limitedRole ? [...new Set(tabs)] : [],
    }).eq("id", data.user.id).select("id").single();
    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw profileError;
    }
    return Response.json({ user: { id: data.user.id, email: data.user.email } }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Falha ao criar usuário." }, { status: 400, headers: cors });
  }
});
