do $$
declare
  ranked_definition text;
  room_definition text;
begin
  select pg_get_functiondef('public.es_advance_ranked_match(uuid,integer,jsonb,boolean)'::regprocedure)
    into ranked_definition;
  ranked_definition := replace(
    ranked_definition,
    'if current_user_id is null then raise exception ''Sign in before advancing a ranked battle.''; end if;',
    'if current_user_id is null and coalesce(auth.jwt()->>''role'','''') <> ''service_role'' then raise exception ''Sign in before advancing a ranked battle.''; end if;'
  );
  ranked_definition := replace(
    ranked_definition,
    'if current_user_id not in (target_match.player_one, target_match.player_two) then',
    'if current_user_id is not null and current_user_id not in (target_match.player_one, target_match.player_two) then'
  );
  if position('auth.jwt()->>''role''' in ranked_definition) = 0 then
    raise exception 'Could not safely update ranked turn resolver permissions.';
  end if;
  execute ranked_definition;

  select pg_get_functiondef('public.es_advance_room_battle(uuid,integer,jsonb,boolean)'::regprocedure)
    into room_definition;
  room_definition := replace(
    room_definition,
    'if current_user_id is null then raise exception ''Sign in before advancing a battle.''; end if;',
    'if current_user_id is null and coalesce(auth.jwt()->>''role'','''') <> ''service_role'' then raise exception ''Sign in before advancing a battle.''; end if;'
  );
  room_definition := replace(
    room_definition,
    'if not exists (select 1 from public.es_room_players where room_id = p_room_id and user_id = current_user_id) then',
    'if current_user_id is not null and not exists (select 1 from public.es_room_players where room_id = p_room_id and user_id = current_user_id) then'
  );
  if position('auth.jwt()->>''role''' in room_definition) = 0 then
    raise exception 'Could not safely update friendly turn resolver permissions.';
  end if;
  execute room_definition;
end $$;

revoke all on function public.es_advance_ranked_match(uuid,integer,jsonb,boolean) from public, anon, authenticated;
revoke all on function public.es_advance_room_battle(uuid,integer,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.es_advance_ranked_match(uuid,integer,jsonb,boolean) to service_role;
grant execute on function public.es_advance_room_battle(uuid,integer,jsonb,boolean) to service_role;