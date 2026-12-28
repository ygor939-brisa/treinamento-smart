alter table public.profiles add column tabs_configured boolean not null default false;
alter table public.profiles drop constraint if exists profiles_portal_tabs_check;
alter table public.profiles add constraint profiles_portal_tabs_check check (
  portal_tabs <@ array['manuais','manuais-tecnologia','desbloqueio','analista','ferramenta-vgeo','ferramenta-nc-maker','ferramenta-sinal','mapa-risco','novidades','codigo-fonetico','sugestoes','register','received','history','bases','users','content']::text[]
);

create function public.has_operation_tab(tab text) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select coalesce((select case
    when role::text = 'supervisor' and tab = 'register' then false
    when role::text not in ('admin','coordinator') and tab in ('bases','users','content') then false
    when role::text <> 'admin' and tab = 'content' then false
    when tabs_configured then tab = any(portal_tabs)
    when role::text in ('admin','coordinator') then true
    when tab = 'received' then 'history' = any(portal_tabs)
    else tab = any(portal_tabs)
  end from public.profiles where id = auth.uid()), false)
$$;

revoke all on function public.has_operation_tab(text) from public, anon;
grant execute on function public.has_operation_tab(text) to authenticated;

drop policy "gestores cadastram bases" on public.operation_bases;
create policy "gestores cadastram bases" on public.operation_bases for insert to authenticated
  with check (public.can_manage_bases() and public.has_operation_tab('bases'));

drop policy "historico autorizado por base" on public.shift_handovers;
create policy "historico autorizado por base" on public.shift_handovers for select to authenticated using (
  (public.has_operation_tab('history') or (public.has_operation_tab('received') and author_id is distinct from auth.uid()))
  and (public.can_manage_bases() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.base_id = shift_handovers.base_id
  ))
);

drop policy "registro autorizado por base" on public.shift_handovers;
create policy "registro autorizado por base" on public.shift_handovers for insert to authenticated with check (
  author_id = auth.uid() and public.has_operation_tab('register')
  and (public.can_manage_bases() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.base_id = shift_handovers.base_id
    and p.role::text = 'operator'
  ))
);
