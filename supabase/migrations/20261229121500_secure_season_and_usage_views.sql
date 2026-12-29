alter table public.es_competitive_seasons enable row level security;
drop policy if exists "Authenticated players can view competitive seasons" on public.es_competitive_seasons;
create policy "Authenticated players can view competitive seasons"
  on public.es_competitive_seasons for select to authenticated using (true);
revoke all on public.es_competitive_seasons from anon;
grant select on public.es_competitive_seasons to authenticated;

alter view public.es_ranked_eleon_usage set (security_invoker = true);

drop policy if exists "Players can view their own ranked battle history" on public.es_ranked_battle_history;
create policy "Players can view their own ranked battle history"
  on public.es_ranked_battle_history for select to authenticated
  using ((select auth.uid()) = player_one or (select auth.uid()) = player_two);