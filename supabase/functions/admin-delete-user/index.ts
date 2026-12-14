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
    if (profile?.role !== "admin") return Response.json({ error: "Apenas administradores podem excluir usuários." }, { status: 403, headers: cors });
    const { id } = await req.json();
    if (!id || id === user.id) return Response.json({ error: "Não é possível excluir o próprio usuário." }, { status: 400, headers: cors });
    const admin = createClient(url, service);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
    return Response.json({ ok: true }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Falha ao excluir usuário." }, { status: 400, headers: cors });
  }
});
