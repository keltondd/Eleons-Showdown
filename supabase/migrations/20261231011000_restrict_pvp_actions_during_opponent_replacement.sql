create or replace function public.es_validate_pvp_action(p_state jsonb, p_side text, p_action jsonb)
returns boolean
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $function$
declare
  side_state jsonb;
  roster jsonb;
  active_index integer;
  target_index integer;
  active_member jsonb;
  target_member jsonb;
  action_type text := lower(coalesce(p_action->>'type', ''));
  forced_switch boolean;
  opponent_forced_switch boolean;
  active_hp numeric;
  usable_moves integer;
  selected_move jsonb;
begin
  if p_side not in ('left','right') or jsonb_typeof(p_action) <> 'object' then return false; end if;
  side_state := p_state -> p_side;
  roster := side_state -> 'team';
  if jsonb_typeof(roster) <> 'array' or jsonb_array_length(roster) = 0 then return false; end if;
  begin active_index := coalesce(nullif(side_state->>'activeIndex','')::integer, 0); exception when others then return false; end;
  if active_index < 0 or active_index >= jsonb_array_length(roster) then return false; end if;
  active_member := roster -> active_index;
  active_hp := coalesce((active_member->>'hp')::numeric, 0);
  forced_switch := case when p_side = 'left'
    then coalesce((p_state->>'needsSwitch')::boolean,false)
    else coalesce((p_state->>'needsSwitchRight')::boolean,false)
  end or active_hp <= 0;
  opponent_forced_switch := case when p_side = 'left'
    then coalesce((p_state->>'needsSwitchRight')::boolean,false)
    else coalesce((p_state->>'needsSwitch')::boolean,false)
  end;

  if action_type = 'switch' then
    if opponent_forced_switch and not forced_switch then return false; end if;
    if active_hp > 0 and not forced_switch and (
      coalesce((p_state->>'deadlockTurns')::integer,0) > 0
      or coalesce((active_member->>'cannotSwitch')::boolean,false)
      or coalesce((active_member->>'bindTurns')::integer,0) > 0
      or active_member->>'soulBoundBy' is not null
    ) then return false; end if;
    begin target_index := (p_action->>'index')::integer; exception when others then return false; end;
    if target_index < 0 or target_index >= jsonb_array_length(roster) or target_index = active_index then return false; end if;
    target_member := roster -> target_index;
    return coalesce((target_member->>'hp')::numeric, 0) > 0;
  end if;

  if action_type = 'wait' then
    return not forced_switch and opponent_forced_switch;
  end if;

  if forced_switch or opponent_forced_switch then return false; end if;

  if action_type = 'move' then
    if coalesce(p_action->>'move','') = '' or jsonb_typeof(active_member->'moves') <> 'array' then return false; end if;
    select move into selected_move
    from jsonb_array_elements(active_member->'moves') move
    where lower(coalesce(move->>'name','')) = lower(p_action->>'move')
    limit 1;
    if selected_move is null then return false; end if;
    if coalesce((active_member->>'chargingMove') = p_action->>'move', false) then
      return true;
    end if;
    if coalesce((selected_move->>'pp')::integer,0) <= 0 then return false; end if;
    if coalesce((active_member->>'chargingMove') is not null,false)
       and active_member->>'chargingMove' <> p_action->>'move' then return false; end if;
    if coalesce((active_member->>'tauntTurns')::integer,0) > 0
       and (lower(coalesce(selected_move->>'category','')) = 'status'
            or selected_move->>'power' is null) then return false; end if;
    return true;
  end if;

  if action_type = 'struggle' then
    if jsonb_typeof(active_member->'moves') <> 'array' then return true; end if;
    select count(*) into usable_moves
    from jsonb_array_elements(active_member->'moves') move
    where coalesce((move->>'pp')::integer,0) > 0
      and not (
        coalesce((active_member->>'tauntTurns')::integer,0) > 0
        and (lower(coalesce(move->>'category','')) = 'status' or move->>'power' is null)
      );
    return usable_moves = 0;
  end if;
  return false;
exception when others then
  return false;
end;
$function$;