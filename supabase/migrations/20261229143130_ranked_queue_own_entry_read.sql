-- Expose only each signed-in player's own queue metadata for safe recovery.
-- Keep the presence RPC SECURITY INVOKER so RLS remains the authorization boundary.
grant select on table public.es_ranked_queue to authenticated;

drop policy if exists "Players read their own ranked queue entry" on public.es_ranked_queue;
create policy "Players read their own ranked queue entry"
on public.es_ranked_queue
for select
to authenticated
using (user_id = (select auth.uid()));

create or replace function public.es_get_ranked_presence()
returns jsonb
language plpgsql
security invoker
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

  if queue_created_at is null then
    return jsonb_build_object('state', 'idle');
  end if;

  if queue_created_at < now() - interval '10 minutes' then
    return jsonb_build_object('state', 'expired');
  end if;

  return jsonb_build_object(
    'state', 'queued',
    'created_at', queue_created_at,
    'format', queue_format
  );
end;
$function$;

revoke all on function public.es_get_ranked_presence() from public, anon;
grant execute on function public.es_get_ranked_presence() to authenticated;
