alter table public.es_ranked_matches
  add column if not exists battle_state jsonb,
  add column if not exists current_turn integer not null default 1,
  add column if not exists pending_actions jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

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
  if not found or target_match.player_one <> current_user_id then raise exception 'Only the match coordinator can start this battle.'; end if;
  if target_match.status <> 'ready' or target_match.battle_state is not null then raise exception 'This ranked match has already started.'; end if;
  update public.es_ranked_matches
    set status = 'active', battle_state = p_battle_state, current_turn = 1,
        pending_actions = '{}'::jsonb, updated_at = now()
    where id = p_match_id returning * into target_match;
  return target_match;
end;
$$;

create or replace function public.es_submit_ranked_action(p_match_id uuid, p_turn integer, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
  next_actions jsonb;
begin
  if current_user_id is null then raise exception 'Sign in before submitting a ranked turn.'; end if;
  if jsonb_typeof(p_action) <> 'object' then raise exception 'Invalid battle action.'; end if;
  if coalesce(p_action->>'type', '') not in ('move','struggle','switch') then raise exception 'Unsupported battle action.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or target_match.status <> 'active' then raise exception 'This ranked battle is not active.'; end if;
  if target_match.current_turn <> p_turn then raise exception 'That turn has already advanced. Refresh the battle.'; end if;
  if current_user_id not in (target_match.player_one, target_match.player_two) then raise exception 'You are not a player in this match.'; end if;
  if target_match.pending_actions ? current_user_id::text then raise exception 'You already submitted an action for this turn.'; end if;
  next_actions := coalesce(target_match.pending_actions, '{}'::jsonb) || jsonb_build_object(current_user_id::text, p_action);
  update public.es_ranked_matches set pending_actions = next_actions, updated_at = now() where id = p_match_id;
  return next_actions;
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
  if target_match.player_one <> current_user_id then raise exception 'Only the match coordinator can resolve turns.'; end if;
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

revoke all on function public.es_start_ranked_match(uuid, jsonb) from public, anon;
revoke all on function public.es_submit_ranked_action(uuid, integer, jsonb) from public, anon;
revoke all on function public.es_advance_ranked_match(uuid, integer, jsonb, boolean) from public, anon;
grant execute on function public.es_start_ranked_match(uuid, jsonb) to authenticated;
grant execute on function public.es_submit_ranked_action(uuid, integer, jsonb) to authenticated;
grant execute on function public.es_advance_ranked_match(uuid, integer, jsonb, boolean) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'es_ranked_matches'
  ) then
    alter publication supabase_realtime add table public.es_ranked_matches;
  end if;
end;
$$;
