alter table public.team_chat_messages add column read_at timestamptz;

drop function public.team_chat_contacts();
create function public.team_chat_contacts()
returns table (id uuid, name text, role text, online boolean, unread integer,has_conversation boolean)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select role::text as role from public.profiles where id=auth.uid() and not must_change_password
  ), received as (
    select sender_id, count(*) filter (where read_at is null)::integer as unread
    from public.team_chat_messages where recipient_id=auth.uid() group by sender_id
  ), sent as (
    select distinct recipient_id from public.team_chat_messages where sender_id=auth.uid()
  )
  select p.id,p.name::text,p.role::text,coalesce(s.seen_at > now()-interval '90 seconds',false),coalesce(r.unread,0),r.sender_id is not null or sent.recipient_id is not null
  from public.profiles p cross join me
  left join public.team_chat_presence s on p.id=s.user_id
  left join received r on p.id=r.sender_id
  left join sent on p.id=sent.recipient_id
  where p.id<>auth.uid() and not p.must_change_password
    and (me.role in ('admin','coordinator','supervisor') or p.role::text in ('admin','coordinator','supervisor'))
    and (s.seen_at > now()-interval '90 seconds' or r.sender_id is not null or sent.recipient_id is not null)
  order by 5 desc,4 desc,p.name,p.id;
$$;

create or replace function public.team_chat_send(peer uuid, message text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.team_chat_contacts() c where c.id=peer and c.online) then
    raise exception 'Contato indisponível.';
  end if;
  insert into public.team_chat_messages (sender_id,recipient_id,body)
  values (auth.uid(),peer,btrim(message));
end;
$$;

create function public.team_chat_read(peer uuid, through_time timestamptz)
returns void language sql security definer set search_path = ''
as $$
  update public.team_chat_messages set read_at=now()
  where sender_id=peer and recipient_id=auth.uid() and read_at is null and created_at<=through_time
    and exists (select 1 from public.team_chat_contacts() c where c.id=peer);
$$;
revoke all on function public.team_chat_contacts(),public.team_chat_read(uuid,timestamptz) from public,anon;
grant execute on function public.team_chat_contacts(),public.team_chat_read(uuid,timestamptz) to authenticated;

create table public.handover_recipients (
  handover_id uuid not null references public.shift_handovers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key(handover_id,user_id)
);
alter table public.handover_recipients enable row level security;
revoke all on public.handover_recipients from public,anon,authenticated;

create function public.snapshot_handover_recipients() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.handover_recipients(handover_id,user_id)
  select new.id,p.id from public.profiles p
  where p.role::text='operator' and (p.base_id=new.base_id or new.base_id=any(p.extra_base_ids));
  return new;
end;
$$;
revoke all on function public.snapshot_handover_recipients() from public,anon,authenticated;
create trigger snapshot_handover_recipients after insert on public.shift_handovers
for each row execute function public.snapshot_handover_recipients();
insert into public.handover_recipients(handover_id,user_id)
select h.id,p.id from public.shift_handovers h join public.profiles p
  on p.role::text='operator' and (p.base_id=h.base_id or h.base_id=any(p.extra_base_ids))
where h.created_at >= now()-interval '24 hours';

drop policy "historico autorizado por base" on public.shift_handovers;
create policy "historico autorizado por base" on public.shift_handovers for select to authenticated using (
  public.shift_scope(base_id,true) and (public.has_operation_tab('history') or (author_id=auth.uid() and public.has_operation_tab('register')))
);

create function public.list_received_handovers()
returns table (id uuid,base_id uuid,base_name text,shift_id uuid,shift text,summary text,pending text,
  author_id uuid,author_name text,created_at timestamptz,vehicles jsonb)
language sql stable security definer set search_path = ''
as $$
 select h.id,h.base_id,b.name::text,h.shift_id,h.shift,h.summary,h.pending,h.author_id,h.author_name,h.created_at,h.vehicles
 from public.shift_handovers h join public.operation_bases b on b.id=h.base_id
 join public.profiles p on p.id=auth.uid() and not p.must_change_password
 where public.has_operation_tab('received') and h.created_at >= now()-interval '24 hours' and (
    p.role::text in ('admin','coordinator')
    or (p.role::text='supervisor' and h.shift_id=p.shift_id)
    or (p.role::text='operator' and h.author_id is distinct from p.id and b.archived_at is null and
      (p.base_id=h.base_id or h.base_id=any(p.extra_base_ids) or exists (
        select 1 from public.handover_recipients r where r.handover_id=h.id and r.user_id=p.id)))
 )
 order by h.created_at desc,h.id desc;
$$;
revoke all on function public.list_received_handovers() from public,anon;
grant execute on function public.list_received_handovers() to authenticated;

create or replace function public.staff_event_access(event_kind text,event_shift uuid,writing boolean)
returns boolean language sql stable security invoker set search_path='' as $$
select exists(select 1 from public.profiles p where p.id=auth.uid() and not p.must_change_password
 and p.role::text in ('supervisor','coordinator','admin') and (
 case when event_kind='faltas' then
   (p.role::text in ('admin','coordinator') and (not p.tabs_configured or 'faltas-geral'=any(p.portal_tabs) or (not writing and 'gestao-dashboard'=any(p.portal_tabs))))
   or (p.role::text='supervisor' and ((p.shift_id=event_shift and (not p.tabs_configured or 'faltas'=any(p.portal_tabs)))
   or (not writing and 'faltas-geral'=any(p.portal_tabs))))
 else not p.tabs_configured or event_kind=any(p.portal_tabs) or (not writing and p.role::text in ('admin','coordinator') and 'gestao-dashboard'=any(p.portal_tabs))
 end))
$$;

alter table public.profiles drop constraint profiles_portal_tabs_check;
alter table public.profiles add constraint profiles_portal_tabs_check check (
  portal_tabs <@ array['manuais','manuais-tecnologia','desbloqueio','analista','ferramenta-vgeo','ferramenta-nc-maker','ferramenta-sinal','mapa-risco','novidades','codigo-fonetico','sugestoes','register','received','history','bases','users','content','espelhamento','faltas','faltas-geral','extras','trocas','gestao-dashboard','sugestoes-recebidas']::text[]
);
update public.profiles set portal_tabs=array_append(portal_tabs,'sugestoes-recebidas') where role::text='admin' and tabs_configured
and not ('sugestoes-recebidas'=any(portal_tabs));
