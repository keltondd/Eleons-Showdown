-- Ensure a host leaving a completed Friendly room closes it instead of orphaning it.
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
      set status = case
        when status = 'waiting' then 'cancelled'
        when status = 'completed' then 'closed'
        else status
      end,
      updated_at = now()
      where id = p_room_id and status in ('waiting','completed');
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

revoke all on function public.es_leave_friendly_room(uuid) from public, anon;
grant execute on function public.es_leave_friendly_room(uuid) to authenticated;
