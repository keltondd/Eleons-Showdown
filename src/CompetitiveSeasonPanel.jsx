import React, { useEffect, useState } from "react";
import { Activity, Crown, Medal, Target, Trophy } from "lucide-react";
import { supabase } from "./lib/supabase.js";

function countTop(counts) {
  return Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[0] || "—";
}

export default function CompetitiveSeasonPanel({ userId }) {
  const [season,setSeason]=useState(null);
  const [seasons,setSeasons]=useState([]);
  const [selectedSeasonId,setSelectedSeasonId]=useState("");
  const [standings,setStandings]=useState([]);
  const [rewards,setRewards]=useState([]);
  const [seasonStats,setSeasonStats]=useState(null);
  const [stats,setStats]=useState({games:0,wins:0,losses:0,winRate:0,currentStreak:"—",longestWinStreak:0,favoriteEleon:"—",favoriteMove:"—"});
  const [error,setError]=useState("");

  useEffect(()=>{
    if(!userId)return undefined;
    let active=true;
    const load=async()=>{
      const [{data:seasonData,error:seasonError},{data:seasonList,error:listError},{data:history,error:historyError}]=await Promise.all([
        supabase.rpc("es_get_current_season"),
        supabase.rpc("es_list_seasons"),
        supabase.from("es_ranked_battle_history").select("player_one,player_two,winner_id,team_one,team_two,battle_state,completed_at,format,turns").or("player_one.eq."+userId+",player_two.eq."+userId).order("completed_at",{ascending:false}).limit(1000)
      ]);
      if(!active)return;
      if(seasonError||listError||historyError){setError((seasonError||listError||historyError).message);return;}
      setSeason(seasonData&&seasonData.id?seasonData:null);
      const seasonRows=Array.isArray(seasonList)?seasonList:[];
      setSeasons(seasonRows);
      const activeId=seasonData?.id||"";
      const chosenId=selectedSeasonId||activeId;
      if(!selectedSeasonId&&activeId)setSelectedSeasonId(activeId);
      if(chosenId){
        const [{data:leaders,error:leaderError},{data:mySeasonStats,error:seasonStatsError}]=await Promise.all([
          supabase.rpc("es_get_season_leaderboard",{p_season_id:chosenId,p_limit:10}),
          supabase.from("es_season_player_stats").select("games,wins,losses,rating_current,rating_peak").eq("season_id",chosenId).eq("user_id",userId).maybeSingle()
        ]);
        if(!active)return;
        if(leaderError||seasonStatsError)setError((leaderError||seasonStatsError).message);
        else {setStandings(Array.isArray(leaders)?leaders:[]);setSeasonStats(mySeasonStats||null);}
      }else {setStandings([]);setSeasonStats(null);}
      const {data:rewardRows,error:rewardError}=await supabase.from("es_season_rewards").select("season_id,final_rank,reward_title,awarded_at").eq("user_id",userId).order("awarded_at",{ascending:false});
      if(!active)return;
      if(rewardError)setError(rewardError.message);else setRewards(rewardRows||[]);
      const rows=history||[];
      const outcomes=rows.map(row=>row.winner_id===userId?"W":"L");
      const wins=outcomes.filter(result=>result==="W").length;
      const losses=rows.length-wins;
      let currentStreakCount=0;
      if(outcomes.length){const first=outcomes[0];for(const result of outcomes){if(result!==first)break;currentStreakCount++;}}
      let longestWinStreak=0,run=0;
      outcomes.slice().reverse().forEach(result=>{if(result==="W"){run++;longestWinStreak=Math.max(longestWinStreak,run);}else run=0;});
      const eleons={},moves={};
      rows.forEach(row=>{
        const ownTeam=row.player_one===userId?row.team_one:row.team_two;
        (ownTeam||[]).forEach(slot=>{
          const eleon=slot.eleon||slot;
          const name=eleon.name||"Unknown Eleon";
          eleons[name]=(eleons[name]||0)+1;
        });
        (row.battle_state?.log||[]).forEach(line=>{
          const match=String(line).match(/\bused\s+(.+?)[!,]/i);
          if(match){const name=match[1].trim();moves[name]=(moves[name]||0)+1;}
        });
      });
      setStats({games:rows.length,wins,losses,winRate:rows.length?Math.round(wins/rows.length*100):0,currentStreak:currentStreakCount?(outcomes[0]==="W"?currentStreakCount+"W":currentStreakCount+"L"):"—",longestWinStreak,favoriteEleon:countTop(eleons),favoriteMove:countTop(moves)});
      setError("");
    };
    load();
    const timer=window.setInterval(load,30000);
    return()=>{active=false;window.clearInterval(timer);};
  },[userId,selectedSeasonId]);

  const chosenSeason=seasons.find(item=>item.id===(selectedSeasonId||season?.id))||season;
  const endDate=chosenSeason?.status==="active"&&chosenSeason?.ends_at?new Date(chosenSeason.ends_at):null;
  const daysLeft=endDate?Math.max(0,Math.ceil((endDate.getTime()-Date.now())/86400000)):null;
  const myRank=standings.find(item=>item.user_id===userId)?.rank;
  return <section className="competitive-season-panel">
    <div className="competitive-season-head"><div><span className="eyebrow">COMPETITIVE PROGRESSION</span><h3>{chosenSeason?.name||"Season standings"}</h3><p>{chosenSeason?.status==="active"?daysLeft+" days remaining · Separate seasonal records":chosenSeason?"Archived season · Final standings":"Season data will appear when a season is active."}</p></div><div className="season-head-actions"><label>SEASON ARCHIVE<select value={selectedSeasonId||season?.id||""} onChange={event=>setSelectedSeasonId(event.target.value)}>{seasons.map(item=><option key={item.id} value={item.id}>{item.name}{item.status==="active"?" · ACTIVE":""}</option>)}</select></label><span className="season-status"><Trophy size={14}/> {chosenSeason?.status==="active"?"ACTIVE SEASON":"ARCHIVED"}</span></div></div>
    <div className="competitive-stat-grid">
      <div><small>RANKED MATCHES</small><b>{stats.games}</b><span>{stats.wins} W · {stats.losses} L</span></div>
      <div><small>WIN RATE</small><b>{stats.winRate}%</b><span>Completed Ranked battles</span></div>
      <div><small>SEASON RANK</small><b>{myRank?("#"+myRank):"—"}</b><span>{myRank?"Current top 10 position":"Not in top 10 yet"}</span></div>
      <div><small>SEASON PLACEMENT</small><b>{Math.min(seasonStats?.games||0,10)}/10</b><span>{(seasonStats?.games||0)<10?"Season placement matches":"Placement complete"}</span></div>
      <div><small>FAVORITE ELEON</small><b>{stats.favoriteEleon}</b><span>Most selected across saved Ranked teams</span></div>
      <div><small>MOST USED MOVE</small><b>{stats.favoriteMove}</b><span>Counted from completed battle logs</span></div><div><small>CURRENT STREAK</small><b>{stats.currentStreak}</b><span>Consecutive recent results</span></div><div><small>LONGEST WIN STREAK</small><b>{stats.longestWinStreak}</b><span>Career best consecutive wins</span></div><div><small>SEASON RECORD</small><b>{seasonStats?.wins||0}W · {seasonStats?.losses||0}L</b><span>{seasonStats?.games?Math.round(seasonStats.wins/seasonStats.games*100):0}% season win rate</span></div><div><small>SEASON RATING</small><b>{seasonStats?.rating_current??"—"}</b><span>Peak {seasonStats?.rating_peak??"—"}</span></div>
    </div>
    <div className="season-standings"><div className="season-standings-title"><div><span className="eyebrow">SEASON LADDER</span><h4>Top players</h4></div><small>Ranked by current seasonal rating</small></div>
      {error?<div className="online-empty">{error}</div>:standings.length?<div className="season-standings-list">{standings.map((player,index)=><div className={"season-standing-row"+(player.user_id===userId?" mine":"")} key={player.user_id}><span className="season-standing-rank">{index===0?<Crown size={15}/>:index===1?<Medal size={15}/>:index+1}</span><b>{player.username}</b><span>{player.wins}W · {player.losses}L</span><strong>{player.rating}</strong></div>)}</div>:<div className="online-empty">No completed Ranked results in this season yet. Your standings will populate after your first verified match.</div>}
    </div>
    <div className="season-awards"><div><span className="eyebrow">YOUR SEASON AWARDS</span><b>Career honors</b></div>{rewards.length?rewards.map(reward=><span className="season-award-chip" key={reward.season_id}><Crown size={13}/><b>{reward.reward_title}</b><small>Season {seasons.find(item=>item.id===reward.season_id)?.season_number||"—"} · #{reward.final_rank}</small></span>):<small>No season awards yet. Finish in the top 10 when a season closes to earn a title.</small>}</div>
    <small className="season-footnote"><Activity size={12}/> Match records and ELO are updated when a Ranked result is recorded. Friendly battles do not affect competitive ratings.</small>
  </section>;
}
