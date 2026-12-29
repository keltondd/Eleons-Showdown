import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Eye, RefreshCw, Radio, Swords } from "lucide-react";
import { supabase } from "./lib/supabase.js";

function hpPercent(member) {
  return Math.max(0, Math.min(100, (Number(member?.hp) / Math.max(1, Number(member?.maxHp))) * 100));
}

export default function SpectatorHub({ initialBattleId = "", initialMode = "" }) {
  const [matches, setMatches] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const loadMatches = useCallback(async () => {
    const { data, error: requestError } = await supabase.rpc("es_list_spectatable_battles");
    if (requestError) { setError(requestError.message); return; }
    const rows = Array.isArray(data) ? data : [];
    setMatches(rows);
    setError("");
    if (selected && !rows.some(row => row.id === selected.id && row.mode === selected.mode)) {
      setSelected(null);
    }
    if (initialBattleId && initialMode && !selected) {
      const found = rows.find(row => row.id === initialBattleId && row.mode === initialMode);
      if (found) setSelected({ id: found.id, mode: found.mode });
    }
    setLoading(false);
  }, [initialBattleId, initialMode, selected]);

  const loadBattle = useCallback(async (id, mode) => {
    const { data, error: requestError } = await supabase.rpc("es_get_spectator_battle", {
      p_battle_id: id, p_mode: mode
    });
    if (requestError) { setSelected(null); setError(requestError.message); return; }
    setSelected(current => ({ id, mode, snapshot: data }));
    setError("");
  }, []);

  useEffect(() => {
    loadMatches();
    const timer = window.setInterval(loadMatches, 7000);
    return () => window.clearInterval(timer);
  }, [loadMatches]);

  useEffect(() => {
    if (!selected?.id || !selected?.mode) return undefined;
    let active = true;
    const refresh = async () => {
      const { data, error: requestError } = await supabase.rpc("es_get_spectator_battle", {
        p_battle_id: selected.id, p_mode: selected.mode
      });
      if (!active) return;
      if (requestError) { setError(requestError.message); setSelected(current => current?.id === selected.id && current?.mode === selected.mode ? null : current); }
      else {
        setError("");
        setSelected(current => current?.id === selected.id && current?.mode === selected.mode
          ? { ...current, snapshot: data } : current);
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 2200);
    return () => { active = false; window.clearInterval(timer); };
  }, [selected?.id, selected?.mode]);

  const snapshot = selected?.snapshot;
  const battle = snapshot?.battle_state;
  const players = snapshot?.players || [];
  const shareUrl = useMemo(() => selected?.id
    ? window.location.origin + window.location.pathname + "?page=ranked&spectate=" + encodeURIComponent(selected.id) + "&mode=" + encodeURIComponent(selected.mode)
    : "", [selected?.id, selected?.mode]);

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy the link. Copy it from your browser address bar instead.");
    }
  }

  return <section className="spectator-hub">
    <div className="spectator-heading">
      <div><span className="eyebrow">LIVE ARENA</span><h2>Watch a battle</h2><p>Follow active matches without affecting either player's turn.</p></div>
      <button type="button" className="btn secondary small" onClick={loadMatches}><RefreshCw size={14}/> Refresh</button>
    </div>
    {error && <div className="online-feedback error">{error}</div>}
    <div className="spectator-layout">
      <div className="spectator-match-list">
        <div className="spectator-list-heading"><Radio size={14}/> AVAILABLE MATCHES <span>{matches.length}</span></div>
        {loading ? <p className="online-empty">Loading live matches…</p> : matches.length === 0
          ? <p className="online-empty">No live battles are available right now. Completed matches are only watchable through a replay file shared with you.</p>
          : matches.map(match => <button type="button" key={match.mode + match.id}
            className={"spectator-match-card" + (selected?.id === match.id ? " selected" : "")}
            onClick={() => { setSelected({ id: match.id, mode: match.mode }); loadBattle(match.id, match.mode); }}>
            <span className="spectator-match-meta"><b>{match.mode.toUpperCase()}</b><small>{String(match.format || "singles").toUpperCase()} · TURN {match.turn || 1}</small></span>
            <strong>{(match.players || []).map(player => player.username).join("  VS  ") || "Battle"}</strong>
            <span className="spectator-match-footer"><span className={match.status === "active" ? "live-dot" : "complete-dot"}/>{match.status === "active" ? "LIVE NOW" : "COMPLETED"}</span>
          </button>)}
      </div>
      <div className="spectator-view">
        {!snapshot || !battle ? <div className="spectator-empty"><Eye size={26}/><b>Select a battle to spectate</b><span>Battle state, active Eleons, and the battle log will appear here.</span></div> : <>
          <div className="spectator-view-head"><div><span className="eyebrow">{snapshot.mode.toUpperCase()} · {snapshot.format.toUpperCase()}</span><h3>{players.map(player => player.username).join(" vs ")}</h3><small>{snapshot.status === "active" ? "LIVE · AUTO-REFRESHING" : "BATTLE COMPLETE"} · TURN {battle.turn || snapshot.turn}</small></div>
            <button type="button" className="btn secondary small" onClick={copyShareLink}><Copy size={14}/>{copied ? "Copied" : "Share"}</button></div>
          <div className="spectator-sides">{["left", "right"].map((side, index) => {
            const state = battle[side];
            const member = state?.team?.[state.activeIndex];
            const label = players.find(player => Number(player.seat) === index + 1)?.username || "Player " + (index + 1);
            return <div className="spectator-side" key={side}>
              <div className="spectator-side-title"><b>{label}</b><small>{state?.team?.filter(item => item.hp > 0).length || 0} / {state?.team?.length || 0} remaining</small></div>
              {member ? <div className="spectator-active">
                <div className="spectator-active-art">{member.eleon?.sprite ? <img src={member.eleon.sprite} alt=""/> : <Swords size={25}/>}</div>
                <div className="spectator-active-info"><b>{member.name}</b><small>{(member.eleon?.types || []).join(" / ")}</small><div className="spectator-hp"><i style={{ width: hpPercent(member) + "%" }}/></div><small>{member.hp} / {member.maxHp} HP</small></div>
              </div> : <div className="spectator-empty">No active Eleon</div>}
              <div className="spectator-roster">{(state?.team || []).map((item, i) => <span className={item.hp <= 0 ? "fainted" : ""} key={(item.name || "member") + i}>{item.eleon?.sprite && <img src={item.eleon.sprite} alt=""/>}<b>{item.name}</b><small>{Math.round(hpPercent(item))}%</small></span>)}</div>
            </div>;
          })}</div>
          <div className="spectator-field"><span>FIELD</span><b>{battle.field?.terrain || "Neutral"}</b>{battle.field?.turns > 0 && <small>{battle.field.turns} turns remaining</small>}</div>
          <div className="spectator-log"><div className="spectator-list-heading">BATTLE LOG</div>{(battle.log || []).slice(-10).map((line, index) => <p key={index}>{line}</p>)}</div>
        </>}
      </div>
    </div>
  </section>;
}
