CREATE OR REPLACE FUNCTION public.es_forfeit_online_battle(p_battle_id uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := auth.uid();
  match_row public.es_ranked_matches%rowtype;
  room_row public.es_battle_rooms%rowtype;
  winner uuid;
  loser uuid;
  rating_one integer;
  rating_two integer;
  next_one integer;
  next_two integer;
  k_one integer;
  k_two integer;
  expected_one numeric;
  season_uuid uuid;
  finished_state jsonb;
begin
  if uid is null then raise exception 'Sign in before forfeiting a battle.'; end if;
  if p_mode not in ('ranked','friendly') then raise exception 'Invalid battle mode.'; end if;

  if p_mode = 'ranked' then
    select * into match_row from public.es_ranked_matches where id=p_battle_id for update;
    if not found or match_row.status <> 'active' then raise exception 'This Ranked battle is no longer active.'; end if;
    if uid not in (match_row.player_one,match_row.player_two) then raise exception 'You are not a player in this Ranked match.'; end if;
    loser := uid;
    winner := case when uid=match_row.player_one then match_row.player_two else match_row.player_one end;
    finished_state := coalesce(match_row.battle_state,'{}'::jsonb) || jsonb_build_object(
      'finished',true,'winner',winner::text,'forfeit',true,
      'log',coalesce(match_row.battle_state->'log','[]'::jsonb) || jsonb_build_array('A player forfeited. The opponent wins.')
    );
    select id into season_uuid from public.es_competitive_seasons where id=match_row.season_id;
    select case when match_row.format='singles' then rating_singles else rating_doubles end into rating_one from public.es_profiles where id=match_row.player_one for update;
    select case when match_row.format='singles' then rating_singles else rating_doubles end into rating_two from public.es_profiles where id=match_row.player_two for update;
    select case
      when season_uuid is not null then case when coalesce((select games from public.es_season_player_stats where season_id=season_uuid and user_id=match_row.player_one),0)<10 then 48 else 32 end
      else case when (select count(*) from public.es_ranked_battle_history where player_one=match_row.player_one or player_two=match_row.player_one)<10 then 48 else 32 end
    end into k_one;
    select case
      when season_uuid is not null then case when coalesce((select games from public.es_season_player_stats where season_id=season_uuid and user_id=match_row.player_two),0)<10 then 48 else 32 end
      else case when (select count(*) from public.es_ranked_battle_history where player_one=match_row.player_two or player_two=match_row.player_two)<10 then 48 else 32 end
    end into k_two;
    expected_one := 1/(1+power(10::numeric,(rating_two-rating_one)::numeric/400));
    next_one := round(rating_one+k_one*((case when winner=match_row.player_one then 1 else 0 end)-expected_one));
    next_two := round(rating_two+k_two*((case when winner=match_row.player_two then 1 else 0 end)-(1-expected_one)));
    update public.es_profiles set
      rating_singles=case when match_row.format='singles' then next_one else rating_singles end,
      rating_doubles=case when match_row.format='doubles' then next_one else rating_doubles end,
      wins=wins+case when id=winner then 1 else 0 end,
      losses=losses+case when id=loser then 1 else 0 end,
      updated_at=now()
    where id in (match_row.player_one,match_row.player_two);
    if season_uuid is not null then
      insert into public.es_season_player_stats(season_id,user_id,games,wins,losses,rating_current,rating_peak)
      values
        (season_uuid,match_row.player_one,1,case when winner=match_row.player_one then 1 else 0 end,case when winner=match_row.player_one then 0 else 1 end,next_one,next_one),
        (season_uuid,match_row.player_two,1,case when winner=match_row.player_two then 1 else 0 end,case when winner=match_row.player_two then 0 else 1 end,next_two,next_two)
      on conflict (season_id,user_id) do update set
        games=es_season_player_stats.games+1,
        wins=es_season_player_stats.wins+excluded.wins,
        losses=es_season_player_stats.losses+excluded.losses,
        rating_current=excluded.rating_current,
        rating_peak=greatest(es_season_player_stats.rating_peak,excluded.rating_peak),
        updated_at=now();
    end if;
    update public.es_ranked_matches set battle_state=finished_state,pending_actions='{}'::jsonb,
      status='completed',completed_at=now(),updated_at=now(),winner_id=winner,
      rating_one_after=next_one,rating_two_after=next_two
    where id=p_battle_id;
    insert into public.es_ranked_battle_history(
      match_id,season_id,player_one,player_two,winner_id,format,team_one,team_two,battle_state,turns,
      rating_one_before,rating_two_before,rating_one_after,rating_two_after
    ) values (
      match_row.id,match_row.season_id,match_row.player_one,match_row.player_two,winner,
      match_row.format,match_row.team_one,match_row.team_two,finished_state,match_row.current_turn,
      rating_one,rating_two,next_one,next_two
    ) on conflict (match_id) do nothing;
  else
    select * into room_row from public.es_battle_rooms where id=p_battle_id for update;
    if not found or room_row.status <> 'active' then raise exception 'This Friendly battle is no longer active.'; end if;
    if not exists(select 1 from public.es_room_players where room_id=p_battle_id and user_id=uid) then raise exception 'You are not a player in this Friendly battle.'; end if;
    select user_id into winner from public.es_room_players where room_id=p_battle_id and user_id<>uid limit 1;
    if winner is null then raise exception 'Your opponent could not be found.'; end if;
    finished_state := coalesce(room_row.battle_state,'{}'::jsonb) || jsonb_build_object(
      'finished',true,'winner',winner::text,'forfeit',true,
      'log',coalesce(room_row.battle_state->'log','[]'::jsonb) || jsonb_build_array('A player forfeited. The opponent wins.')
    );
    update public.es_battle_rooms set battle_state=finished_state,status='completed',
      pending_actions='{}'::jsonb,updated_at=now() where id=p_battle_id;
  end if;
  return jsonb_build_object('success',true,'winner_id',winner,'forfeited_by',uid,'mode',p_mode);
end;
$function$

