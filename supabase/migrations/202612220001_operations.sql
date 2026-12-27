alter type public.user_role add value if not exists 'operator';
alter type public.user_role add value if not exists 'supervisor';

create table public.operation_bases (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 2 and 80)
);
alter table public.profiles add column base_id uuid references public.operation_bases(id);
alter table public.profiles add column portal_tabs text[] not null default '{}'
  check (portal_tabs <@ array['history', 'register']::text[]);

create table public.shift_handovers (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references public.operation_bases(id),
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
  author_name text not null default '',
  shift text not null check (shift in ('Manhã','Tarde','Noite')),
  summary text not null check (char_length(trim(summary)) between 3 and 4000),
  pending text not null default '' check (char_length(pending) <= 4000),
  created_at timestamptz not null default now()
);
create index on public.shift_handovers (base_id, created_at desc);

create function public.can_manage_bases() returns boolean
language sql stable security invoker set search_path = ''
as $$ select exists (select 1 from public.profiles where id = auth.uid() and role::text in ('admin','coordinator')) $$;

create function public.set_handover_author() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.author_name := (select name from public.profiles where id = auth.uid());
  return new;
end;
$$;
create trigger set_handover_author before insert on public.shift_handovers
for each row execute function public.set_handover_author();

alter table public.operation_bases enable row level security;
alter table public.shift_handovers enable row level security;
revoke all on public.operation_bases, public.shift_handovers from anon, authenticated;
grant select, insert on public.operation_bases to authenticated;
grant select on public.shift_handovers to authenticated;
grant insert (base_id, shift, summary, pending) on public.shift_handovers to authenticated;

create policy "bases visibles na operacao" on public.operation_bases for select to authenticated using (
  public.can_manage_bases() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.base_id = operation_bases.id)
);
create policy "gestores cadastram bases" on public.operation_bases for insert to authenticated with check (public.can_manage_bases());
create policy "historico autorizado por base" on public.shift_handovers for select to authenticated using (
  public.can_manage_bases() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.base_id = shift_handovers.base_id
    and p.role::text in ('operator','supervisor') and 'history' = any(p.portal_tabs)
  )
);
create policy "registro autorizado por base" on public.shift_handovers for insert to authenticated with check (
  author_id = auth.uid() and (public.can_manage_bases() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.base_id = shift_handovers.base_id
    and p.role::text = 'operator' and 'register' = any(p.portal_tabs)
  ))
);

create table public.cosmo_public_limits (
  bucket text primary key,
  starts_at timestamptz not null,
  calls integer not null
);
alter table public.cosmo_public_limits enable row level security;
revoke all on public.cosmo_public_limits from anon, authenticated;

create function public.reserve_cosmo_public_call() returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  current_time_utc timestamptz := statement_timestamp();
begin
  perform pg_advisory_xact_lock(59281724);
  if exists (
    select 1 from public.cosmo_public_limits
    where (bucket = 'minute' and starts_at = date_trunc('minute', current_time_utc) and calls >= 8)
       or (bucket = 'day' and starts_at = date_trunc('day', current_time_utc, 'UTC') and calls >= 120)
  ) then return false; end if;
  insert into public.cosmo_public_limits as limits (bucket, starts_at, calls)
  values ('minute', date_trunc('minute', current_time_utc), 1),
         ('day', date_trunc('day', current_time_utc, 'UTC'), 1)
  on conflict (bucket) do update set starts_at = excluded.starts_at,
    calls = case when limits.starts_at = excluded.starts_at then limits.calls + 1 else 1 end;
  return true;
end;
$$;
revoke all on function public.reserve_cosmo_public_call() from public, anon, authenticated;
grant execute on function public.reserve_cosmo_public_call() to service_role;
