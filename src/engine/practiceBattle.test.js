import test from "node:test";
import assert from "node:assert/strict";
import records from "../data/eleons.json" with { type: "json" };
import { createPracticeBattle, resolvePracticeTurn } from "./practiceBattle.js";

const vinuki = records.eleons.find(e => e.name === "Vinuki");
const cascub = records.eleons.find(e => e.name === "Cascub");
const scoraptor = records.eleons.find(e => e.name === "Scoraptor");

test("creates a practice battle with the chosen matchup", () => {
  const battle = createPracticeBattle(cascub, vinuki);
  assert.equal(battle.left.name, "Cascub");
  assert.equal(battle.right.name, "Vinuki");
  assert.equal(battle.left.hp, cascub.baseStats.hp);
});

test("uses the player's selected move rather than the first learnset move", () => {
  const battle = createPracticeBattle(vinuki, scoraptor);
  const next = resolvePracticeTurn(battle, "Leaf Cutter");
  assert.ok(next.log.some(line => line.includes("Vinuki used Leaf Cutter")));
});

test("CPU chooses its strongest damaging move", () => {
  const battle = createPracticeBattle(vinuki, scoraptor);
  const next = resolvePracticeTurn(battle, "Surprise Attack");
  assert.ok(next.log.some(line => line.includes("Scoraptor used Bolt")));
});

test("resolves attacks in speed order and increments the turn", () => {
  const battle = createPracticeBattle(vinuki, scoraptor);
  const next = resolvePracticeTurn(battle, "Surprise Attack");
  const attackLines = next.log.filter(line => line.startsWith("Turn 1:"));
  assert.equal(attackLines.length, 2);
  assert.ok(attackLines[0].includes("Scoraptor used"));
  assert.equal(next.turn, 2);
});

test("stops when a combatant is knocked out", () => {
  const battle = createPracticeBattle(vinuki, scoraptor);
  battle.right.hp = 1;
  const next = resolvePracticeTurn(battle, "Leaf Cutter");
  assert.equal(next.finished, true);
  assert.equal(next.turn, 1);
  assert.ok(next.log.some(line => line.includes("wins the local battle")));
});
