import React, { useEffect, useMemo, useState } from "react";
import { Play, Pause, ChevronLeft, ChevronRight, Upload, X, SkipBack, SkipForward } from "lucide-react";

function readSide(side) {
  return side && typeof side === "object" ? side : { team: [], activeIndex: 0 };
}
function memberName(member) {
  return member?.eleon?.name || member?.name || "Unknown Eleon";
}
function healthPercent(member) {
  const hp = Number(member?.hp);
  const maxHp = Number(member?.maxHp);
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return 0;
  return Math.max(0, Math.min(100, hp / maxHp * 100));
}
function sideName(replay, side) {
  const player = replay?.players?.find(entry => entry.seat === (side === "left" ? 1 : 2));
  return player?.username || (side === "left" ? "Player 1" : "Player 2");
}

export default function ReplayViewer({ replay: initialReplay, onClose }) {
  const [replay, setReplay] = useState(initialReplay?.loadOnly ? null : (initialReplay || null));
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const frames = useMemo(() => {
    if (!replay?.initialState || !Array.isArray(replay.turns)) return [];
    return [
      { turn: replay.initialState.turn ?? 0, state: replay.initialState, label: "Initial state" },
      ...replay.turns.map((entry, i) => ({ turn: entry.turn ?? i + 1, state: entry.state, label: "Turn " + (entry.turn ?? i + 1) }))
    ].filter(frame => frame.state && typeof frame.state === "object");
  }, [replay]);

  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    if (index >= frames.length - 1) { setPlaying(false); return undefined; }
    const timer = window.setInterval(() => setIndex(current => Math.min(frames.length - 1, current + 1)), 1100);
    return () => window.clearInterval(timer);
  }, [playing, frames.length, index]);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [replay]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = event => {
      if (event.key === "Escape") onClose?.();
      if (event.key === "ArrowLeft") { setPlaying(false); setIndex(current => Math.max(0, current - 1)); }
      if (event.key === "ArrowRight") { setPlaying(false); setIndex(current => Math.min(frames.length - 1, current + 1)); }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, frames.length]);

  function loadFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setLoading(true);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed?.format !== "eleons-showdown-replay" || !parsed.initialState || !Array.isArray(parsed.turns)) {
          throw new Error("That file is not a supported Eleons Showdown replay.");
        }
        if (!parsed.turns.every(turn => turn && turn.state && typeof turn.state === "object")) {
          throw new Error("This replay is missing one or more turn snapshots.");
        }
        setReplay(parsed);
      } catch (e) {
        setError(e.message || "Could not read that replay file.");
      } finally {
        setLoading(false);
      }
    };
    reader.onerror = () => {
      setLoading(false);
      setError("The replay file could not be read. Try choosing it again.");
    };
    reader.readAsText(file);
    event.target.value = "";
  }

  const frame = frames[index];
  const state = frame?.state || {};
  const sides = { left: readSide(state.left), right: readSide(state.right) };
  const viewerSide = replay?.viewerSide === "right" ? "right" : "left";
  const orderedSides = viewerSide === "right" ? ["right", "left"] : ["left", "right"];
  const activeFor = side => {
    const value = sides[side];
    return value.team?.[value.activeIndex] || null;
  };
  const log = (Array.isArray(state.log) ? state.log : []).slice(-10);
  const fallbackLog = Array.isArray(frame?.log) ? frame.log.slice(-10) : [];
  const displayLog = log.length ? log : fallbackLog;

  return <div className="replay-modal-backdrop" role="dialog" aria-modal="true" aria-label="Battle replay viewer">
    <section className="replay-viewer panel" aria-busy={loading}>
      <header className="replay-viewer-head">
        <div>
          <span className="eyebrow">ELEONS SHOWDOWN · REPLAY</span>
          <h2>{replay?.mode ? replay.mode.toUpperCase() + " BATTLE" : "BATTLE REPLAY"}</h2>
          <p>{replay?.completed ? "Completed battle" : "Saved battle"}{replay?.winner ? " · Winner: " + replay.winner : ""}</p>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close replay viewer"><X size={18}/></button>
      </header>

      {!replay && <div className="replay-load-empty">
        <p>Load a saved replay JSON file to watch the battle turn by turn.</p>
        <label className="btn primary upload-btn"><Upload size={15}/> {loading ? "Reading replay…" : "Load replay"}<input type="file" accept=".json,application/json" onChange={loadFile} disabled={loading}/></label>
      </div>}
      {error && <div className="online-feedback error" role="alert">{error}</div>}

      {replay && frame && <>
        <div className="replay-scoreboard">
          {orderedSides.map((side, position) => {
            const member = activeFor(side);
            const label = replay.viewerSide ? (position === 0 ? "YOUR SIDE" : "OPPONENT") : sideName(replay, side);
            return <article className="replay-combatant" key={side}>
              <small>{label}</small>
              <div className="replay-combatant-main">
                {member?.eleon?.sprite || member?.sprite ? <img src={member.eleon?.sprite || member.sprite} alt={memberName(member)}/> : <span className="replay-sprite-placeholder">?</span>}
                <div>
                  <b>{memberName(member)}</b>
                  <span>{member ? Number(member.hp ?? 0) + " / " + Number(member.maxHp ?? 0) + " HP" : "No active Eleon"}</span>
                  <i><em style={{width: healthPercent(member) + "%"}}/></i>
                  <small>{(member?.eleon?.types || member?.types || []).join(" / ")}{member?.status ? " · " + String(member.status).toUpperCase() : ""}</small>
                </div>
              </div>
            </article>;
          })}
        </div>

        <div className="replay-turn-heading"><b>{frame.label}</b><span>Turn {frame.turn} · {index + 1} / {frames.length}</span></div>
        <input className="replay-scrubber" aria-label="Replay turn" type="range" min="0" max={Math.max(0, frames.length - 1)} value={index} onChange={event => { setPlaying(false); setIndex(Number(event.target.value)); }}/>
        <div className="replay-controls">
          <button className="btn secondary small" onClick={() => { setPlaying(false); setIndex(0); }} title="First frame" aria-label="First frame"><SkipBack size={15}/></button>
          <button className="btn secondary small" onClick={() => { setPlaying(false); setIndex(current => Math.max(0, current - 1)); }} disabled={index === 0}><ChevronLeft size={16}/> Previous</button>
          <button className="btn primary small" onClick={() => { if (index === frames.length - 1) setIndex(0); setPlaying(value => !value); }} disabled={frames.length < 2}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? "Pause" : "Play"}</button>
          <button className="btn secondary small" onClick={() => { setPlaying(false); setIndex(current => Math.min(frames.length - 1, current + 1)); }} disabled={index === frames.length - 1}>Next <ChevronRight size={16}/></button>
          <button className="btn secondary small" onClick={() => { setPlaying(false); setIndex(frames.length - 1); }} title="Last frame" aria-label="Last frame"><SkipForward size={15}/></button>
        </div>
        <div className="replay-log panel">
          <div className="panel-title">BATTLE LOG AT THIS POINT</div>
          {displayLog.length ? displayLog.map((line, i) => <p key={i}>{line}</p>) : <p className="muted">No battle log entries in this snapshot.</p>}
        </div>
        <div className="replay-team-summary">
          <span>TEAM STATUS</span>
          <div>{orderedSides.map(side => {
            const team = sides[side].team || [];
            const label = replay.viewerSide ? (side === viewerSide ? "Your team" : "Opponent team") : sideName(replay, side) + " team";
            return <p key={side}><b>{label}:</b> {team.map(member => memberName(member) + " " + Math.round(healthPercent(member)) + "%" + (member?.status ? " · " + String(member.status).toUpperCase() : "")).join(" · ") || "Unavailable"}</p>;
          })}</div>
        </div>
      </>}
      {replay && !frame && <div className="replay-load-empty"><p>This replay does not contain any readable battle snapshots.</p></div>}
      {replay && <footer className="replay-viewer-footer">
        <label className="btn secondary small upload-btn"><Upload size={14}/> {loading ? "Reading…" : "Load another"}<input type="file" accept=".json,application/json" onChange={loadFile} disabled={loading}/></label>
        <span>{frames.length} recorded snapshots</span>
      </footer>}
    </section>
  </div>;
}
