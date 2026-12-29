create table if not exists public.es_competitive_seasons (
  id uuid primary key default gen_random_uuid(),
  season_number integer not null unique check (season_number > 0),
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active','completed')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
insert into public.es_competitive_seasons (season_number, name, starts_at, ends_at, status)
select 1, 'Season 1', now(), now() + interval '56 days', 'active'
where not exists (select 1 from public.es_competitive_seasons where status = 'active');

alter table public.es_ranked_matches
  add column if not exists season_id uuid references public.es_competitive_seasons(id),
  add column if not exists winner_id uuid references public.es_profiles(id),
  add column if not exists rating_one_after integer,
  add column if not exists rating_two_after integer;

create or replace function public.es_attach_current_season()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.season_id is null then
    select id into new.season_id from public.es_competitive_seasons
    where status = 'active' and now() >= starts_at and now() < ends_at
    order by season_number desc limit 1;
  end if;
  return new;
end;
$$;
drop trigger if exists es_ranked_match_current_season on public.es_ranked_matches;
create trigger es_ranked_match_current_season
before insert on public.es_ranked_matches
for each row execute function public.es_attach_current_season();

create table if not exists public.es_season_player_stats (
  season_id uuid not null references public.es_competitive_seasons(id) on delete cascade,
  user_id uuid not null references public.es_profiles(id) on delete cascade,
  games integer not null default 0 check (games >= 0),
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  rating_current integer not null default 1000,
  rating_peak integer not null default 1000,
  updated_at timestamptz not null default now(),
  primary key (season_id, user_id)
);
alter table public.es_season_player_stats enable row level security;
drop policy if exists "Authenticated players can view season standings" on public.es_season_player_stats;
create policy "Authenticated players can view season standings"
  on public.es_season_player_stats for select to authenticated using (true);
revoke all on public.es_season_player_stats from anon;
grant select on public.es_season_player_stats to authenticated;

create table if not exists public.es_ranked_battle_history (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.es_ranked_matches(id) on delete cascade,
  season_id uuid references public.es_competitive_seasons(id),
  player_one uuid not null references public.es_profiles(id),
  player_two uuid not null references public.es_profiles(id),
  winner_id uuid not null references public.es_profiles(id),
  format text not null check (format in ('singles','doubles')),
  team_one jsonb not null default '[]'::jsonb,
  team_two jsonb not null default '[]'::jsonb,
  battle_state jsonb not null,
  turns integer not null default 1,
  rating_one_before integer,
  rating_two_before integer,
  rating_one_after integer,
  rating_two_after integer,
  completed_at timestamptz not null default now()
);
alter table public.es_ranked_battle_history enable row level security;
drop policy if exists "Players can view their own ranked battle history" on public.es_ranked_battle_history;
create policy "Players can view their own ranked battle history"
  on public.es_ranked_battle_history for select to authenticated
  using (auth.uid() = player_one or auth.uid() = player_two);
revoke all on public.es_ranked_battle_history from anon;
grant select on public.es_ranked_battle_history to authenticated;
create index if not exists es_ranked_history_player_one_idx on public.es_ranked_battle_history(player_one, completed_at desc);
create index if not exists es_ranked_history_player_two_idx on public.es_ranked_battle_history(player_two, completed_at desc);
create index if not exists es_season_stats_rank_idx on public.es_season_player_stats(season_id, rating_current desc, wins desc);

create or replace function public.es_get_current_season()
returns jsonb
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select coalesce(jsonb_build_object(
    'id', id, 'season_number', season_number, 'name', name,
    'starts_at', starts_at, 'ends_at', ends_at, 'status', status
  ), '{}'::jsonb)
  from public.es_competitive_seasons
  where status = 'active' and now() >= starts_at and now() < ends_at
  order by season_number desc limit 1;
$$;

create or replace function public.es_get_season_leaderboard(p_season_id uuid default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_season uuid := p_season_id;
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view the competitive standings.'; end if;
  if target_season is null then
    select id into target_season from public.es_competitive_seasons
    where status = 'active' order by season_number desc limit 1;
  end if;
  select coalesce(jsonb_agg(row_data order by rating_current desc, wins desc, username asc), '[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'user_id', s.user_id, 'username', p.username, 'games', s.games,
      'wins', s.wins, 'losses', s.losses, 'rating', s.rating_current,
      'peak', s.rating_peak, 'rank', row_number() over(order by s.rating_current desc, s.wins desc)
    ) as row_data, s.rating_current, s.wins, p.username
    from public.es_season_player_stats s
    join public.es_profiles p on p.id = s.user_id
    where s.season_id = target_season and s.games > 0
    order by s.rating_current desc, s.wins desc, p.username asc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) ranked;
  return result;
end;
$$;

create or replace function public.es_validate_pvp_action(p_state jsonb, p_side text, p_action jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  side_state jsonb;
  roster jsonb;
  active_index integer;
  target_index integer;
  active_member jsonb;
  target_member jsonb;
  action_type text := coalesce(p_action->>'type', '');
begin
  if p_side not in ('left','right') or jsonb_typeof(p_action) <> 'object' then return false; end if;
  side_state := p_state -> p_side;
  roster := side_state -> 'team';
  if jsonb_typeof(roster) <> 'array' or jsonb_array_length(roster) = 0 then return false; end if;
  active_index := coalesce(nullif(side_state->>'activeIndex','')::integer, 0);
  if active_index < 0 or active_index >= jsonb_array_length(roster) then return false; end if;
  active_member := roster -> active_index;
  if action_type = 'switch' then
    if coalesce(side_state->>'needsSwitch','false') = 'false'
       and p_side = 'right' and coalesce(p_state->>'needsSwitchRight','false') = 'true' then
      -- The right-side forced-switch flag is stored at the battle root.
      null;
    end if;
    begin target_index := (p_action->>'index')::integer; exception when others then return false; end;
    if target_index < 0 or target_index >= jsonb_array_length(roster) or target_index = active_index then return false; end if;
    target_member := roster -> target_index;
    return coalesce((target_member->>'hp')::numeric, 0) > 0;
  end if;
  if (p_side = 'left' and coalesce((p_state->>'needsSwitch')::boolean,false))
     or (p_side = 'right' and coalesce((p_state->>'needsSwitchRight')::boolean,false)) then return false; end if;
  if action_type = 'move' then
    if coalesce(p_action->>'move','') = '' or jsonb_typeof(active_member->'moves') <> 'array' then return false; end if;
    return exists (
      select 1 from jsonb_array_elements(active_member->'moves') move
      where move->>'name' = p_action->>'move'
        and coalesce((move->>'pp')::integer,0) > 0
        and not (coalesce((active_member->>'tauntTurns')::integer,0) > 0
                 and (move->>'category' = 'status' or move->>'power' is null))
    );
  end if;
  if action_type = 'struggle' then return true; end if;
  return false;
end;
$$;

create or replace function public.es_submit_ranked_action(p_match_id uuid, p_turn integer, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
  player_side text;
  next_actions jsonb;
begin
  if current_user_id is null then raise exception 'Sign in before submitting a ranked turn.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or target_match.status <> 'active' then raise exception 'This ranked battle is not active.'; end if;
  if current_user_id not in (target_match.player_one, target_match.player_two) then raise exception 'You are not a player in this match.'; end if;
  if target_match.current_turn <> p_turn then raise exception 'That turn has already advanced. Refresh the battle.'; end if;
  if target_match.pending_actions ? current_user_id::text then raise exception 'You already submitted an action for this turn.'; end if;
  player_side := case when current_user_id = target_match.player_one then 'left' else 'right' end;
  if not public.es_validate_pvp_action(target_match.battle_state, player_side, p_action) then
    raise exception 'That action is not legal for your active Eleon.';
  end if;
  next_actions := coalesce(target_match.pending_actions, '{}'::jsonb) || jsonb_build_object(current_user_id::text, p_action);
  update public.es_ranked_matches set pending_actions = next_actions, updated_at = now() where id = p_match_id;
  return next_actions;
end;
$$;

create or replace function public.es_submit_room_action(p_room_id uuid, p_turn integer, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
  player_seat integer;
  player_side text;
  next_actions jsonb;
begin
  if current_user_id is null then raise exception 'Sign in before submitting a turn.'; end if;
  select * into target_room from public.es_battle_rooms where id = p_room_id for update;
  if not found or target_room.status <> 'active' then raise exception 'This battle is not active.'; end if;
  if target_room.current_turn <> p_turn then raise exception 'That turn has already advanced. Refresh the battle.'; end if;
  select seat into player_seat from public.es_room_players where room_id = p_room_id and user_id = current_user_id;
  if player_seat is null then raise exception 'You are not a player in this room.'; end if;
  if target_room.pending_actions ? current_user_id::text then raise exception 'You already submitted an action for this turn.'; end if;
  player_side := case when player_seat = 1 then 'left' else 'right' end;
  if not public.es_validate_pvp_action(target_room.battle_state, player_side, p_action) then
    raise exception 'That action is not legal for your active Eleon.';
  end if;
  next_actions := coalesce(target_room.pending_actions, '{}'::jsonb) || jsonb_build_object(current_user_id::text, p_action);
  update public.es_battle_rooms set pending_actions = next_actions, updated_at = now() where id = p_room_id;
  return next_actions;
end;
$$;

create or replace function public.es_advance_ranked_match(p_match_id uuid, p_turn integer, p_battle_state jsonb, p_finished boolean default false)
returns public.es_ranked_matches
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  target_match public.es_ranked_matches%rowtype;
  left_alive boolean;
  right_alive boolean;
  match_winner uuid;
  rating_one integer;
  rating_two integer;
  next_one integer;
  next_two integer;
  k_one integer;
  k_two integer;
  expected_one numeric;
  season_uuid uuid;
begin
  if current_user_id is null then raise exception 'Sign in before advancing a ranked battle.'; end if;
  if jsonb_typeof(p_battle_state) <> 'object'
     or jsonb_typeof(p_battle_state->'left'->'team') <> 'array'
     or jsonb_typeof(p_battle_state->'right'->'team') <> 'array' then raise exception 'Invalid battle state.'; end if;
  select * into target_match from public.es_ranked_matches where id = p_match_id for update;
  if not found or target_match.status <> 'active' then raise exception 'This ranked battle is not active.'; end if;
  if current_user_id not in (target_match.player_one, target_match.player_two) then raise exception 'You are not a player in this match.'; end if;
  if target_match.current_turn <> p_turn then raise exception 'This turn has already been resolved.'; end if;
  if not (target_match.pending_actions ? target_match.player_one::text)
     or not (target_match.pending_actions ? target_match.player_two::text) then raise exception 'Waiting for both players to submit their actions.'; end if;
  if jsonb_array_length(p_battle_state->'left'->'team') <> jsonb_array_length(target_match.team_one)
     or jsonb_array_length(p_battle_state->'right'->'team') <> jsonb_array_length(target_match.team_two) then
    raise exception 'The resolved battle does not match the registered teams.';
  end if;
  left_alive := exists(select 1 from jsonb_array_elements(p_battle_state->'left'->'team') member where coalesce((member->>'hp')::numeric,0) > 0);
  right_alive := exists(select 1 from jsonb_array_elements(p_battle_state->'right'->'team') member where coalesce((member->>'hp')::numeric,0) > 0);
  if p_finished then
    if coalesce((p_battle_state->>'finished')::boolean,false) is not true or left_alive = right_alive then
      raise exception 'A ranked result requires exactly one surviving team.';
    end if;
    match_winner := case when left_alive then target_match.player_one else target_match.player_two end;
    select id into season_uuid from public.es_competitive_seasons where id = target_match.season_id;
    select rating_singles, rating_doubles into rating_one, rating_two
      from public.es_profiles where id = target_match.player_one;
    select case when target_match.format = 'singles' then rating_singles else rating_doubles end
      into rating_one from public.es_profiles where id = target_match.player_one;
    select case when target_match.format = 'singles' then rating_singles else rating_doubles end
      into rating_two from public.es_profiles where id = target_match.player_two;
    select case when count(*) < 10 then 48 else 32 end into k_one
      from public.es_ranked_battle_history where player_one = target_match.player_one or player_two = target_match.player_one;
    select case when count(*) < 10 then 48 else 32 end into k_two
      from public.es_ranked_battle_history where player_one = target_match.player_two or player_two = target_match.player_two;
    expected_one := 1 / (1 + power(10::numeric, (rating_two - rating_one)::numeric / 400));
    next_one := round(rating_one + k_one * ((case when match_winner = target_match.player_one then 1 else 0 end) - expected_one));
    next_two := round(rating_two + k_two * ((case when match_winner = target_match.player_two then 1 else 0 end) - (1 - expected_one)));
    update public.es_profiles set
      rating_singles = case when target_match.format = 'singles' then next_one else rating_singles end,
      rating_doubles = case when target_match.format = 'doubles' then next_one else rating_doubles end,
      wins = wins + case when match_winner = target_match.player_one then 1 else 0 end,
      losses = losses + case when match_winner = target_match.player_one then 0 else 1 end,
      updated_at = now()
      where id = target_match.player_one;
    update public.es_profiles set
      rating_singles = case when target_match.format = 'singles' then next_two else rating_singles end,
      rating_doubles = case when target_match.format = 'doubles' then next_two else rating_doubles end,
      wins = wins + case when match_winner = target_match.player_two then 1 else 0 end,
      losses = losses + case when match_winner = target_match.player_two then 0 else 1 end,
      updated_at = now()
      where id = target_match.player_two;
    if season_uuid is not null then
      insert into public.es_season_player_stats(season_id,user_id,games,wins,losses,rating_current,rating_peak)
      values
        (season_uuid,target_match.player_one,1,case when match_winner=target_match.player_one then 1 else 0 end,case when match_winner=target_match.player_one then 0 else 1 end,next_one,next_one),
        (season_uuid,target_match.player_two,1,case when match_winner=target_match.player_two then 1 else 0 end,case when match_winner=target_match.player_two then 0 else 1 end,next_two,next_two)
      on conflict (season_id,user_id) do update set
        games = es_season_player_stats.games + 1,
        wins = es_season_player_stats.wins + excluded.wins,
        losses = es_season_player_stats.losses + excluded.losses,
        rating_current = excluded.rating_current,
        rating_peak = greatest(es_season_player_stats.rating_peak, excluded.rating_peak),
        updated_at = now();
    end if;
    update public.es_ranked_matches set
      battle_state = p_battle_state, current_turn = p_turn, pending_actions = '{}'::jsonb,
      status = 'completed', completed_at = now(), updated_at = now(), winner_id = match_winner,
      rating_one_after = next_one, rating_two_after = next_two
      where id = p_match_id returning * into target_match;
    insert into public.es_ranked_battle_history(
      match_id,season_id,player_one,player_two,winner_id,format,team_one,team_two,battle_state,turns,
      rating_one_before,rating_two_before,rating_one_after,rating_two_after
    ) values (
      target_match.id,target_match.season_id,target_match.player_one,target_match.player_two,match_winner,
      target_match.format,target_match.team_one,target_match.team_two,p_battle_state,p_turn,
      rating_one,rating_two,next_one,next_two
    ) on conflict (match_id) do nothing;
  else
    if coalesce((p_battle_state->>'finished')::boolean,false) then raise exception 'Finished battles must be recorded as a result.'; end if;
    update public.es_ranked_matches set
      battle_state = p_battle_state, current_turn = p_turn + 1, pending_actions = '{}'::jsonb, updated_at = now()
      where id = p_match_id returning * into target_match;
  end if;
  return target_match;
end;
$$;

revoke all on function public.es_validate_pvp_action(jsonb,text,jsonb) from public, anon;
revoke all on function public.es_get_current_season() from public, anon;
revoke all on function public.es_get_season_leaderboard(uuid,integer) from public, anon;
grant execute on function public.es_get_current_season() to authenticated;
grant execute on function public.es_get_season_leaderboard(uuid,integer) to authenticated;
revoke all on function public.es_submit_ranked_action(uuid,integer,jsonb) from public, anon;
revoke all on function public.es_submit_room_action(uuid,integer,jsonb) from public, anon;
revoke all on function public.es_advance_ranked_match(uuid,integer,jsonb,boolean) from public, anon;
grant execute on function public.es_submit_ranked_action(uuid,integer,jsonb) to authenticated;
grant execute on function public.es_submit_room_action(uuid,integer,jsonb) to authenticated;
grant execute on function public.es_advance_ranked_match(uuid,integer,jsonb,boolean) to authenticated;
