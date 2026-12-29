alter table public.profiles add column must_change_password boolean not null default false,
  add column shift_id uuid references public.operation_shifts(id),
  add column extra_base_ids uuid[] not null default '{}';
alter table public.profiles drop constraint profiles_portal_tabs_check;
alter table public.profiles add constraint profiles_portal_tabs_check check (
  portal_tabs <@ array['manuais','manuais-tecnologia','desbloqueio','analista','ferramenta-vgeo','ferramenta-nc-maker','ferramenta-sinal','mapa-risco','novidades','codigo-fonetico','sugestoes','register','received','history','bases','users','content','espelhamento','faltas','faltas-geral','extras','trocas','gestao-dashboard']::text[]
);
create function public.finish_temporary_password() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.encrypted_password is distinct from new.encrypted_password then
    update public.profiles set must_change_password=false where id=new.id;
  end if;
  return new;
end $$;
create trigger finish_temporary_password after update of encrypted_password on auth.users
  for each row execute function public.finish_temporary_password();

create function public.shift_scope(target uuid, historical boolean) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.profiles p join public.operation_bases b on b.id=target
  where p.id=auth.uid() and not p.must_change_password and (
    (p.role::text in ('admin','coordinator') and (historical or b.archived_at is null))
    or ((p.base_id=target or target=any(p.extra_base_ids)) and
         (b.archived_at is null or (historical and p.role::text='supervisor')))
  )
 )
$$;
revoke all on function public.shift_scope(uuid,boolean) from public,anon;
grant execute on function public.shift_scope(uuid,boolean) to authenticated;
drop policy "bases visibles na operacao" on public.operation_bases;
create policy "bases do acesso" on public.operation_bases for select to authenticated using (public.shift_scope(id,true));
drop policy "historico autorizado por base" on public.shift_handovers;
create policy "historico autorizado por base" on public.shift_handovers for select to authenticated using (
 public.shift_scope(base_id,true) and (public.has_operation_tab('history') or public.has_operation_tab('register')
 or (public.has_operation_tab('received') and author_id is distinct from auth.uid()))
);
drop policy "registro autorizado por base" on public.shift_handovers;
create policy "registro autorizado por base" on public.shift_handovers for insert to authenticated with check (
 author_id=auth.uid() and public.has_operation_tab('register') and public.shift_scope(base_id,false)
);
grant update (summary,pending,vehicles) on public.shift_handovers to authenticated;
create policy "edicao da passagem" on public.shift_handovers for update to authenticated using (
 public.shift_scope(base_id,true) and (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role::text in ('supervisor','coordinator','admin'))
 or (author_id=auth.uid() and created_at >= now()-interval '2 hours'))
);
create trigger validate_handover_changes before update of summary,pending,vehicles on public.shift_handovers
 for each row when (old.shift_id is not null) execute function public.validate_shift_handover();

create table public.staff_events (
 id uuid primary key default gen_random_uuid(),
 kind text not null check (kind in ('faltas','extras','trocas')),
 operator_name text not null check (length(trim(operator_name)) between 2 and 100),
 shift_id uuid not null references public.operation_shifts(id),
 event_at timestamptz not null,
 reason text not null default '' check (length(reason)<=2000),
 quantity int not null default 1 check (quantity between 1 and 365),
 communicated boolean,
 partner_name text,
 partner_shift_id uuid references public.operation_shifts(id),
 partner_at timestamptz,
 author_id uuid default auth.uid() references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 check (kind<>'faltas' or (length(trim(reason))>=2 and communicated is not null)),
 check (kind<>'trocas' or (length(trim(coalesce(partner_name,'')))>=2 and partner_shift_id is not null and partner_at is not null))
);
create index on public.staff_events(kind,event_at desc);
alter table public.staff_events enable row level security;
revoke all on public.staff_events from anon,authenticated;
grant select on public.staff_events to authenticated;
grant insert (kind,operator_name,shift_id,event_at,reason,quantity,communicated,partner_name,partner_shift_id,partner_at) on public.staff_events to authenticated;
grant update (operator_name,shift_id,event_at,reason,quantity,communicated,partner_name,partner_shift_id,partner_at) on public.staff_events to authenticated;
create function public.staff_event_access(event_kind text, event_shift uuid, writing boolean)
returns boolean language sql stable security invoker set search_path='' as $$
select exists(select 1 from public.profiles p where p.id=auth.uid() and not p.must_change_password and
 p.role::text in ('supervisor','coordinator','admin') and (
 case when event_kind='faltas' then
   case when writing then p.role::text='supervisor' and p.shift_id=event_shift and (not p.tabs_configured or 'faltas'=any(p.portal_tabs))
   else (p.role::text in ('admin','coordinator') and (not p.tabs_configured or p.portal_tabs && array['faltas-geral','gestao-dashboard']))
     or (p.role::text='supervisor' and (
       (p.shift_id=event_shift and (not p.tabs_configured or 'faltas'=any(p.portal_tabs))) or 'faltas-geral'=any(p.portal_tabs))) end
 else not p.tabs_configured or event_kind=any(p.portal_tabs) or (not writing and p.role::text in ('admin','coordinator') and 'gestao-dashboard'=any(p.portal_tabs))
 end))
