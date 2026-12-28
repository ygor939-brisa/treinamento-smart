grant select, update on public.profiles to service_role;

alter table public.profiles add column portal_actions text[]
  check (portal_actions <@ array['keyboard','technology','risk-map','news','cosmo','shifts']::text[]);

create function public.can_publish(area text) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select coalesce((select
    case when area = 'shifts' and role::text not in ('admin','coordinator') then false
      when portal_actions is null then role::text in ('admin','coordinator') and
        (not tabs_configured or (case area when 'keyboard' then 'manuais' when 'technology' then 'manuais-tecnologia'
           when 'risk-map' then 'mapa-risco' when 'news' then 'novidades' when 'cosmo' then 'analista' else 'bases' end) = any(portal_tabs))
      else area = any(portal_actions) and
        ((case area when 'keyboard' then 'manuais' when 'technology' then 'manuais-tecnologia'
           when 'risk-map' then 'mapa-risco' when 'news' then 'novidades' when 'cosmo' then 'analista' else 'bases' end) = any(portal_tabs))
    end from public.profiles where id = auth.uid()), false)
$$;
revoke all on function public.can_publish(text) from public, anon;
grant execute on function public.can_publish(text) to authenticated;
drop policy "admins manage knowledge" on public.knowledge_entries;
create policy "admins atualizam contexto" on public.knowledge_entries for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins excluem contexto" on public.knowledge_entries for delete to authenticated using (public.is_admin());
create policy "delegados adicionam contexto" on public.knowledge_entries for insert to authenticated with check (public.can_publish('cosmo'));

create function public.save_cosmo_context(conversation_title text, conversation_messages jsonb, last_question text, last_answer text)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.can_publish('cosmo') then raise exception 'Sem permissão para configurar o Cosmo.' using errcode = '42501'; end if;
  if jsonb_typeof(conversation_messages) is distinct from 'array' or octet_length(conversation_messages::text) > 160000
     or length(trim(coalesce(last_question,''))) < 1 or length(trim(coalesce(last_answer,''))) < 1 then
    raise exception 'Conversa inválida ou muito longa.';
  end if;
  insert into public.cosmo_conversations(user_id,title,messages,include_in_context)
    values (auth.uid(),left(conversation_title,100),conversation_messages,true);
  insert into public.knowledge_entries(title,category,question,answer,created_by)
    values ('Conversa salva: '||left(last_question,70),'Conversa do operador',left(last_question,2000),left(last_answer,8000),auth.uid());
end;
$$;
revoke all on function public.save_cosmo_context(text,jsonb,text,text) from public,anon;
grant execute on function public.save_cosmo_context(text,jsonb,text,text) to authenticated;

create table public.portal_publications (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('keyboard','technology','risk-map','news')),
  title text not null check (length(trim(title)) between 2 and 120),
  description text not null default '' check (length(description) <= 1500),
  technology text not null default '' check (length(technology) <= 60),
  object_path text not null unique check (split_part(object_path,'/',1) = category),
  created_at timestamptz not null default now()
);
alter table public.portal_publications enable row level security;
revoke all on public.portal_publications from anon, authenticated;
grant select on public.portal_publications to anon, authenticated;
grant insert (category,title,description,technology,object_path) on public.portal_publications to authenticated;
create policy "publico consulta materiais publicados" on public.portal_publications for select to anon, authenticated using (true);
create policy "publicadores adicionam materiais" on public.portal_publications for insert to authenticated
 with check (public.can_publish(category) and split_part(object_path,'/',2) = auth.uid()::text);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
 values ('portal-publications','portal-publications',true,26214400,array['application/pdf','image/png','image/jpeg','image/webp']);
create policy "publicadores enviam arquivos" on storage.objects for insert to authenticated
 with check (bucket_id='portal-publications' and public.can_publish(split_part(name,'/',1)) and split_part(name,'/',2)=auth.uid()::text);
create policy "publicadores consultam seu envio" on storage.objects for select to authenticated
 using (bucket_id='portal-publications' and split_part(name,'/',2)=auth.uid()::text);
create policy "publicadores limpam envios incompletos" on storage.objects for delete to authenticated
 using (bucket_id='portal-publications' and split_part(name,'/',2)=auth.uid()::text
   and not exists (select 1 from public.portal_publications p where p.object_path = name));

create table public.operation_shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  base_id uuid not null references public.operation_bases(id),
  starts_at time,
  ends_at time
);
create unique index operation_shifts_base_name on public.operation_shifts(base_id,lower(trim(name)));
alter table public.operation_shifts enable row level security;
revoke all on public.operation_shifts from anon, authenticated;
grant select on public.operation_shifts to authenticated;
grant insert (name,base_id,starts_at,ends_at) on public.operation_shifts to authenticated;
create policy "plantões por base" on public.operation_shifts for select to authenticated
 using (exists (select 1 from public.operation_bases b where b.id = operation_shifts.base_id));
create policy "gestores cadastram plantões" on public.operation_shifts for insert to authenticated
 with check (public.can_publish('shifts'));

alter table public.shift_handovers add column shift_id uuid references public.operation_shifts(id);
alter table public.shift_handovers add column vehicles jsonb not null default '[]'::jsonb;
alter table public.shift_handovers drop constraint shift_handovers_shift_check;
alter table public.shift_handovers drop constraint shift_handovers_summary_check;
alter table public.shift_handovers add check (length(shift) between 2 and 80);
alter table public.shift_handovers add check (length(summary) <= 4000);
grant insert (shift_id,vehicles) on public.shift_handovers to authenticated;
create function public.validate_shift_handover() returns trigger
language plpgsql set search_path = ''
as $$
declare plate_data jsonb;
begin
  if new.shift_id is null then raise exception 'Selecione um plantão cadastrado.'; end if;
  new.shift := (select name from public.operation_shifts where id=new.shift_id and base_id=new.base_id);
  if new.shift is null then raise exception 'O plantão não pertence à base selecionada.'; end if;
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
create trigger validate_shift_handover before insert on public.shift_handovers
for each row execute function public.validate_shift_handover();
