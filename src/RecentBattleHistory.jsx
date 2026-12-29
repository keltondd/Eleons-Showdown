import React, { useEffect, useState } from "react";
import { Clock3, TrendingDown, TrendingUp, Swords } from "lucide-react";
import { supabase } from "./lib/supabase.js";

function dateLabel(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString([], {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
  });
}

export default function RecentBattleHistory({ userId }) {
  const [rows, setRows] = useState([]);
  const [players, setPlayers] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!userId) { setRows([]); setLoading(false); return undefined; }
    let active = true;
    const load = async () => {
      const { data, error: queryError } = await supabase
        .from("es_ranked_battle_history")
        .select("id,player_one,player_two,winner_id,format,turns,rating_one_before,rating_two_before,rating_one_after,rating_two_after,completed_at,team_one,team_two")
        .or("player_one.eq." + userId + ",player_two.eq." + userId)
        .order("completed_at", { ascending: false })
        .limit(12);
      if (!active) return;
      if (queryError) {
        setError("Battle history is temporarily unavailable.");
        setLoading(false);
        return;
      }
      const history = data || [];
      setRows(history);
      const ids = [...new Set(history.flatMap(row => [row.player_one, row.player_two]).filter(id => id && id !== userId))];
      if (ids.length) {
        const { data: profiles, error: profileError } = await supabase
          .from("es_profiles").select("id,username").in("id", ids);
        if (!active) return;
        if (!profileError) setPlayers(Object.fromEntries((profiles || []).map(profile => [profile.id, profile.username])));
      } else setPlayers({});
      setError("");
      setLoading(false);
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [userId]);

  return <section className="recent-battle-history panel">
    <div className="recent-history-heading">
      <div><span className="eyebrow">MATCH RECORD</span><h3>Recent Ranked battles</h3><p>Your latest completed competitive matches and rating changes.</p></div>
      <span className="recent-history-count"><Swords size={14}/>{rows.length} / 12</span>
    </div>
    {loading ? <div className="online-empty">Loading your battle history…</div>
      : error ? <div className="online-empty">{error}</div>
      : rows.length ? <div className="recent-history-list">{rows.map(row => {
        const isOne = row.player_one === userId;
        const opponentId = isOne ? row.player_two : row.player_one;
        const won = row.winner_id === userId;
        const before = isOne ? row.rating_one_before : row.rating_two_before;
        const after = isOne ? row.rating_one_after : row.rating_two_after;
        const delta = Number.isFinite(Number(before)) && Number.isFinite(Number(after)) ? Number(after) - Number(before) : null;
        const ownTeam = isOne ? row.team_one : row.team_two;
        const names = (Array.isArray(ownTeam) ? ownTeam : []).map(slot => slot?.eleon?.name || slot?.name).filter(Boolean);
        return <article className="recent-history-row" key={row.id}>
          <div className={"recent-history-result " + (won ? "win" : "loss")}>{won ? "W" : "L"}</div>
          <div className="recent-history-main">
            <b>{won ? "Victory" : "Defeat"} <span>vs {players[opponentId] || "Opponent"}</span></b>
            <small>{String(row.format || "singles").toUpperCase()} · {row.turns || 0} turns · {dateLabel(row.completed_at)}</small>
            {names.length > 0 && <span className="recent-history-team" title={names.join(", ")}>{names.slice(0, 6).join(" · ")}</span>}
          </div>
          <div className={"recent-history-rating " + (delta > 0 ? "up" : delta < 0 ? "down" : "")}>
            {delta == null ? <small>RATING</small> : <><small>RATING</small><b>{delta > 0 ? "+" : ""}{delta}</b><span>{after} total</span></>}
            {delta > 0 ? <TrendingUp size={14}/> : delta < 0 ? <TrendingDown size={14}/> : <Clock3 size={14}/>}
          </div>
        </article>;
      })}</div>
      : <div className="recent-history-empty"><Swords size={22}/><b>No completed Ranked battles yet</b><span>Your match history and rating changes will appear here after your first verified result.</span></div>}
  </section>;
}
