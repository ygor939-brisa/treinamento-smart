create function public.keep_recent_handovers_on_base_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role::text = 'operator' and new.role::text = 'operator' then
    insert into public.handover_recipients(handover_id,user_id)
    select h.id,old.id from public.shift_handovers h
    where h.created_at >= now()-interval '24 hours'
      and (h.base_id=old.base_id or h.base_id=any(old.extra_base_ids))
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_recent_handovers_on_base_change() from public,anon,authenticated;
create trigger keep_recent_handovers_on_base_change after update of base_id,extra_base_ids on public.profiles
for each row when (old.base_id is distinct from new.base_id or old.extra_base_ids is distinct from new.extra_base_ids)
execute function public.keep_recent_handovers_on_base_change();

alter table public.suggestions add column account_name text;
create function public.set_suggestion_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.account_name := (select name from public.profiles where id=auth.uid() and not must_change_password);
  return new;
end;
$$;
revoke all on function public.set_suggestion_account() from public,anon,authenticated;
create trigger set_suggestion_account before insert on public.suggestions
for each row execute function public.set_suggestion_account();

alter table public.shift_handovers add constraint handover_vehicle_sm_length
check (not jsonb_path_exists(vehicles,'$[*].sm ? (@.type() != "string" || @ like_regex "^.{41,}$" flag "s")')) not valid;
