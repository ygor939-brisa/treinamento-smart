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
    if (profile?.role !== "admin") return Response.json({ error: "Apenas administradores podem criar usuários." }, { status: 403, headers: cors });
    const { name, email, password, role } = await req.json();
    if (!['admin', 'coordinator'].includes(role)) return Response.json({ error: "Perfil inválido." }, { status: 400, headers: cors });
    const admin = createClient(url, service);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (error) throw error;
    const { error: profileError } = await admin.from("profiles").update({ name, email, role }).eq("id", data.user.id);
    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw profileError;
    }
    return Response.json({ user: { id: data.user.id, email: data.user.email } }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Falha ao criar usuário." }, { status: 400, headers: cors });
  }
});
