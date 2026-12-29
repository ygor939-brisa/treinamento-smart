-- Make the newly launched views available once; later edits can remove individual tabs.
update public.profiles p
set portal_tabs = array(
  select distinct tab from unnest(p.portal_tabs || array['espelhamento'] ||
    case p.role::text
      when 'supervisor' then array['faltas','extras','trocas']
      when 'coordinator' then array['faltas-geral','extras','trocas','gestao-dashboard']
      when 'admin' then array['faltas-geral','extras','trocas','gestao-dashboard']
      else '{}'::text[]
    end) as tab order by tab
)
where p.tabs_configured;
