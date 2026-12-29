alter table public.es_ranked_matches
  add column if not exists lead_one integer,
  add column if not exists lead_two integer;

create or replace function public.es_set_ranked_lead(p_match_id uuid, p_lead_index integer)
returns public.es_ranked_matches
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in before choosing a lead.'; end if;
  if p_lead_index < 0 or p_lead_index > 5 then raise exception 'Choose a valid team slot.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or current_user_id not in (target_match.player_one, target_match.player_two) then
    raise exception 'You are not a player in this match.';
  end if;
  if target_match.status <> 'ready' or target_match.battle_state is not null then
    raise exception 'Lead selection is already locked.';
  end if;
  if current_user_id = target_match.player_one then
    if jsonb_array_length(coalesce(target_match.team_one, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;
    update public.es_ranked_matches
      set lead_one = p_lead_index, updated_at = now()
      where id = p_match_id returning * into target_match;
  else
    if jsonb_array_length(coalesce(target_match.team_two, '[]'::jsonb)) <> 6 then raise exception 'Ranked requires six Eleons.'; end if;
    update public.es_ranked_matches
      set lead_two = p_lead_index, updated_at = now()
      where id = p_match_id returning * into target_match;
  end if;
  return target_match;
end;
$$;

create or replace function public.es_start_ranked_match(p_match_id uuid, p_battle_state jsonb)
returns public.es_ranked_matches
language plpgsql
security definer
set search_path = public, auth, pg_temp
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
  if target_match.battle_state is not null and target_match.status in ('active','completed') then return target_match; end if;
  if target_match.status <> 'ready' then raise exception 'This ranked match is no longer ready to start.'; end if;
  if target_match.lead_one is null or target_match.lead_two is null then
    raise exception 'Both players must choose their lead before the battle starts.';
  end if;
  update public.es_ranked_matches
    set status = 'active', battle_state = p_battle_state, current_turn = 1,
        pending_actions = '{}'::jsonb, updated_at = now()
    where id = p_match_id returning * into target_match;
  return target_match;
end;
$$;

revoke all on function public.es_set_ranked_lead(uuid, integer) from public, anon;
grant execute on function public.es_set_ranked_lead(uuid, integer) to authenticated;