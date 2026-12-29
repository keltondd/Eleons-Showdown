do $$
declare
  ranked_definition text;
  room_definition text;
begin
  ranked_definition := pg_get_functiondef('public.es_start_ranked_match(uuid,jsonb)'::regprocedure);
  ranked_definition := replace(
    ranked_definition,
    'if current_user_id is null then raise exception ''Sign in before starting a ranked battle.''; end if;',
    'if current_user_id is null and coalesce(auth.jwt()->>''role'','''') <> ''service_role'' then raise exception ''Sign in before starting a ranked battle.''; end if;'
  );
  ranked_definition := replace(
    ranked_definition,
    'if not found or current_user_id not in (target_match.player_one, target_match.player_two) then',
    'if not found or (current_user_id is not null and current_user_id not in (target_match.player_one, target_match.player_two)) then'
  );
  if position('auth.jwt()->>''role''' in ranked_definition)=0 then
    raise exception 'Could not safely update Ranked battle initialization permissions.';
  end if;
  execute ranked_definition;

  room_definition := pg_get_functiondef('public.es_start_room_battle(uuid,jsonb)'::regprocedure);
  room_definition := replace(
    room_definition,
    'if current_user_id is null then raise exception ''Sign in before starting a battle.''; end if;',
    'if current_user_id is null and coalesce(auth.jwt()->>''role'','''') <> ''service_role'' then raise exception ''Sign in before starting a battle.''; end if;'
  );
  room_definition := replace(
    room_definition,
    'if not found or target_room.host_id <> current_user_id then',
    'if not found or (current_user_id is not null and target_room.host_id <> current_user_id) then'
  );
  if position('auth.jwt()->>''role''' in room_definition)=0 then
    raise exception 'Could not safely update Friendly battle initialization permissions.';
  end if;
  execute room_definition;
end $$;

revoke all on function public.es_start_ranked_match(uuid,jsonb) from public, anon, authenticated;
revoke all on function public.es_start_room_battle(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.es_start_ranked_match(uuid,jsonb) to service_role;
grant execute on function public.es_start_room_battle(uuid,jsonb) to service_role;