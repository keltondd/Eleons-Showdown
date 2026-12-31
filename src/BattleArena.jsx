import React, { useEffect, useRef, useState } from "react";
import { Shield, Sparkles } from "lucide-react";
import passiveData from "./data/passives.json";
import itemData from "./data/items.json";
import { getBattleSpriteClass } from "./engine/battlePresentation.js";
import { getAtlasSpriteUrl } from "./data/atlasSprites.js";

const PASSIVES = new Map(passiveData.passives.map(item => [item.name, item]));
const ITEMS = new Map(itemData.items.map(item => [item.name, item]));

function hpPercent(member) {
  return Math.max(0, Math.min(100, (Number(member?.hp) || 0) / Math.max(1, Number(member?.maxHp) || 1) * 100));
}

function HazardBadges({ hazards = {} }) {
  return <div className="battle-card-hazards" aria-label="Entry hazards">
    {(Number(hazards.caltrops) || 0) > 0 && <span className="battle-card-hazard caltrops-counter">✣ Caltrops <b>{hazards.caltrops}×</b></span>}
    {hazards.tripwire && <span className="battle-card-hazard">⌁ Tripwire</span>}
    {hazards.poisonShards && <span className="battle-card-hazard poison-counter">◆ Poison Shards</span>}
  </div>;
}

function StageBadges({ member, isPlayer }) {
  return <div className="battle-stage-line">
    {isPlayer && <span className="passive-chip" title={`Ability: ${member.passive || "Unknown"} — ${PASSIVES.get(member.passive)?.effect || "No community description recorded."}`}>{member.passive ? `ABILITY · ${member.passive}` : "ABILITY · UNKNOWN"}</span>}
    {Object.entries(member.stages || {}).filter(([, value]) => value !== 0).map(([key, value]) => <span key={key}>{key.replace("magic", "M. ")} {value > 0 ? "+" : ""}{value}</span>)}
    {member.status && <span className={"battle-status status-" + member.status.toLowerCase()}>{member.status.toUpperCase()}</span>}
    {isPlayer && member.heldItem && <span className="battle-item" title={ITEMS.get(member.heldItem)?.effect || "No recorded item description."}>ITEM: {member.heldItem}</span>}
    {member.tauntTurns > 0 && <span className="battle-status status-taunt">TAUNT {member.tauntTurns}</span>}
  </div>;
}

function ActiveCard({ member, isPlayer, hazards, opponentLabel }) {
  if (!member) return null;
  const revealedTitle = (member.revealedMoves || []).map(name => {
    const known = (member.moves || []).find(move => move.name === name);
    return known ? `${known.name} — ${known.pp}/${known.maxPp} energy remaining` : name;
  }).join("\n");
  return <div className={"showdown-active-card" + (!isPlayer ? " enemy-information-hover" : "")} title={!isPlayer ? revealedTitle : undefined}>
    <div className="showdown-card-top"><b>{member.name}</b><span className="battle-card-meta"><i className="battle-level-chip">LV. 50</i>{isPlayer ? "YOUR ACTIVE ELEON" : opponentLabel}</span></div>
    <div className="showdown-hp-track"><i className={hpPercent(member) <= 20 ? "low" : ""} style={{ width: hpPercent(member) + "%" }}/></div>
    <div className="showdown-hp-text">{member.hp} / {member.maxHp} HP · {hpPercent(member).toFixed(1)}%</div>
    <HazardBadges hazards={hazards}/>
    <StageBadges member={member} isPlayer={isPlayer}/>
    <div className="showdown-types">{(member.eleon?.types || []).map(type => <span className={"type-chip type-" + type.toLowerCase()} key={type}>{type}</span>)}</div>
  </div>;
}

