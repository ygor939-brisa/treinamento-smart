create extension if not exists pgcrypto;

create type public.user_role as enum ('admin', 'coordinator');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  email text not null unique,
  role public.user_role not null default 'coordinator',
  created_at timestamptz not null default now()
);

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  type text not null check (type in ('Melhoria', 'Elogio', 'Erro')),
  description text not null check (char_length(description) between 3 and 2000),
  created_at timestamptz not null default now()
);

create table public.knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Orientação',
  question text,
  answer text not null,
  keywords text[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.cosmo_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  messages jsonb not null default '[]'::jsonb,
  include_in_context boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.quick_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  note_type text not null check (note_type in ('free', 'plate')),
  content jsonb not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

alter table public.profiles enable row level security;
alter table public.suggestions enable row level security;
alter table public.knowledge_entries enable row level security;
alter table public.cosmo_conversations enable row level security;
alter table public.quick_notes enable row level security;

create policy "profile owner reads self" on public.profiles for select to authenticated using (id = auth.uid());
create policy "admins read profiles" on public.profiles for select to authenticated using (public.is_admin());
create policy "public submits suggestions" on public.suggestions for insert to anon, authenticated with check (true);
create policy "admins manage suggestions" on public.suggestions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "authenticated reads knowledge" on public.knowledge_entries for select to authenticated using (true);
create policy "admins manage knowledge" on public.knowledge_entries for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "users manage own conversations" on public.cosmo_conversations for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "admins read all conversations" on public.cosmo_conversations for select to authenticated using (public.is_admin());
create policy "users manage own notes" on public.quick_notes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
grant insert on public.suggestions to anon, authenticated;
grant select, delete on public.suggestions to authenticated;
grant select on public.knowledge_entries to authenticated;
grant insert, update, delete on public.knowledge_entries to authenticated;
grant select, insert, update, delete on public.cosmo_conversations to authenticated;
grant select, insert, update, delete on public.quick_notes to authenticated;
grant execute on function public.is_admin() to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, name, email, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    new.email,
    'coordinator'
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();
