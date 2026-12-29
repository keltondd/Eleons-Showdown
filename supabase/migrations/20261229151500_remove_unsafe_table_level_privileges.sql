revoke truncate, trigger, references on public.es_profiles, public.es_ranked_matches, public.es_battle_rooms, public.es_room_players from anon, authenticated;
revoke insert, delete on public.es_profiles from anon, authenticated;
revoke insert, update, delete on public.es_ranked_matches from anon, authenticated;
revoke update on public.es_room_players from anon, authenticated;