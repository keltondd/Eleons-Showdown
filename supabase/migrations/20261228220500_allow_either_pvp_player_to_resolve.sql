create or replace function public.es_advance_room_battle(p_room_id uuid, p_turn integer, p_battle_state jsonb, p_finished boolean default false)
returns public.es_battle_rooms
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
  player_count integer;
  action_count integer;
begin
  if current_user_id is null then raise exception 'Sign in before advancing a battle.'; end if;
  if jsonb_typeof(p_battle_state) <> 'object' then raise exception 'Invalid battle state.'; end if;
  select * into target_room from public.es_battle_rooms where id = p_room_id for update;
  if not found or target_room.status <> 'active' then raise exception 'This battle is not active.'; end if;
  if not exists (select 1 from public.es_room_players where room_id = p_room_id and user_id = current_user_id) then
    raise exception 'You are not a player in this room.';
  end if;
  if target_room.current_turn <> p_turn then raise exception 'This turn has already been resolved.'; end if;
  select count(*) into player_count from public.es_room_players where room_id = p_room_id and user_id in
    (select key::uuid from jsonb_each(coalesce(target_room.pending_actions, '{}'::jsonb)));
  select count(*) into action_count from jsonb_object_keys(coalesce(target_room.pending_actions, '{}'::jsonb));
  if player_count <> 2 or action_count <> 2 then raise exception 'Waiting for both players to submit their actions.'; end if;
  update public.es_battle_rooms
    set battle_state = p_battle_state,
        current_turn = case when p_finished then p_turn else p_turn + 1 end,
        pending_actions = '{}'::jsonb,
        status = case when p_finished then 'completed' else 'active' end,
        updated_at = now()
    where id = p_room_id returning * into target_room;
  return target_room;
end;
$$;

create or replace function public.es_start_ranked_match(p_match_id uuid, p_battle_state jsonb)
returns public.es_ranked_matches
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in before starting a ranked battle.'; end if;
  if jsonb_typeof(p_battle_state) <> 'object' then raise exception 'Invalid battle state.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or current_user_id not in (target_match.player_one, target_match.player_two) then
    raise exception 'You are not a player in this match.';
  end if;
  if target_match.battle_state is not null and target_match.status in ('active','completed') then
    return target_match;
  end if;
  if target_match.status <> 'ready' then raise exception 'This ranked match is no longer ready to start.'; end if;
  update public.es_ranked_matches
    set status = 'active', battle_state = p_battle_state, current_turn = 1,
        pending_actions = '{}'::jsonb, updated_at = now()
    where id = p_match_id returning * into target_match;
  return target_match;
end;
$$;

create or replace function public.es_advance_ranked_match(p_match_id uuid, p_turn integer, p_battle_state jsonb, p_finished boolean default false)
returns public.es_ranked_matches
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in before advancing a ranked battle.'; end if;
  if jsonb_typeof(p_battle_state) <> 'object' then raise exception 'Invalid battle state.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or target_match.status <> 'active' then raise exception 'This ranked battle is not active.'; end if;
  if current_user_id not in (target_match.player_one, target_match.player_two) then
    raise exception 'You are not a player in this match.';
  end if;
  if target_match.current_turn <> p_turn then raise exception 'This turn has already been resolved.'; end if;
  if not (target_match.pending_actions ? target_match.player_one::text)
     or not (target_match.pending_actions ? target_match.player_two::text) then
    raise exception 'Waiting for both players to submit their actions.';
  end if;
  update public.es_ranked_matches
    set battle_state = p_battle_state,
        current_turn = case when p_finished then p_turn else p_turn + 1 end,
        pending_actions = '{}'::jsonb,
        status = case when p_finished then 'completed' else 'active' end,
        completed_at = case when p_finished then now() else null end,
        updated_at = now()
    where id = p_match_id returning * into target_match;
  return target_match;
end;
$$;
