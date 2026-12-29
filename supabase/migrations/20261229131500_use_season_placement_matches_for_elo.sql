do $$
declare
  definition text;
  old_one text := $q$select case when count(*) < 10 then 48 else 32 end into k_one
      from public.es_ranked_battle_history where player_one = target_match.player_one or player_two = target_match.player_one;$q$;
  old_two text := $q$select case when count(*) < 10 then 48 else 32 end into k_two
      from public.es_ranked_battle_history where player_one = target_match.player_two or player_two = target_match.player_two;$q$;
  new_one text := $q$select case
      when season_uuid is not null then case when coalesce((select games from public.es_season_player_stats where season_id=season_uuid and user_id=target_match.player_one),0) < 10 then 48 else 32 end
      else case when (select count(*) from public.es_ranked_battle_history where player_one=target_match.player_one or player_two=target_match.player_one) < 10 then 48 else 32 end
    end into k_one;$q$;
  new_two text := $q$select case
      when season_uuid is not null then case when coalesce((select games from public.es_season_player_stats where season_id=season_uuid and user_id=target_match.player_two),0) < 10 then 48 else 32 end
      else case when (select count(*) from public.es_ranked_battle_history where player_one=target_match.player_two or player_two=target_match.player_two) < 10 then 48 else 32 end
    end into k_two;$q$;
begin
  definition := pg_get_functiondef('public.es_advance_ranked_match(uuid,integer,jsonb,boolean)'::regprocedure);
  if position(old_one in definition)=0 or position(old_two in definition)=0 then
    raise exception 'Could not safely update placement rating calculation.';
  end if;
  definition := replace(definition,old_one,new_one);
  definition := replace(definition,old_two,new_two);
  execute definition;
end $$;