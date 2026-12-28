alter table public.es_battle_rooms
  add column if not exists battle_state jsonb,
  add column if not exists current_turn integer not null default 1,
  add column if not exists pending_actions jsonb not null default '{}'::jsonb;

create or replace function public.es_start_room_battle(p_room_id uuid, p_battle_state jsonb)
returns public.es_battle_rooms
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
  player_count integer;
  ready_count integer;
begin
  if current_user_id is null then raise exception 'Sign in before starting a battle.'; end if;
  if jsonb_typeof(p_battle_state) <> 'object' then raise exception 'Invalid battle state.'; end if;
  select * into target_room from public.es_battle_rooms where id = p_room_id for update;
  if not found or target_room.host_id <> current_user_id then raise exception 'Only the room host can start this battle.'; end if;
  if target_room.status <> 'waiting' then raise exception 'This room is no longer waiting.'; end if;
  select count(*), count(*) filter (where ready)
    into player_count, ready_count
    from public.es_room_players where room_id = p_room_id;
  if player_count <> 2 or ready_count <> 2 then raise exception 'Both players must be present and ready.'; end if;
  update public.es_battle_rooms
    set status = 'active', battle_state = p_battle_state, current_turn = 1,
        pending_actions = '{}'::jsonb, updated_at = now()
    where id = p_room_id returning * into target_room;
  return target_room;
end;
$$;

create or replace function public.es_submit_room_action(p_room_id uuid, p_turn integer, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
  existing_action jsonb;
  next_actions jsonb;
begin
  if current_user_id is null then raise exception 'Sign in before submitting a turn.'; end if;
  if jsonb_typeof(p_action) <> 'object' then raise exception 'Invalid battle action.'; end if;
  if coalesce(p_action->>'type', '') not in ('move','struggle','switch') then raise exception 'Unsupported battle action.'; end if;
  select * into target_room from public.es_battle_rooms where id = p_room_id for update;
  if not found or target_room.status <> 'active' then raise exception 'This battle is not active.'; end if;
  if target_room.current_turn <> p_turn then raise exception 'That turn has already advanced. Refresh the battle.'; end if;
  if not exists (select 1 from public.es_room_players where room_id = p_room_id and user_id = current_user_id) then
    raise exception 'You are not a player in this room.';
  end if;
  existing_action := target_room.pending_actions->current_user_id::text;
  if existing_action is not null then raise exception 'You already submitted an action for this turn.'; end if;
  next_actions := coalesce(target_room.pending_actions, '{}'::jsonb) || jsonb_build_object(current_user_id::text, p_action);
  update public.es_battle_rooms set pending_actions = next_actions, updated_at = now() where id = p_room_id;
  return next_actions;
end;
$$;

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
  if target_room.host_id <> current_user_id then raise exception 'Only the room host can resolve turns.'; end if;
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

revoke all on function public.es_start_room_battle(uuid, jsonb) from public, anon;
revoke all on function public.es_submit_room_action(uuid, integer, jsonb) from public, anon;
revoke all on function public.es_advance_room_battle(uuid, integer, jsonb, boolean) from public, anon;
grant execute on function public.es_start_room_battle(uuid, jsonb) to authenticated;
grant execute on function public.es_submit_room_action(uuid, integer, jsonb) to authenticated;
grant execute on function public.es_advance_room_battle(uuid, integer, jsonb, boolean) to authenticated;
