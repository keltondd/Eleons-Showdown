create unique index if not exists es_competitive_seasons_single_active_idx
  on public.es_competitive_seasons ((status))
  where status = 'active';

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
  perform pg_advisory_xact_lock(hashtext('es_competitive_season_rollover'));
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
revoke all on function public.es_get_current_season() from public, anon;
grant execute on function public.es_get_current_season() to authenticated;