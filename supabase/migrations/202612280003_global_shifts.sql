alter table public.operation_bases add column archived_at timestamptz;
alter table public.operation_shifts add column archived_at timestamptz;
alter table public.operation_shifts alter column base_id drop not null;

-- Keep legacy IDs and names for historical records. Use one active entry per normalized name.
with duplicates as (
  select id, row_number() over (partition by lower(trim(name)) order by id) as position
  from public.operation_shifts
)
update public.operation_shifts as shifts set archived_at = now()
from duplicates where shifts.id = duplicates.id and duplicates.position > 1;
create unique index operation_shifts_active_name
  on public.operation_shifts (lower(trim(name))) where archived_at is null;

drop policy "plantões por base" on public.operation_shifts;
create policy "plantões globais disponíveis" on public.operation_shifts for select to authenticated
  using (archived_at is null or public.can_publish('shifts'));

revoke insert (base_id,starts_at,ends_at) on public.operation_shifts from authenticated;
grant update (name,archived_at) on public.operation_shifts to authenticated;
grant update (name,archived_at) on public.operation_bases to authenticated;

create policy "gestores editam plantões" on public.operation_shifts for update to authenticated
  using (public.can_publish('shifts')) with check (public.can_publish('shifts'));
create policy "gestores editam bases" on public.operation_bases for update to authenticated
  using (public.can_manage_bases() and public.has_operation_tab('bases'))
  with check (public.can_manage_bases() and public.has_operation_tab('bases'));

create or replace function public.validate_shift_handover() returns trigger
language plpgsql set search_path = ''
as $$
declare plate_data jsonb;
begin
  if not exists (select 1 from public.operation_bases where id=new.base_id and archived_at is null) then
    raise exception 'Escolha uma base ativa.';
  end if;
  if new.shift_id is null then raise exception 'Selecione um plantão cadastrado.'; end if;
  new.shift := (select name from public.operation_shifts where id=new.shift_id and archived_at is null);
  if new.shift is null then raise exception 'Escolha um plantão ativo.'; end if;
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
