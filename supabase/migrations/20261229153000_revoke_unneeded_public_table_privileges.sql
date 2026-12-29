do $$
declare
  relation record;
begin
  for relation in
    select schemaname, tablename from pg_tables where schemaname = 'public'
  loop
    execute format('revoke truncate, trigger, references on table %I.%I from anon, authenticated', relation.schemaname, relation.tablename);
  end loop;
end $$;

revoke insert, update, delete on public.es_ranked_battle_history, public.es_season_player_stats, public.es_season_rewards, public.es_competitive_seasons from anon, authenticated;
grant select on public.es_ranked_battle_history, public.es_season_player_stats, public.es_season_rewards, public.es_competitive_seasons to authenticated;