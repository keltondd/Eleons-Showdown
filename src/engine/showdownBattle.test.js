import test from "node:test";
import assert from "node:assert/strict";
import { createShowdownBattle, resolveShowdownTurn, getActiveMember } from "./showdownBattle.js";
import starterData from "../data/eleons.json" with { type: "json" };

const [vinuki, cascub, scoraptor] = starterData.eleons;

test("creates team battle state with active Eleons and four-move limit", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  assert.equal(battle.left.team.length, 2);
  assert.equal(getActiveMember(battle.left).name, "Vinuki");
  assert.ok(getActiveMember(battle.left).moves.length <= 4);
});

test("resolves a selected move and records a battle log", () => {
  const battle = createShowdownBattle([vinuki], [cascub]);
  const move = battle.left.team[0].moves.find(item => Number(item.power) > 0);
  const next = resolveShowdownTurn(battle, { type: "move", move: move.name });
  assert.ok(next.log.some(line => line.includes(move.name)));
  assert.ok(next.right.team[0].hp < next.right.team[0].maxHp || next.left.team[0].hp < next.left.team[0].maxHp);
});

test("switching replaces the active Eleon and consumes a turn", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  const next = resolveShowdownTurn(battle, { type: "switch", index: 1 });
  assert.equal(getActiveMember(next.left).name, "Cascub");
  assert.ok(next.log.some(line => line.includes("Go, Cascub")));
});

test("rejects switching to a fainted or current member", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  const next = resolveShowdownTurn(battle, { type: "switch", index: 0 });
  assert.equal(next, battle);
});

test("decrements PP for both sides after a move is used", () => {
  const battle = createShowdownBattle([vinuki], [cascub]);
  const move = battle.left.team[0].moves.find(item => Number(item.power) > 0);
  const startingPp = move.pp;
  const next = resolveShowdownTurn(battle, { type: "move", move: move.name });
  assert.equal(next.left.team[0].moves.find(item => item.name === move.name).pp, startingPp - 1);
});

test("misses when the accuracy check fails", () => {
  const attacker = { ...vinuki, learnset: [{ ...vinuki.learnset[0], accuracy: 50 }] };
  const defender = { ...cascub, learnset: cascub.learnset.map(move => ({ ...move })) };
  const battle = createShowdownBattle([attacker], [defender]);
  const next = resolveShowdownTurn(battle, { type: "move", move: attacker.learnset[0].name }, 50, 0.92, () => 0.99);
  assert.ok(next.log.some(line => line.includes("but it missed")));
});

test("status moves apply recorded stat boosts", () => {
  const user = { ...vinuki, learnset: [...vinuki.learnset, { name: "Bulk", type: "Martial", category: "status", power: null, accuracy: null, uses: 10, effect: "Raises the user's Defense by 1." }] };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Bulk"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" });
  assert.equal(next.left.team[0].stages.defense, 1);
  assert.ok(next.log.some(line => line.includes("Defense rose")));
});

test("status moves can lower opponent stats", () => {
  const user = { ...vinuki, learnset: [...vinuki.learnset, { name: "Bellow", type: "Basic", category: "status", power: null, accuracy: null, uses: 10, effect: "Lowers Attack by 1 on every opponent." }] };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Bellow"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bellow" });
  assert.equal(next.right.team[0].stages.attack, -1);
});

test("multi-stat status effects change each listed stat once", () => {
  const user = { ...vinuki, learnset: [...vinuki.learnset, { name: "Bully", type: "Dark", category: "status", power: null, accuracy: null, uses: 10, effect: "Lowers Defense and Magic Defense by 1." }] };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Bully"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bully" });
  assert.equal(next.right.team[0].stages.defense, -1);
  assert.equal(next.right.team[0].stages.magicDefense, -1);
});
