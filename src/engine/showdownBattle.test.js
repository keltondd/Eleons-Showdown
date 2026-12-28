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
