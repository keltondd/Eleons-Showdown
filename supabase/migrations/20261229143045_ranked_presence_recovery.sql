-- Let signed-in players recover their own Ranked queue or active match after a refresh.
-- The queue table intentionally has no direct client SELECT policy; this function
-- returns only the caller's own queue metadata or match identifier.
create or replace function public.es_get_ranked_presence()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
  active_match_id uuid;
  queue_created_at timestamptz;
  queue_format text;
begin
  if current_user_id is null then
    raise exception 'Sign in before restoring Ranked matchmaking.';
  end if;

  select id into active_match_id
  from public.es_ranked_matches
  where (player_one = current_user_id or player_two = current_user_id)
    and status in ('ready', 'active')
  order by created_at desc
  limit 1;

  if active_match_id is not null then
    return jsonb_build_object('state', 'matched', 'match_id', active_match_id);
  end if;

  select created_at, format
    into queue_created_at, queue_format
  from public.es_ranked_queue
  where user_id = current_user_id;

  if queue_created_at is not null and queue_created_at >= now() - interval '10 minutes' then
    return jsonb_build_object(
      'state', 'queued',
      'created_at', queue_created_at,
      'format', queue_format
    );
  end if;

  if queue_created_at is not null then
    delete from public.es_ranked_queue where user_id = current_user_id;
  end if;

  return jsonb_build_object('state', 'idle');
end;
$function$;

revoke all on function public.es_get_ranked_presence() from public, anon;
grant execute on function public.es_get_ranked_presence() to authenticated;
