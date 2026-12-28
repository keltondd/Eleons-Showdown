revoke update on public.es_room_invites from authenticated;
grant update (status, updated_at) on public.es_room_invites to authenticated;
