import { resolveSimpleTurn } from "./eleonDamage.js";

export const MATCH_FORMATS = Object.freeze({ singles: 1, doubles: 2 });
export const TURN_SECONDS = 60;

function clone(value) { return structuredClone(value); }
function makeCombatant(eleon) {
  if (!eleon?.id || !eleon?.baseStats?.hp) throw new TypeError("Every team member needs an id and complete base stats.");
  return {
    id: eleon.id, name: eleon.name, types: [...(eleon.types ?? [])],
    baseStats: clone(eleon.baseStats), learnset: clone(eleon.learnset ?? []),
    maxHp: Number(eleon.baseStats.hp), hp: Number(eleon.baseStats.hp)
  };
}
function alive(team, slot) { return Boolean(team[slot] && team[slot].hp > 0); }

export function createMatch({ format = "singles", teams, level = 50, now = Date.now() }) {
  const activeCount = MATCH_FORMATS[format];
  if (!activeCount) throw new TypeError("Format must be singles or doubles.");
  if (!Array.isArray(teams) || teams.length !== 2 || teams.some(t => !Array.isArray(t) || t.length !== 6)) {
    throw new TypeError("A match requires two complete six-Eleon teams.");
  }
  const normalized = teams.map(team => team.map(makeCombatant));
  const ids = normalized.map(team => team.map(e => e.id));
  if (ids.some(list => new Set(list).size !== list.length)) throw new TypeError("Each team must contain unique Eleons.");
  return {
    format, activeCount, level, turn: 1, status: "active", winner: null,
    turnStartedAt: now, turnDeadline: now + TURN_SECONDS * 1000,
    sides: normalized.map(team => ({ team, active: Array.from({ length: activeCount }, (_, i) => i) })),
    log: [`Match started: ${format}.`]
  };
}

export function legalActions(match, sideIndex, actorSlot = 0) {
  const side = match.sides[sideIndex];
  if (!side || !Number.isInteger(actorSlot) || actorSlot < 0 || actorSlot >= side.activeCount) return [];
  const teamIndex = side.active[actorSlot];
  const actor = side.team[teamIndex];
  if (!actor || match.status !== "active") return [];
  const moves = actor.hp > 0 ? actor.learnset.filter(m => Number(m.power) > 0).map(m => ({
    type: "move", actorSlot, moveName: m.name, supported: true
  })) : [];
  const switches = side.team.map((eleon, index) => ({ eleon, index }))
    .filter(({ eleon, index }) => eleon.hp > 0 && !side.active.includes(index))
    .map(({ eleon, index }) => ({ type: "switch", actorSlot, benchSlot: index, name: eleon.name }));
  return [...moves, ...switches];
}

export function resolveMatchTurn(match, actionsBySide, { now = Date.now(), rolls = {} } = {}) {
  if (match.status !== "active") throw new Error("This match has already ended.");
  if (now > match.turnDeadline) throw new Error("Turn deadline passed; timeout handling must be resolved by the match host.");
  if (!Array.isArray(actionsBySide) || actionsBySide.length !== 2) throw new TypeError("Actions for both sides are required.");
  const next = clone(match);
  const scheduled = [];
  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const actions = actionsBySide[sideIndex];
    if (!Array.isArray(actions) || actions.length !== next.activeCount) throw new TypeError("Each side must submit one action per active slot.");
    const side = next.sides[sideIndex];
    actions.forEach((action, actorSlot) => {
      if (!action || action.actorSlot !== actorSlot) throw new TypeError("Action actorSlot must match its active slot.");
      const actorIndex = side.active[actorSlot];
      const actor = side.team[actorIndex];
      if (!actor) throw new Error("Missing active Eleon.");
      if (action.type === "switch") {
        if (!Number.isInteger(action.benchSlot) || !side.team[action.benchSlot] || side.team[action.benchSlot].hp <= 0 || side.active.includes(action.benchSlot)) {
          throw new Error("Invalid switch target.");
        }
      } else if (action.type === "move") {
        if (actor.hp <= 0) throw new Error("A fainted Eleon must switch before it can act.");
        const move = actor.learnset.find(m => m.name === action.moveName);
        if (!move || !Number(move.power) || move.category === "status") throw new Error("Choose a supported damaging move from this Eleon's learnset.");
        const targetSide = next.sides[1 - sideIndex];
        const targetSlot = action.targetSlot ?? 0;
        if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= targetSide.activeCount) throw new Error("Invalid target slot.");
        scheduled.push({ sideIndex, actorSlot, actorIndex, move, targetSlot, speed: actor.baseStats.speed });
      } else throw new Error("Unknown action type.");
    });
  }
  // Switches resolve before attacks; attacks then resolve from highest Speed.
  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    actionsBySide[sideIndex].forEach((action, actorSlot) => {
      if (action.type !== "switch") return;
      const side = next.sides[sideIndex];
      const outgoing = side.team[side.active[actorSlot]];
      side.active[actorSlot] = action.benchSlot;
      next.log.push(`${outgoing.name} switched out for ${side.team[action.benchSlot].name}.`);
    });
  }
  scheduled.sort((a, b) => b.speed - a.speed || a.sideIndex - b.sideIndex || a.actorSlot - b.actorSlot);
  for (const item of scheduled) {
    const actorSide = next.sides[item.sideIndex];
    const targetSide = next.sides[1 - item.sideIndex];
    const actor = actorSide.team[actorSide.active[item.actorSlot]];
    const targetIndex = targetSide.active[item.targetSlot];
    const target = targetSide.team[targetIndex];
    if (!actor || actor.hp <= 0 || !target || target.hp <= 0) continue;
    const roll = rolls[`${item.sideIndex}:${item.actorSlot}`] ?? 0.92;
    const result = resolveSimpleTurn({ attacker: actor, defender: target, move: item.move, level: next.level, roll });
    if (!result.ok) { next.log.push(result.reason); continue; }
    target.hp = Math.max(0, target.hp - result.damage);
    next.log.push(`${actor.name} used ${item.move.name} on ${target.name}: ${result.damage} damage (${(result.damage / target.maxHp * 100).toFixed(1)}% max HP).`);
    if (target.hp === 0) next.log.push(`${target.name} was knocked out.`);
  }
  const remaining = next.sides.map(side => side.team.some(e => e.hp > 0));
  if (!remaining[0] || !remaining[1]) {
    next.status = "finished";
    next.winner = remaining[0] ? 0 : remaining[1] ? 1 : null;
    next.log.push(next.winner === null ? "The match ended in a draw." : `Side ${next.winner + 1} wins!`);
  } else {
    next.turn += 1;
    next.turnStartedAt = now;
    next.turnDeadline = now + TURN_SECONDS * 1000;
  }
  return next;
}

export function getMatchSnapshot(match) {
  return {
    format: match.format, turn: match.turn, status: match.status, winner: match.winner,
    turnDeadline: match.turnDeadline,
    sides: match.sides.map(side => ({
      active: side.active.map(index => ({ index, ...side.team[index] })),
      bench: side.team.map((eleon, index) => ({ index, ...eleon })).filter(e => !side.active.includes(e.index))
    })),
    log: [...match.log]
  };
}
