create or replace function public.es_attach_current_season()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  season_data jsonb;
begin
  if new.season_id is null then
    season_data := public.es_get_current_season();
    new.season_id := nullif(season_data->>'id','')::uuid;
  end if;
  return new;
end;
$$;
revoke all on function public.es_attach_current_season() from public, anon, authenticated;