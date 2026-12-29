do $$
declare
  ranked_definition text;
  room_definition text;
  ranked_anchor text := $q$if target_match.lead_one is null or target_match.lead_two is null then
    raise exception 'Both players must choose their lead before the battle starts.';
  end if;
  update public.es_ranked_matches$q$;
  ranked_replacement text := $q$if target_match.lead_one is null or target_match.lead_two is null then
    raise exception 'Both players must choose their lead before the battle starts.';
  end if;
  if coalesce((p_battle_state->>'isPvP')::boolean,false) is not true
     or jsonb_typeof(p_battle_state->'left'->'team') <> 'array'
     or jsonb_typeof(p_battle_state->'right'->'team') <> 'array' then
    raise exception 'The server must provide a valid PvP battle state.';
  end if;
  if jsonb_array_length(p_battle_state->'left'->'team') <> jsonb_array_length(target_match.team_one)
     or jsonb_array_length(p_battle_state->'right'->'team') <> jsonb_array_length(target_match.team_two) then
    raise exception 'The battle state must match both registered Ranked teams.';
  end if;
  update public.es_ranked_matches$q$;
  room_anchor text := $q$if player_count <> 2 or ready_count <> 2 then raise exception 'Both players must be present and ready.'; end if;
  update public.es_battle_rooms$q$;
  room_replacement text := $q$if player_count <> 2 or ready_count <> 2 then raise exception 'Both players must be present and ready.'; end if;
  if coalesce((p_battle_state->>'isPvP')::boolean,false) is not true
     or jsonb_typeof(p_battle_state->'left'->'team') <> 'array'
     or jsonb_typeof(p_battle_state->'right'->'team') <> 'array' then
    raise exception 'The server must provide a valid PvP battle state.';
  end if;
  if jsonb_array_length(p_battle_state->'left'->'team') <> (
       select jsonb_array_length(team) from public.es_room_players where room_id=p_room_id and seat=1
     ) or jsonb_array_length(p_battle_state->'right'->'team') <> (
       select jsonb_array_length(team) from public.es_room_players where room_id=p_room_id and seat=2
     ) then
    raise exception 'The battle state must match both registered Friendly teams.';
  end if;
  update public.es_battle_rooms$q$;
begin
  ranked_definition := pg_get_functiondef('public.es_start_ranked_match(uuid,jsonb)'::regprocedure);
  room_definition := pg_get_functiondef('public.es_start_room_battle(uuid,jsonb)'::regprocedure);
  if position(ranked_anchor in ranked_definition)=0 or position(room_anchor in room_definition)=0 then
    raise exception 'Could not safely add server battle-state validation.';
  end if;
  execute replace(ranked_definition,ranked_anchor,ranked_replacement);
  execute replace(room_definition,room_anchor,room_replacement);
end $$;