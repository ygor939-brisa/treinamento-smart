alter table public.profiles drop constraint profiles_portal_tabs_check;
alter table public.profiles add constraint profiles_portal_tabs_check check (
  portal_tabs <@ array['manuais','manuais-tecnologia','desbloqueio','analista','ferramenta-vgeo','ferramenta-nc-maker','ferramenta-sinal','mapa-risco','novidades','codigo-fonetico','sugestoes','register','received','history','bases','users','content','espelhamento','faltas','faltas-geral','extras','trocas','gestao-dashboard','sugestoes-recebidas','anotacoes']::text[]
);
update public.profiles set portal_tabs=array_append(portal_tabs,'anotacoes')
where tabs_configured and not ('anotacoes'=any(portal_tabs));

create table public.personal_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  content text not null check (octet_length(content) <= 4200000),
  updated_at timestamptz not null default now()
);
create index on public.personal_notes(user_id,updated_at desc);
alter table public.personal_notes enable row level security;
revoke all on public.personal_notes from anon,authenticated;
grant select,delete on public.personal_notes to authenticated;
grant insert (title,content), update (title,content,updated_at) on public.personal_notes to authenticated;
create policy personal_notes_owner on public.personal_notes for all to authenticated
using (user_id=auth.uid() and exists (
  select 1 from public.profiles p where p.id=auth.uid() and not p.must_change_password
    and (not p.tabs_configured or 'anotacoes'=any(p.portal_tabs))
));

alter table public.team_chat_messages add column media text, add column media_kind text;
alter table public.team_chat_messages drop constraint team_chat_messages_body_check;
alter table public.team_chat_messages add constraint team_chat_messages_content_check check (
  char_length(btrim(body)) <= 2000 and (length(btrim(body))>0 or media is not null)
  and ((media is null and media_kind is null) or
    (media is not null and media_kind is not null and octet_length(media) <= 2800000 and
      ((media_kind in ('image','sticker') and media ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')
        or (media_kind='gif' and media ~ '^data:image/gif;base64,[A-Za-z0-9+/]+=*$'))))
);
create function public.team_chat_send_media(peer uuid,message text,attachment text,attachment_kind text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.team_chat_contacts() c where c.id=peer and c.online) then
    raise exception 'Contato indisponível.';
  end if;
  insert into public.team_chat_messages(sender_id,recipient_id,body,media,media_kind)
  values(auth.uid(),peer,btrim(message),attachment,attachment_kind);
end;
$$;
revoke all on function public.team_chat_send_media(uuid,text,text,text) from public,anon;
grant execute on function public.team_chat_send_media(uuid,text,text,text) to authenticated;

create function public.save_private_cosmo_chat(chat_id uuid, replace_id uuid, chat_title text, chat_messages jsonb)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare saved uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and not p.must_change_password and
      (not p.tabs_configured or 'analista'=any(p.portal_tabs))) then
    raise exception 'Entre no portal para salvar a conversa.';
  end if;
  if jsonb_typeof(chat_messages) is distinct from 'array' or octet_length(chat_messages::text)>4600000
     or length(btrim(coalesce(chat_title,''))) not between 1 and 100 then
    raise exception 'Conversa inválida ou muito longa.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,2012));
  if chat_id is not null then
    update public.cosmo_conversations set title=chat_title,messages=chat_messages
    where id=chat_id and user_id=auth.uid() returning id into saved;
    if saved is not null then return saved; end if;
  end if;
  if (select count(*) from public.cosmo_conversations where user_id=auth.uid()) >= 2 then
    delete from public.cosmo_conversations where id=replace_id and user_id=auth.uid();
    if not found then raise exception 'Escolha uma conversa para substituir.'; end if;
  end if;
  insert into public.cosmo_conversations(user_id,title,messages) values(auth.uid(),chat_title,chat_messages) returning id into saved;
  return saved;
end;
$$;
revoke all on function public.save_private_cosmo_chat(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.save_private_cosmo_chat(uuid,uuid,text,jsonb) to authenticated;