$$;
revoke all on function public.staff_event_access(text,uuid,boolean) from public,anon;
grant execute on function public.staff_event_access(text,uuid,boolean) to authenticated;
create policy "histórico de gestão" on public.staff_events for select to authenticated using (public.staff_event_access(kind,shift_id,false));
create policy "registro de gestão" on public.staff_events for insert to authenticated with check (author_id=auth.uid() and public.staff_event_access(kind,shift_id,true));
create policy "edição de gestão" on public.staff_events for update to authenticated using (
 public.staff_event_access(kind,shift_id,false) and (
 public.can_manage_bases() or (author_id=auth.uid() and public.staff_event_access(kind,shift_id,true)
 and created_at>=now()-case when kind='trocas' then interval '48 hours' else interval '24 hours' end)
 )) with check (public.staff_event_access(kind,shift_id,false) and (public.can_manage_bases() or public.staff_event_access(kind,shift_id,true)));
create function public.limit_cosmo_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,2012));
 delete from public.cosmo_conversations where id in (
  select id from public.cosmo_conversations where user_id=new.user_id order by created_at desc,id desc offset 2
 );
 return new;
end $$;
create trigger limit_cosmo_history after insert on public.cosmo_conversations for each row execute function public.limit_cosmo_history();

create or replace function public.validate_shift_handover() returns trigger
language plpgsql set search_path = ''
as $$
declare plate_data jsonb;
begin
  if tg_op = 'INSERT' then
  if not exists (select 1 from public.operation_bases where id=new.base_id and archived_at is null) then
    raise exception 'Escolha uma base ativa.';
  end if;
  if new.shift_id is null then raise exception 'Selecione um plantão cadastrado.'; end if;
  new.shift := (select name from public.operation_shifts where id=new.shift_id and archived_at is null);
  if new.shift is null then raise exception 'Escolha um plantão ativo.'; end if;
  end if;
  if jsonb_typeof(new.vehicles) <> 'array' or jsonb_array_length(new.vehicles) > 50 then
    raise exception 'Informe até 50 veículos.'; end if;
  if length(trim(new.summary)) < 3 and jsonb_array_length(new.vehicles) = 0 then
    raise exception 'Informe um veículo ou escreva um resumo.';
  end if;
  for plate_data in select value from jsonb_array_elements(new.vehicles) loop
    if coalesce(plate_data->>'plate','') !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
       or length(trim(coalesce(plate_data->>'carrier',''))) not between 2 and 120
       or length(coalesce(plate_data->>'summary','')) > 500 then
      raise exception 'Confira a placa, a transportadora e o resumo do veículo.';
    end if;
  end loop;
  return new;
end;
$$;
alter table public.portal_publications add column document_kind text not null default 'manual' check (document_kind in ('manual','procedure'));
grant insert (document_kind) on public.portal_publications to authenticated;
grant update (title,description,technology,document_kind), delete on public.portal_publications to authenticated;
create policy "editores atualizam publicacoes" on public.portal_publications for update to authenticated using (public.can_publish(category)) with check (public.can_publish(category));
create policy "editores removem publicacoes" on public.portal_publications for delete to authenticated using (public.can_publish(category));
create policy "editores atualizam contexto" on public.knowledge_entries for update to authenticated using (public.can_publish('cosmo')) with check (public.can_publish('cosmo'));
create policy "editores removem contexto" on public.knowledge_entries for delete to authenticated using (public.can_publish('cosmo'));
alter table public.portal_publications drop constraint portal_publications_category_check;
alter table public.portal_publications add constraint portal_publications_category_check check (category in ('keyboard','technology','risk-map','news','unlock'));
alter table public.profiles drop constraint profiles_portal_actions_check;
alter table public.profiles add constraint profiles_portal_actions_check check (portal_actions <@ array['keyboard','technology','risk-map','news','cosmo','shifts','unlock']::text[]);
create or replace function public.can_publish(area text) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select coalesce((select
    case when area = 'shifts' and role::text not in ('admin','coordinator') then false
      when portal_actions is null then role::text in ('admin','coordinator') and
        (not tabs_configured or (case area when 'keyboard' then 'manuais' when 'technology' then 'manuais-tecnologia'
           when 'risk-map' then 'mapa-risco' when 'news' then 'novidades' when 'unlock' then 'desbloqueio' when 'cosmo' then 'analista' else 'bases' end) = any(portal_tabs))
      else area = any(portal_actions) and
        ((case area when 'keyboard' then 'manuais' when 'technology' then 'manuais-tecnologia'
           when 'risk-map' then 'mapa-risco' when 'news' then 'novidades' when 'unlock' then 'desbloqueio' when 'cosmo' then 'analista' else 'bases' end) = any(portal_tabs))
    end from public.profiles where id = auth.uid()), false)
$$;
create policy "editores consultam arquivos da aba" on storage.objects for select to authenticated
 using (bucket_id='portal-publications' and public.can_publish(split_part(name,'/',1)));
create policy "editores limpam arquivos despublicados" on storage.objects for delete to authenticated
 using (bucket_id='portal-publications' and public.can_publish(split_part(name,'/',1))
   and not exists (select 1 from public.portal_publications p where p.object_path=name));
