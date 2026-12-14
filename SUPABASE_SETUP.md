# Supabase + NVIDIA — configuração

## 1. Vincular o projeto

```powershell
supabase login
supabase link --project-ref SEU_PROJECT_REF
supabase db push
```

## 2. Criar o primeiro administrador

Crie o usuário em **Authentication > Users** no painel do Supabase. Depois execute no SQL Editor, trocando o e-mail:

```sql
update public.profiles set role = 'admin' where email = 'seu-email@smartrisk.com.br';
```

## 3. Configurar o navegador

Preencha `supabase-config.js` com a URL e a **Publishable key** do projeto. Nunca use uma secret key ou service role no navegador.

## 4. Guardar a NVIDIA com segurança

```powershell
supabase secrets set NVIDIA_API_KEY=nvapi-SUA_CHAVE
supabase secrets set NVIDIA_MODEL=meta/llama-3.1-8b-instruct
supabase secrets set NVIDIA_ENDPOINT=https://integrate.api.nvidia.com/v1/chat/completions
```

## 5. Publicar as funções

```powershell
supabase functions deploy cosmo-chat
supabase functions deploy admin-create-user
supabase functions deploy admin-delete-user
```

As funções exigem uma sessão válida do Supabase. A chave da NVIDIA fica somente nos secrets da Edge Function.
