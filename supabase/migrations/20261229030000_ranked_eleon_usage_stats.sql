create table if not exists public.es_ranked_eleon_usage_events (
  id bigint generated always as identity primary key,
  eleon_id text not null,
  eleon_name text not null,
  format text not null check (format in ('singles', 'doubles')),
  queued_at timestamptz not null default now()
);

alter table public.es_ranked_eleon_usage_events enable row level security;
revoke all on public.es_ranked_eleon_usage_events from anon, authenticated;

create or replace view public.es_ranked_eleon_usage
with (security_invoker = false)
as
with counts as (
  select eleon_id, eleon_name, count(*)::bigint as usage_count
  from public.es_ranked_eleon_usage_events
  group by eleon_id, eleon_name
)
select
  row_number() over (order by usage_count desc, lower(eleon_name))::integer as usage_rank,
  eleon_id,
  eleon_name,
  usage_count,
  sum(usage_count) over ()::bigint as total_picks,
  round(100.0 * usage_count / nullif(sum(usage_count) over (), 0), 1) as usage_percent
from counts;

grant select on public.es_ranked_eleon_usage to anon, authenticated;

create or replace function public.es_find_ranked_match(p_format text, p_team jsonb, p_rating integer)
returns table(match_id uuid, opponent_id uuid)
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  current_user_id uuid := auth.uid();
  actual_rating integer;
  opponent public.es_ranked_queue%rowtype;
  new_match_id uuid;
begin
  if current_user_id is null then raise exception 'Sign in before entering ranked matchmaking.'; end if;
  if p_format not in ('singles','doubles') then raise exception 'Unsupported ranked format.'; end if;
  if jsonb_typeof(p_team) <> 'array' or jsonb_array_length(p_team) <> 6 then raise exception 'Ranked requires exactly six Eleons.'; end if;
  if (select count(distinct item->'eleon'->>'id') from jsonb_array_elements(p_team) item) <> 6 then
    raise exception 'Your ranked team must contain six different Eleons.';
  end if;
  select case when p_format = 'singles' then rating_singles else rating_doubles end
  into actual_rating from public.es_profiles where id = current_user_id;
  if actual_rating is null then raise exception 'Player profile is not ready yet.'; end if;

  -- Record the full submitted lineup once per ranked queue entry, whether or not
  -- matchmaking finds an opponent immediately. The other player's lineup was
  -- recorded when they entered the queue, so matches never double-count it.
  insert into public.es_ranked_eleon_usage_events (eleon_id, eleon_name, format)
  select
    coalesce(item->'eleon'->>'id', item->'eleon'->>'name'),
    item->'eleon'->>'name',
    p_format
  from jsonb_array_elements(p_team) as item
  where coalesce(item->'eleon'->>'id', item->'eleon'->>'name') is not null
    and nullif(item->'eleon'->>'name', '') is not null;

  delete from public.es_ranked_queue where user_id = current_user_id;
  delete from public.es_ranked_queue where created_at < now() - interval '10 minutes';
  select * into opponent
  from public.es_ranked_queue q
  where q.user_id <> current_user_id and q.format = p_format and abs(q.rating - actual_rating) <= 300
  order by abs(q.rating - actual_rating), q.created_at
  for update skip locked
  limit 1;
  if found then
    delete from public.es_ranked_queue where user_id = opponent.user_id;
    insert into public.es_ranked_matches(format,player_one,player_two,team_one,team_two,rating_one_before,rating_two_before)
    values(p_format,opponent.user_id,current_user_id,opponent.team,p_team,opponent.rating,actual_rating)
    returning id into new_match_id;
    return query select new_match_id, opponent.user_id;
  else
    insert into public.es_ranked_queue(user_id,format,team,rating) values(current_user_id,p_format,p_team,actual_rating);
    return;
  end if;
end;
$function$;
