do $$
declare
  definition text;
  first_anchor text := $q$if current_user_id = target_match.player_one then
    if jsonb_array_length(coalesce(target_match.team_one, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;$q$;
  first_replacement text := $q$if current_user_id = target_match.player_one then
    if target_match.lead_one is not null then raise exception 'Your lead is already locked.'; end if;
    if jsonb_array_length(coalesce(target_match.team_one, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;$q$;
  second_anchor text := $q$else
    if jsonb_array_length(coalesce(target_match.team_two, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;$q$;
  second_replacement text := $q$else
    if target_match.lead_two is not null then raise exception 'Your lead is already locked.'; end if;
    if jsonb_array_length(coalesce(target_match.team_two, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;$q$;
begin
  definition := pg_get_functiondef('public.es_set_ranked_lead(uuid,integer)'::regprocedure);
  if position(first_anchor in definition)=0 or position(second_anchor in definition)=0 then
    raise exception 'Could not safely lock Ranked lead selections.';
  end if;
  definition := replace(definition,first_anchor,first_replacement);
  definition := replace(definition,second_anchor,second_replacement);
  execute definition;
end $$;