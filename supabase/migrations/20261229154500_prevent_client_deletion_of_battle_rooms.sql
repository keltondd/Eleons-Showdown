drop policy if exists "Room hosts delete their rooms" on public.es_battle_rooms;
revoke delete on public.es_battle_rooms from anon, authenticated;