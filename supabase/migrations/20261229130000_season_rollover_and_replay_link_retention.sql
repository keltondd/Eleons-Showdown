do $$
declare
  list_definition text;
  battle_definition text;
begin
  select pg_get_functiondef('public.es_list_spectatable_battles()'::regprocedure) into list_definition;
  list_definition := replace(list_definition, 'r.status in (''active'', ''completed'')', 'r.status in (''active'', ''completed'', ''closed'')');
  execute list_definition;

  select pg_get_functiondef('public.es_get_spectator_battle(uuid,text)'::regprocedure) into battle_definition;
  battle_definition := replace(battle_definition, 'r.status in (''active'', ''completed'')', 'r.status in (''active'', ''completed'', ''closed'')');
  execute battle_definition;
end $$;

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

create or replace function public.es_list_seasons()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view season history.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'season_number',season_number,'name',name,'starts_at',starts_at,'ends_at',ends_at,'status',status
  ) order by season_number desc),'[]'::jsonb)
  into result from public.es_competitive_seasons;
  return result;
end;
$$;
revoke all on function public.es_list_seasons() from public, anon;
grant execute on function public.es_list_seasons() to authenticated;