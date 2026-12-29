-- Create the Friendly room and host seat in one transaction so a failed
-- second insert cannot leave an empty orphan room behind.
create or replace function public.es_create_room(p_room_code text, p_format text, p_team jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  current_user_id uuid := auth.uid();
  new_room_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in before creating a Friendly room.';
  end if;
  if p_room_code is null or upper(trim(p_room_code)) !~ '^[A-Z0-9]{6}$' then
    raise exception 'Room codes must contain exactly six letters or numbers.';
  end if;
  if p_format not in ('singles','doubles') then
    raise exception 'Unsupported Friendly format.';
  end if;
  if jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) < 1 or jsonb_array_length(p_team) > 6 then
    raise exception 'Choose between one and six Eleons before creating a room.';
  end if;

  insert into public.es_battle_rooms(room_code, host_id, format)
  values (upper(trim(p_room_code)), current_user_id, p_format)
  returning id into new_room_id;

  insert into public.es_room_players(room_id, user_id, seat, team)
  values (new_room_id, current_user_id, 1, p_team);

  return new_room_id;
end;
$function$;

revoke all on function public.es_create_room(text,text,jsonb) from public, anon;
grant execute on function public.es_create_room(text,text,jsonb) to authenticated;
