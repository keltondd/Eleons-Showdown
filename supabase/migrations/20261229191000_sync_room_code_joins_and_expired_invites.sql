-- Keep invite state correct even when a recipient joins by room code.
-- Expired/full invitations are closed cleanly instead of remaining pending.

create or replace function public.es_join_room(p_room_code text, p_team jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_room public.es_battle_rooms%rowtype;
  current_user_id uuid := auth.uid();
  current_count integer;
begin
  if current_user_id is null then
    raise exception 'Sign in before joining a room.';
  end if;
  if jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) < 1 or jsonb_array_length(p_team) > 6 then
    raise exception 'Choose between one and six Eleons before joining.';
  end if;

  select * into target_room
  from public.es_battle_rooms
  where room_code = upper(trim(p_room_code))
  for update;

  if not found or target_room.status <> 'waiting' then
    raise exception 'Room not found or no longer accepting players.';
  end if;
  if target_room.host_id = current_user_id then
    raise exception 'You cannot join your own room.';
  end if;

  select count(*) into current_count
  from public.es_room_players
  where room_id = target_room.id;

  if current_count >= 2 then
    raise exception 'This room is full.';
  end if;

  insert into public.es_room_players(room_id, user_id, seat, team)
  values (target_room.id, current_user_id, 2, p_team);

  update public.es_room_invites
    set status = 'accepted', updated_at = now()
    where room_id = target_room.id
      and recipient_id = current_user_id
      and status = 'pending';

  return target_room.id;
end;
$function$;

revoke all on function public.es_join_room(text,jsonb) from public, anon;
grant execute on function public.es_join_room(text,jsonb) to authenticated;

create or replace function public.es_respond_friend_challenge(
  p_invite_id uuid,
  p_accept boolean,
  p_team jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
  target_invite public.es_room_invites%rowtype;
  target_room public.es_battle_rooms%rowtype;
  current_count integer;
begin
  if current_user_id is null then
    raise exception 'Sign in before responding to a challenge.';
  end if;

  select * into target_invite
  from public.es_room_invites
  where id = p_invite_id
  for update;

  if not found or target_invite.recipient_id <> current_user_id then
    raise exception 'This challenge was not sent to your account.';
  end if;
  if target_invite.status <> 'pending' then
    raise exception 'This challenge has already been answered.';
  end if;

  if not p_accept then
    update public.es_room_invites
      set status = 'declined', updated_at = now()
      where id = target_invite.id;
    return null;
  end if;

  if jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) < 1 or jsonb_array_length(p_team) > 6 then
    raise exception 'Choose between one and six Eleons before accepting.';
  end if;

  select * into target_room
  from public.es_battle_rooms
  where id = target_invite.room_id
  for update;

  if not found or target_room.status <> 'waiting' then
    update public.es_room_invites
      set status = 'declined', updated_at = now()
      where id = target_invite.id;
    return null;
  end if;
  if target_room.host_id = current_user_id then
    raise exception 'You cannot accept your own challenge.';
  end if;

  select count(*) into current_count
  from public.es_room_players
  where room_id = target_room.id;

  if current_count >= 2 then
    update public.es_room_invites
      set status = 'declined', updated_at = now()
      where id = target_invite.id;
    return null;
  end if;

  insert into public.es_room_players(room_id, user_id, seat, team)
  values (target_room.id, current_user_id, 2, p_team);

  update public.es_room_invites
    set status = 'accepted', updated_at = now()
    where id = target_invite.id;

  return target_room.id;
end;
$function$;

revoke all on function public.es_respond_friend_challenge(uuid,boolean,jsonb) from public, anon;
grant execute on function public.es_respond_friend_challenge(uuid,boolean,jsonb) to authenticated;
