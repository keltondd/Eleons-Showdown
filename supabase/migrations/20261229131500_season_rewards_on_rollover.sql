create table if not exists public.es_season_rewards (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.es_competitive_seasons(id) on delete cascade,
  user_id uuid not null references public.es_profiles(id) on delete cascade,
  final_rank integer not null check (final_rank between 1 and 10),
  reward_title text not null,
  awarded_at timestamptz not null default now(),
  unique (season_id,user_id),
  unique (season_id,final_rank)
);
alter table public.es_season_rewards enable row level security;
drop policy if exists "Players can view their own season rewards" on public.es_season_rewards;
create policy "Players can view their own season rewards"
  on public.es_season_rewards for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.es_season_rewards from anon;
grant select on public.es_season_rewards to authenticated;

create or replace function public.es_get_current_season()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  active_season public.es_competitive_seasons%rowtype;
  next_number integer;
begin
  select * into active_season from public.es_competitive_seasons
    where status = 'active' and ends_at > now()
    order by season_number desc limit 1;
  if not found then
    insert into public.es_season_rewards(season_id,user_id,final_rank,reward_title)
    select season_id,user_id,final_rank,
      case final_rank when 1 then 'Season Champion' when 2 then 'Runner-Up' when 3 then 'Third Place' else 'Top 10 Finisher' end
    from (
      select stats.season_id,stats.user_id,
        row_number() over(partition by stats.season_id order by stats.rating_current desc,stats.wins desc,stats.losses asc) as final_rank
      from public.es_season_player_stats stats
      join public.es_competitive_seasons seasons on seasons.id=stats.season_id
      where seasons.status='active' and seasons.ends_at<=now() and stats.games>0
    ) final_standings
    where final_rank<=10
    on conflict (season_id,user_id) do nothing;
    update public.es_competitive_seasons set status = 'completed'
      where status = 'active' and ends_at <= now();
    select coalesce(max(season_number),0) + 1 into next_number from public.es_competitive_seasons;
    insert into public.es_competitive_seasons(season_number,name,starts_at,ends_at,status)
      values(next_number,'Season '||next_number,now(),now()+interval '56 days','active')
      returning * into active_season;
  end if;
  return jsonb_build_object(
    'id',active_season.id,'season_number',active_season.season_number,'name',active_season.name,
    'starts_at',active_season.starts_at,'ends_at',active_season.ends_at,'status',active_season.status
  );
end;
$$;