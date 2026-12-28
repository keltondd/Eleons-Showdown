import { resolveSimpleTurn } from "./eleonDamage.js";
import starterData from "../data/eleons.json" with { type: "json" };

export function createPracticeBattle(player = starterData.eleons[0], enemy = starterData.eleons.find(e => e.name === "Scoraptor")) {
  const make = (eleon) => ({ eleon, name: eleon.name, hp: eleon.baseStats.hp, maxHp: eleon.baseStats.hp });
  return {
    left: make(player),
    right: make(enemy),
    log: [`Local practice battle: ${player.name} vs ${enemy.name}. Choose a move each turn.`],
    turn: 1,
    finished: false
  };
}

export function resolvePracticeTurn(battle, selectedMoveName, level = 50) {
  if (battle.finished) return battle;
  const next = structuredClone(battle);
  const actors = [next.left, next.right].sort((a, b) => b.eleon.baseStats.speed - a.eleon.baseStats.speed);
  for (const actor of actors) {
    const target = actor === next.left ? next.right : next.left;
    if (actor.hp <= 0 || target.hp <= 0) continue;
    const move = actor === next.left
      ? actor.eleon.learnset.find(m => m.name === selectedMoveName && Number(m.power) > 0)
      : actor.eleon.learnset.filter(m => Number(m.power) > 0).sort((a, b) => Number(b.power) - Number(a.power))[0];
    if (!move) {
      next.log.push(`${actor.name} has no selected supported damaging move.`);
      continue;
    }
    const result = resolveSimpleTurn({ attacker: actor.eleon, defender: target.eleon, move, level, roll: 0.92 });
    if (!result.ok) { next.log.push(result.reason); continue; }
    target.hp = Math.max(0, target.hp - result.damage);
    next.log.push(`Turn ${next.turn}: ${actor.name} used ${move.name} — ${result.damage} damage (${(result.damage / target.maxHp * 100).toFixed(1)}% max HP, ${result.effectiveness}× effectiveness).`);
    if (target.hp === 0) next.log.push(`${actor.name} wins the local battle!`);
  }
  next.finished = next.left.hp === 0 || next.right.hp === 0;
  if (!next.finished) next.turn += 1;
  return next;
}
