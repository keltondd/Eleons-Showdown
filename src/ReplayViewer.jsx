import React, { useEffect, useMemo, useState } from "react";
import { Play, Pause, ChevronLeft, ChevronRight, Upload, X, SkipBack, SkipForward } from "lucide-react";

function readSide(side) {
  if (!side) return { team: [], activeIndex: 0 };
  return side;
}
function memberName(member) {
  return member?.eleon?.name || member?.name || "Unknown Eleon";
}
export default function ReplayViewer({ replay: initialReplay, onClose }) {
  const [replay, setReplay] = useState(initialReplay?.loadOnly ? null : (initialReplay || null));
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const frames = useMemo(() => {
    if (!replay?.initialState || !Array.isArray(replay.turns)) return [];
    return [
      { turn: replay.initialState.turn ?? 0, state: replay.initialState, log: replay.initialState.log || [], label: "Initial state" },
      ...replay.turns.map((entry, i) => ({ turn: entry.turn ?? i + 1, state: entry.state, log: entry.log || [], action: entry.action, label: "Turn " + (entry.turn ?? i + 1) }))
    ].filter(frame => frame.state);
  }, [replay]);
  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    if (index >= frames.length - 1) { setPlaying(false); return undefined; }
    const timer = window.setInterval(() => setIndex(current => Math.min(frames.length - 1, current + 1)), 1100);
    return () => window.clearInterval(timer);
  }, [playing, frames.length, index]);
  useEffect(() => { setIndex(0); setPlaying(false); }, [replay]);
  function loadFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed.format !== "eleons-showdown-replay" || !parsed.initialState || !Array.isArray(parsed.turns)) {
          throw new Error("That file is not a supported Eleons Showdown replay.");
        }
        if (!parsed.turns.every(turn => turn && turn.state)) throw new Error("This replay is missing one or more turn snapshots.");
        setReplay(parsed); setError("");
      } catch (e) { setError(e.message || "Could not read that replay file."); }
    };
    reader.readAsText(file);
    event.target.value = "";
  }
  const frame = frames[index];
  const state = frame?.state || {};
  const left = readSide(state.left), right = readSide(state.right);
  const activeLeft = left.team?.[left.activeIndex] || null, activeRight = right.team?.[right.activeIndex] || null;
  const pct = member => Math.max(0, Math.min(100, (Number(member?.hp) / Math.max(1, Number(member?.maxHp) || 1)) * 100));
  const log = (state.log || []).slice(-10);
  return <div className="replay-modal-backdrop" role="dialog" aria-modal="true" aria-label="Battle replay viewer">
    <section className="replay-viewer panel">
      <header className="replay-viewer-head"><div><span className="eyebrow">ELEONS SHOWDOWN · REPLAY</span><h2>{replay?.mode ? replay.mode.toUpperCase() + " BATTLE" : "BATTLE REPLAY"}</h2><p>{replay?.completed ? "Completed battle" : "Saved battle"}{replay?.winner ? " · Winner: " + replay.winner : ""}</p></div><button className="icon-button" onClick={onClose} aria-label="Close replay viewer"><X size={18}/></button></header>
      {!replay && <div className="replay-load-empty"><p>Load a saved replay JSON file to watch the battle turn by turn.</p><label className="btn primary upload-btn"><Upload size={15}/> Load replay<input type="file" accept=".json,application/json" onChange={loadFile}/></label></div>}
      {error && <div className="online-feedback error">{error}</div>}
      {replay && frame && <>
        <div className="replay-scoreboard">
          {[["YOUR SIDE",activeLeft],["OPPONENT",activeRight]].map(([label,member])=><article className="replay-combatant" key={label}><small>{label}</small><div className="replay-combatant-main">{member?.eleon?.sprite || member?.sprite ? <img src={member.eleon?.sprite || member.sprite} alt=""/> : <span className="replay-sprite-placeholder">?</span>}<div><b>{memberName(member)}</b><span>{member ? member.hp + " / " + member.maxHp + " HP" : "No active Eleon"}</span><i><em style={{width:pct(member)+"%"}}/></i><small>{(member?.eleon?.types || member?.types || []).join(" / ")}</small></div></div></article>)}
        </div>
        <div className="replay-turn-heading"><b>{frame.label}</b><span>Turn {frame.turn} · {index + 1} / {frames.length}</span></div>
        <input className="replay-scrubber" aria-label="Replay turn" type="range" min="0" max={Math.max(0,frames.length-1)} value={index} onChange={e=>{setPlaying(false);setIndex(Number(e.target.value));}}/>
        <div className="replay-controls"><button className="btn secondary small" onClick={()=>{setPlaying(false);setIndex(0);}} title="First frame"><SkipBack size={15}/></button><button className="btn secondary small" onClick={()=>{setPlaying(false);setIndex(i=>Math.max(0,i-1));}} disabled={index===0}><ChevronLeft size={16}/> Previous</button><button className="btn primary small" onClick={()=>{if(index===frames.length-1)setIndex(0);setPlaying(v=>!v);}} disabled={frames.length<2}>{playing?<Pause size={15}/>:<Play size={15}/>} {playing?"Pause":"Play"}</button><button className="btn secondary small" onClick={()=>{setPlaying(false);setIndex(i=>Math.min(frames.length-1,i+1));}} disabled={index===frames.length-1}>Next <ChevronRight size={16}/></button><button className="btn secondary small" onClick={()=>{setPlaying(false);setIndex(frames.length-1);}} title="Last frame"><SkipForward size={15}/></button></div>
        <div className="replay-log panel"><div className="panel-title">BATTLE LOG AT THIS POINT</div>{log.length ? log.map((line,i)=><p key={i}>{line}</p>) : <p className="muted">No battle log entries in this snapshot.</p>}</div>
        <div className="replay-team-summary"><span>TEAM STATUS</span><div>{[["Your team",left],["Opponent team",right]].map(([name,side])=><p key={name}><b>{name}:</b> {(side.team||[]).map(member=>memberName(member)+" "+Math.round(pct(member))+"%").join(" · ") || "Unavailable"}</p>)}</div></div>
      </>}
      {replay && <footer className="replay-viewer-footer"><label className="btn secondary small upload-btn"><Upload size={14}/> Load another<input type="file" accept=".json,application/json" onChange={loadFile}/></label><span>{frames.length} recorded snapshots</span></footer>}
    </section>
  </div>;
}
