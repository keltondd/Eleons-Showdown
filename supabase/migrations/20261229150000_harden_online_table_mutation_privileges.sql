revoke insert, update, delete on public.es_ranked_matches from anon, authenticated;
revoke update (updated_at) on public.es_profiles from authenticated;
revoke update (updated_at) on public.es_battle_rooms from authenticated;
revoke update (ready) on public.es_room_players from authenticated;

drop policy if exists "Room hosts update room status" on public.es_battle_rooms;
create policy "Room hosts can only cancel their waiting rooms"
  on public.es_battle_rooms for update to authenticated
  using (host_id = (select auth.uid()) and status = 'waiting')
  with check (host_id = (select auth.uid()) and status = 'cancelled');

grant update (status) on public.es_battle_rooms to authenticated;