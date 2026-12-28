alter table public.es_battle_rooms
  drop constraint if exists es_battle_rooms_status_check;
alter table public.es_battle_rooms
  add constraint es_battle_rooms_status_check
  check (status = any (array['waiting','active','cancelled','completed','closed']::text[]));

create table if not exists public.es_room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.es_battle_rooms(id) on delete cascade,
  sender_id uuid not null references public.es_profiles(id) on delete cascade,
  recipient_id uuid not null references public.es_profiles(id) on delete cascade,
  status text not null default 'pending' check (status = any (array['pending','accepted','declined']::text[])),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint es_room_invites_not_self check (sender_id <> recipient_id),
  constraint es_room_invites_room_recipient_key unique (room_id, recipient_id)
);

alter table public.es_room_invites enable row level security;
grant select, insert, update on public.es_room_invites to authenticated;

create policy "Players can view their room invites"
  on public.es_room_invites for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = recipient_id);

create policy "Friends can invite each other to rooms"
  on public.es_room_invites for insert to authenticated
  with check (
    (select auth.uid()) = sender_id
    and exists (
      select 1 from public.es_friendships f
      where (f.user_id = sender_id and f.friend_id = recipient_id)
         or (f.user_id = recipient_id and f.friend_id = sender_id)
    )
    and exists (
      select 1 from public.es_battle_rooms r
      where r.id = room_id and r.host_id = sender_id and r.status = 'waiting'
    )
  );

create policy "Invite recipients can respond"
  on public.es_room_invites for update to authenticated
  using ((select auth.uid()) = recipient_id and status = 'pending')
  with check ((select auth.uid()) = recipient_id and status in ('accepted','declined'));

alter publication supabase_realtime add table public.es_room_invites;

create or replace function public.es_close_room_after_timeout(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  target_room public.es_battle_rooms%rowtype;
begin
  if current_user_id is null then raise exception 'Sign in before closing a room.'; end if;
  select * into target_room from public.es_battle_rooms where id = p_room_id for update;
  if not found or target_room.status <> 'completed' then return false; end if;
  if not exists (
    select 1 from public.es_room_players
    where room_id = p_room_id and user_id = current_user_id
  ) then raise exception 'You are not a player in this room.'; end if;
  if target_room.updated_at > now() - interval '20 seconds' then return false; end if;
  update public.es_battle_rooms
    set status = 'closed', updated_at = now()
    where id = p_room_id and status = 'completed';
  return found;
end;
$$;

revoke all on function public.es_close_room_after_timeout(uuid) from public, anon;
grant execute on function public.es_close_room_after_timeout(uuid) to authenticated;
