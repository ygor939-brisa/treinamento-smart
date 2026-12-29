alter table public.portal_publications
  add column legacy_key text unique,
  add column retired boolean not null default false,
  alter column object_path drop not null;
alter table public.portal_publications add constraint publication_has_source check (
  (legacy_key is not null and category in ('keyboard','technology')
    and legacy_key ~ '^(keyboard|technology):[a-z0-9-]+:(manual|procedure)$'
    and split_part(legacy_key,':',1)=category)
  or (legacy_key is null and not retired and object_path is not null)
);
grant insert (legacy_key,retired) on public.portal_publications to authenticated;
revoke update (technology,document_kind) on public.portal_publications from authenticated;
grant update (technology,document_kind,object_path,retired) on public.portal_publications to authenticated;
drop policy "publicadores adicionam materiais" on public.portal_publications;
create policy "publicadores adicionam materiais" on public.portal_publications for insert to authenticated
  with check (public.can_publish(category) and (object_path is null or split_part(object_path,'/',2)=auth.uid()::text) and
    (not retired or legacy_key is not null));

create function public.validate_publication_replacement() returns trigger
language plpgsql set search_path=''
as $$
begin
  if new.object_path is distinct from old.object_path and new.object_path is not null and
     split_part(new.object_path,'/',2) is distinct from auth.uid()::text then
    raise exception 'Selecione um arquivo enviado pela sua conta.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger validate_publication_replacement before update of object_path on public.portal_publications
for each row execute function public.validate_publication_replacement();
