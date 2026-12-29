alter table public.profiles add column chat_visible boolean not null default false;

create table public.team_chat_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  seen_at timestamptz not null
);

create table public.team_chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index team_chat_sender_idx on public.team_chat_messages (sender_id, recipient_id, created_at desc);
create index team_chat_recipient_idx on public.team_chat_messages (recipient_id, sender_id, created_at desc);
alter table public.team_chat_presence enable row level security;
alter table public.team_chat_messages enable row level security;
revoke all on public.team_chat_presence, public.team_chat_messages from public, anon, authenticated;
grant select on public.team_chat_messages to authenticated;
create policy team_chat_own_messages on public.team_chat_messages for select to authenticated
using ((select auth.uid()) in (sender_id, recipient_id) and exists (
  select 1 from public.profiles p where p.id = (select auth.uid()) and not p.must_change_password
));

create function public.team_chat_contacts()
returns table (id uuid, name text, role text, online boolean, has_conversation boolean)
language sql stable security definer set search_path = ''
as $$
  with peers as (
    select recipient_id as peer from public.team_chat_messages where sender_id = auth.uid()
    union
    select sender_id from public.team_chat_messages where recipient_id = auth.uid()
  )
  select p.id, p.name::text, p.role::text,
    coalesce(s.seen_at > now() - interval '90 seconds', false),
    peers.peer is not null
  from public.profiles p
  left join public.team_chat_presence s on s.user_id = p.id
  left join peers on peers.peer = p.id
  where p.id <> auth.uid() and not p.must_change_password
    and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.must_change_password)
    and (peers.peer is not null or (
      (p.role::text in ('admin','coordinator','supervisor') or p.chat_visible)
       and s.seen_at > now() - interval '90 seconds'
    ))
  order by 4 desc, p.name, p.id;
$$;

create function public.team_chat_heartbeat()
returns void language sql security definer set search_path = ''
as $$
  insert into public.team_chat_presence (user_id, seen_at)
  select id, now() from public.profiles where id = auth.uid() and not must_change_password
  on conflict (user_id) do update set seen_at = excluded.seen_at
  where public.team_chat_presence.seen_at < excluded.seen_at - interval '15 seconds';
$$;

create function public.team_chat_send(peer uuid, message text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.team_chat_contacts() c where c.id = peer) then
    raise exception 'Contato indisponível.';
  end if;
  insert into public.team_chat_messages (sender_id, recipient_id, body)
  values (auth.uid(), peer, btrim(message));
end;
$$;

revoke all on function public.team_chat_contacts(), public.team_chat_heartbeat(), public.team_chat_send(uuid,text) from public, anon;
grant execute on function public.team_chat_contacts(), public.team_chat_heartbeat(), public.team_chat_send(uuid,text) to authenticated;