export default function BattleArena({
  battle, playerSide = "left", battleAnimation = "", battleActionLabel = "",
  battleMoveCallout = null, fieldCueKey = 0, battlefieldId = "abyss",
  battlefieldName = "Battle Arena", opponentLabel = "OPPOSING ELEON"
}) {
  const enemySide = playerSide === "left" ? "right" : "left";
  const [damageFlash, setDamageFlash] = useState({ player: false, opponent: false });
  const [damageFlashKey, setDamageFlashKey] = useState(0);
  const previousHp = useRef(null);
  const flashTimer = useRef(null);
  const hpSignature = ["left", "right"].map(side => (battle?.[side]?.team || []).map(member => Number(member?.hp) || 0).join(",") + ":" + String(battle?.[side]?.activeIndex ?? "")).join("|");
  useEffect(() => {
    if (!battle?.left?.team || !battle?.right?.team) return;
    const current = {};
    const damaged = { player: false, opponent: false };
    for (const side of ["left", "right"]) {
      const team = battle[side]?.team || [];
      const activeIndex = battle[side]?.activeIndex;
      current[side] = team.map(item => Number(item?.hp) || 0);
      // Detect HP loss regardless of whether it came from a move, recoil,
      // status, hazards, weather, an ability, or a held item.
      const member = team[activeIndex];
      const prior = previousHp.current?.[side]?.[activeIndex];
      if (member && prior != null && Number(member.hp) < prior) {
        damaged[side === playerSide ? "player" : "opponent"] = true;
      }
    }
    previousHp.current = current;
    if (damaged.player || damaged.opponent) {
      setDamageFlash(damaged);
      // Restart the CSS animation when consecutive hits happen before timeout.
      setDamageFlashKey(key => key + 1);
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => {
        setDamageFlash({ player: false, opponent: false });
        flashTimer.current = null;
      }, 680);
    }
  }, [hpSignature, playerSide]);
  useEffect(() => () => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = null;
  }, []);
  const player = battle?.[playerSide]?.team?.[battle[playerSide].activeIndex];
  const enemy = battle?.[enemySide]?.team?.[battle[enemySide].activeIndex];
  if (!player || !enemy) return <div className="showdown-field arena-abyss">Preparing the battle arena…</div>;
  const playerSpriteClass = getBattleSpriteClass(battleAnimation, "player");
  const enemySpriteClass = getBattleSpriteClass(battleAnimation, "opponent");
  return <div className={`showdown-field battle-arena-shared arena-${battlefieldId} ${battleAnimation ? "battle-impact-active battle-animation-" + battleAnimation : ""}`}>
    <div className="battlefield-label"><b>{battlefieldName}</b></div>
    {battle.field?.terrain && <div className="battlefield-field-effect" key={fieldCueKey}><span>FIELD EFFECT</span><b>{battle.field.terrain}</b>{battle.field.turns > 0 && <small>{battle.field.turns} TURNS LEFT</small>}</div>}
    {battleActionLabel && <div className="battle-action-banner" key={battleActionLabel}>{battleActionLabel}</div>}
    <div className={"arena-atmosphere atmosphere-" + battlefieldId} aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/></div>
    <div className="showdown-side enemy-side">
      {battleMoveCallout?.side === "opponent" && <div className="battle-move-callout" key={battleMoveCallout.text}>{battleMoveCallout.text}</div>}
      <ActiveCard member={enemy} isPlayer={false} hazards={battle.hazards?.[enemySide]} opponentLabel={opponentLabel}/>
      <div key={"enemy-" + damageFlashKey} className={"showdown-sprite enemy-sprite " + enemySpriteClass + (damageFlash.opponent ? " battle-damage-flash" : "")}>{getAtlasSpriteUrl(enemy.eleon) ? <img src={getAtlasSpriteUrl(enemy.eleon)} alt={enemy.name}/> : <Shield size={58}/>}</div>
    </div>
    <div className="showdown-side player-side">
      {battleMoveCallout?.side === "player" && <div className="battle-move-callout" key={battleMoveCallout.text}>{battleMoveCallout.text}</div>}
      <div key={"player-" + damageFlashKey} className={"showdown-sprite player-sprite " + playerSpriteClass + (damageFlash.player ? " battle-damage-flash" : "")}>{getAtlasSpriteUrl(player.eleon) ? <img src={getAtlasSpriteUrl(player.eleon)} alt={player.name}/> : <Sparkles size={58}/>}</div>
      <ActiveCard member={player} isPlayer hazards={battle.hazards?.[playerSide]} opponentLabel={opponentLabel}/>
    </div>
  </div>;
}
