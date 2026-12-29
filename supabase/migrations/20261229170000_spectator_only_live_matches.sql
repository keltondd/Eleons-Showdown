create or replace function public.es_list_spectatable_battles()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to browse live battles.'; end if;
  select coalesce(jsonb_agg(item order by updated_at desc), '[]'::jsonb)
    into result
  from (
    select jsonb_build_object(
      'id', r.id, 'mode', 'friendly', 'format', r.format, 'status', r.status,
      'turn', r.current_turn, 'updated_at', r.updated_at,
      'players', coalesce((
        select jsonb_agg(jsonb_build_object('username', p.username, 'seat', rp.seat) order by rp.seat)
        from public.es_room_players rp
        join public.es_profiles p on p.id = rp.user_id
        where rp.room_id = r.id
      ), '[]'::jsonb)
    ) as item, r.updated_at
    from public.es_battle_rooms r
    where r.status = 'active' and r.battle_state is not null
    union all
    select jsonb_build_object(
      'id', m.id, 'mode', 'ranked', 'format', m.format, 'status', m.status,
      'turn', m.current_turn, 'updated_at', m.updated_at,
      'players', jsonb_build_array(
        jsonb_build_object('username', coalesce(p1.username, 'Player 1'), 'seat', 1),
        jsonb_build_object('username', coalesce(p2.username, 'Player 2'), 'seat', 2)
      )
    ) as item, m.updated_at
    from public.es_ranked_matches m
    left join public.es_profiles p1 on p1.id = m.player_one
    left join public.es_profiles p2 on p2.id = m.player_two
    where m.status = 'active' and m.battle_state is not null
  ) battles;
  return result;
end;
$$;

create or replace function public.es_get_spectator_battle(p_battle_id uuid, p_mode text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to watch battles.'; end if;
  if p_mode = 'friendly' then
    select jsonb_build_object(
      'id', r.id, 'mode', 'friendly', 'format', r.format, 'status', r.status,
      'turn', r.current_turn, 'updated_at', r.updated_at, 'battle_state', r.battle_state,
      'players', coalesce((
        select jsonb_agg(jsonb_build_object('username', p.username, 'seat', rp.seat) order by rp.seat)
        from public.es_room_players rp join public.es_profiles p on p.id = rp.user_id
        where rp.room_id = r.id
      ), '[]'::jsonb)
    ) into result
    from public.es_battle_rooms r
    where r.id = p_battle_id and r.status = 'active' and r.battle_state is not null;
  elsif p_mode = 'ranked' then
    select jsonb_build_object(
      'id', m.id, 'mode', 'ranked', 'format', m.format, 'status', m.status,
      'turn', m.current_turn, 'updated_at', m.updated_at, 'battle_state', m.battle_state,
      'players', jsonb_build_array(
        jsonb_build_object('username', coalesce(p1.username, 'Player 1'), 'seat', 1),
        jsonb_build_object('username', coalesce(p2.username, 'Player 2'), 'seat', 2)
      )
    ) into result
    from public.es_ranked_matches m
    left join public.es_profiles p1 on p1.id = m.player_one
    left join public.es_profiles p2 on p2.id = m.player_two
    where m.id = p_battle_id and m.status = 'active' and m.battle_state is not null;
  else
    raise exception 'Unsupported battle mode.';
  end if;
  if result is null then raise exception 'This battle is no longer live or is unavailable for spectating. Ask for its replay file to watch a completed match.'; end if;
  return result;
end;
$$;

revoke all on function public.es_list_spectatable_battles() from public, anon;
revoke all on function public.es_get_spectator_battle(uuid, text) from public, anon;
grant execute on function public.es_list_spectatable_battles() to authenticated;
grant execute on function public.es_get_spectator_battle(uuid, text) to authenticated;