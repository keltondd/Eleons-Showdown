import { resolveSimpleTurn } from "./eleonDamage.js";
import starterData from "../data/eleons.json" with { type: "json" };

function makeMember(entry) {
  const eleon = entry?.eleon ?? entry;
  if (!eleon?.baseStats || !Array.isArray(eleon.learnset)) return null;
  const chosen = Array.isArray(entry?.moves) ? entry.moves.filter(Boolean) : [];
  const learned = chosen.length
    ? chosen.map(name => eleon.learnset.find(move => move.name === name)).filter(Boolean)
    : eleon.learnset.filter(move => Number(move.power) > 0).slice(0, 4);
  return {
    eleon,
    name: eleon.name,
    hp: Number(eleon.baseStats.hp),
    maxHp: Number(eleon.baseStats.hp),
    moves: learned.slice(0, 4).map(move => ({ ...move, pp: Number(move.uses) > 0 ? Number(move.uses) : 20, maxPp: Number(move.uses) > 0 ? Number(move.uses) : 20 }))
  };
}

function alive(team) {
  return team.some(member => member.hp > 0);
}

function nextAlive(team, currentIndex) {
  return team.findIndex((member, index) => index !== currentIndex && member.hp > 0);
}

export function createShowdownBattle(playerTeam = [starterData.eleons[0]], enemyTeam = [starterData.eleons[2]]) {
  const left = (Array.isArray(playerTeam) ? playerTeam : [playerTeam]).map(makeMember).filter(Boolean);
  const right = (Array.isArray(enemyTeam) ? enemyTeam : [enemyTeam]).map(makeMember).filter(Boolean);
  if (!left.length || !right.length) throw new TypeError("Both battle teams need at least one Eleon with base stats and a learnset.");
  return {
    left: { team: left, activeIndex: 0 },
    right: { team: right, activeIndex: 0 },
    turn: 1,
    finished: false,
    needsSwitch: false,
    log: [`Battle started! ${left.length} vs ${right.length}. ${left[0].name} entered the battle!`, `The opposing ${right[0].name} appeared!`]
  };
}

function attack(state, actorSide, move, level, roll, rng) {
  const targetSide = actorSide === "left" ? "right" : "left";
  const actor = state[actorSide].team[state[actorSide].activeIndex];
  const target = state[targetSide].team[state[targetSide].activeIndex];
  if (!actor || !target || actor.hp <= 0 || target.hp <= 0 || !move || move.pp <= 0) return;
  move.pp -= 1;
  if (Number(move.accuracy) > 0 && rng() * 100 >= Number(move.accuracy)) {
    state.log.push(`${actor.name} used ${move.name}, but it missed!`);
    return;
  }
  const result = resolveSimpleTurn({ attacker: actor.eleon, defender: target.eleon, move, level, roll });
  if (!result.ok) {
    state.log.push(result.reason);
    return;
  }
  target.hp = Math.max(0, target.hp - result.damage);
  state.log.push(`${actor.name} used ${move.name}! ${result.damage} damage (${(result.damage / target.maxHp * 100).toFixed(1)}% HP, ${result.effectiveness}× effectiveness).`);
  if (target.hp === 0) {
    state.log.push(`${target.name} was knocked out!`);
    if (targetSide === "right") {
      const replacement = nextAlive(state.right.team, state.right.activeIndex);
      if (replacement >= 0) {
        state.right.activeIndex = replacement;
        state.log.push(`The opposing trainer sent out ${state.right.team[replacement].name}!`);
      }
    } else {
      state.needsSwitch = alive(state.left.team);
    }
  }
}

export function resolveShowdownTurn(battle, action, level = 50, roll = 0.92, rng = Math.random) {
  if (battle.finished) return battle;
  const next = structuredClone(battle);
  const player = next.left.team[next.left.activeIndex];
  const requested = action ?? {};
  if (requested.type === "switch") {
    const replacement = next.left.team[Number(requested.index)];
    if (!replacement || replacement.hp <= 0 || Number(requested.index) === next.left.activeIndex) return battle;
    next.left.activeIndex = Number(requested.index);
    next.needsSwitch = false;
    next.log.push(`Come back, ${player.name}! Go, ${replacement.name}!`);
    if (battle.needsSwitch) {
      next.log.push("Choose a move for your new active Eleon.");
      next.turn += 1;
      next.finished = !alive(next.right.team);
      return next;
    }
    const enemy = next.right.team[next.right.activeIndex];
    const enemyMove = enemy.moves.filter(move => Number(move.power) > 0 && move.pp > 0).sort((a, b) => Number(b.power) - Number(a.power))[0];
    if (enemyMove) attack(next, "right", enemyMove, level, roll, rng);
  } else {
    if (battle.needsSwitch) return battle;
    const move = player.moves.find(item => item.name === requested.move && Number(item.power) > 0);
    if (!move) return battle;
    const enemy = next.right.team[next.right.activeIndex];
    const enemyMove = enemy.moves.filter(item => Number(item.power) > 0 && item.pp > 0).sort((a, b) => Number(b.power) - Number(a.power))[0];
    const playerFirst = Number(player.eleon.baseStats.speed) >= Number(enemy.eleon.baseStats.speed);
    const actions = playerFirst
      ? [["left", move], ["right", enemyMove]]
      : [["right", enemyMove], ["left", move]];
    for (const [side, chosen] of actions) {
      if (next.finished || next.needsSwitch) break;
      const opposingSide = side === "left" ? "right" : "left";
      const active = next[side].team[next[side].activeIndex];
      const opposing = next[opposingSide].team[next[opposingSide].activeIndex];
      const opposingIndexBefore = next[opposingSide].activeIndex;
      if (active?.hp > 0 && opposing?.hp > 0 && chosen) attack(next, side, chosen, level, roll, rng);
      // A replacement sent out after a knockout does not get to act in the same turn.
      if (side === "left" && next.right.activeIndex !== opposingIndexBefore) break;
    }
  }
  if (!alive(next.left.team) || !alive(next.right.team)) {
    next.finished = true;
    next.needsSwitch = false;
    next.log.push(alive(next.left.team) ? "You won the battle!" : "You lost the battle!");
  } else if (!next.needsSwitch) {
    next.turn += 1;
  }
  return next;
}

export function getActiveMember(side) {
  return side.team[side.activeIndex] ?? null;
}
