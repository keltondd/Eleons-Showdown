-- Keep the usage view SECURITY INVOKER and grant only read access to the
-- non-identifying usage-event fields that it aggregates.
alter table public.es_ranked_eleon_usage_events enable row level security;
drop policy if exists "Public can read non-identifying ranked usage events" on public.es_ranked_eleon_usage_events;
create policy "Public can read non-identifying ranked usage events"
  on public.es_ranked_eleon_usage_events
  for select
  to anon, authenticated
  using (true);
grant select on public.es_ranked_eleon_usage_events to anon, authenticated;
alter view public.es_ranked_eleon_usage set (security_invoker = true);