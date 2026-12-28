create or replace function public.es_set_room_lead(p_room_id uuid, p_lead_index integer, p_ready boolean)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_player public.es_room_players%rowtype;
  roster_length integer;
  reordered_team jsonb;
begin
  if current_user_id is null then raise exception 'Sign in before choosing a lead.'; end if;
  if p_lead_index < 0 then raise exception 'Choose a valid lead Eleon.'; end if;
  perform 1 from public.es_battle_rooms where id = p_room_id and status = 'waiting' for update;
  if not found then raise exception 'This room is no longer waiting for lead selections.'; end if;
  select * into target_player
    from public.es_room_players
    where room_id = p_room_id and user_id = current_user_id
    for update;
  if not found then raise exception 'You are not a player in this room.'; end if;
  if jsonb_typeof(target_player.team) <> 'array' then raise exception 'Your room team is not valid.'; end if;
  roster_length := jsonb_array_length(target_player.team);
  if roster_length = 0 or p_lead_index >= roster_length then raise exception 'Choose an Eleon from your team.'; end if;
  if p_ready then
    select jsonb_build_array(target_player.team->p_lead_index) ||
      coalesce(jsonb_agg(value order by ordinality) filter (where ordinality <> p_lead_index + 1), '[]'::jsonb)
      into reordered_team
      from jsonb_array_elements(target_player.team) with ordinality;
  else
    reordered_team := target_player.team;
  end if;
  update public.es_room_players
    set team = reordered_team, ready = p_ready
    where room_id = p_room_id and user_id = current_user_id;
  return true;
end;
$$;
revoke all on function public.es_set_room_lead(uuid, integer, boolean) from public, anon;
grant execute on function public.es_set_room_lead(uuid, integer, boolean) to authenticated;
