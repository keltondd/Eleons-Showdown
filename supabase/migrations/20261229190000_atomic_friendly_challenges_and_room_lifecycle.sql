-- Make Friendly challenges, invite responses, and room exits atomic.
-- This prevents an accepted invite from consuming a seat while remaining pending.

create or replace function public.es_create_friend_challenge(
  p_room_code text,
  p_format text,
  p_team jsonb,
  p_recipient_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
  new_room_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in before challenging a friend.';
  end if;
  if p_recipient_id is null or p_recipient_id = current_user_id then
    raise exception 'Choose a valid friend to challenge.';
  end if;
  if p_room_code is null or upper(trim(p_room_code)) !~ '^[A-Z0-9]{6}$' then
    raise exception 'Room codes must contain exactly six letters or numbers.';
  end if;
  if p_format not in ('singles','doubles') then
    raise exception 'Unsupported Friendly format.';
  end if;
  if jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) < 1 or jsonb_array_length(p_team) > 6 then
    raise exception 'Choose between one and six Eleons before sending a challenge.';
  end if;
  if not exists (
    select 1 from public.es_friendships f
    where (f.user_id = current_user_id and f.friend_id = p_recipient_id)
       or (f.user_id = p_recipient_id and f.friend_id = current_user_id)
  ) then
    raise exception 'You can only challenge an accepted friend.';
  end if;
  if exists (
    select 1 from public.es_room_players rp
    join public.es_battle_rooms r on r.id = rp.room_id
    where rp.user_id = p_recipient_id and r.status in ('waiting','active')
  ) then
    raise exception 'Your friend is already in a Friendly room. Ask them to leave it before challenging them.';
  end if;

  insert into public.es_battle_rooms(room_code, host_id, format)
  values (upper(trim(p_room_code)), current_user_id, p_format)
  returning id into new_room_id;

  insert into public.es_room_players(room_id, user_id, seat, team)
  values (new_room_id, current_user_id, 1, p_team);

  insert into public.es_room_invites(room_id, sender_id, recipient_id)
  values (new_room_id, current_user_id, p_recipient_id);

  return new_room_id;
end;
$function$;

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
    raise exception 'This challenge has expired because its room is no longer waiting.';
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
    raise exception 'This room is already full. Ask your friend to send a new challenge.';
  end if;

  insert into public.es_room_players(room_id, user_id, seat, team)
  values (target_room.id, current_user_id, 2, p_team);

  update public.es_room_invites
    set status = 'accepted', updated_at = now()
    where id = target_invite.id;

  return target_room.id;
end;
$function$;

create or replace function public.es_leave_friendly_room(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
begin
  if current_user_id is null then
    raise exception 'Sign in before leaving a Friendly room.';
  end if;

  select * into target_room
  from public.es_battle_rooms
  where id = p_room_id
  for update;

  if not found then
    return false;
  end if;
  if target_room.status = 'active' then
    raise exception 'Finish the active Friendly battle before leaving the room.';
  end if;
  if not exists (
    select 1 from public.es_room_players
    where room_id = p_room_id and user_id = current_user_id
  ) then
    raise exception 'You are not a player in this room.';
  end if;

  if target_room.host_id = current_user_id then
    update public.es_battle_rooms
      set status = 'cancelled', updated_at = now()
      where id = p_room_id and status = 'waiting';
    delete from public.es_room_players where room_id = p_room_id;
    update public.es_room_invites
      set status = 'declined', updated_at = now()
      where room_id = p_room_id and status = 'pending';
  else
    delete from public.es_room_players
      where room_id = p_room_id and user_id = current_user_id;
    update public.es_room_players
      set ready = false
      where room_id = p_room_id and user_id = target_room.host_id;
    update public.es_room_invites
      set status = 'declined', updated_at = now()
      where room_id = p_room_id and recipient_id = current_user_id and status = 'pending';
  end if;

  return true;
end;
$function$;

revoke all on function public.es_create_friend_challenge(text,text,jsonb,uuid) from public, anon;
revoke all on function public.es_respond_friend_challenge(uuid,boolean,jsonb) from public, anon;
revoke all on function public.es_leave_friendly_room(uuid) from public, anon;
grant execute on function public.es_create_friend_challenge(text,text,jsonb,uuid) to authenticated;
grant execute on function public.es_respond_friend_challenge(uuid,boolean,jsonb) to authenticated;
grant execute on function public.es_leave_friendly_room(uuid) to authenticated;
