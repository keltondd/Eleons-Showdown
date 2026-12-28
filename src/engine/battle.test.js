import test from "node:test";
import assert from "node:assert/strict";
import {
  hpPercent, damageAsPercent, hitsToKnockOut, calculateDamageRange,
  validateTeam, expectedScore, updateElo, matchmakingRange
} from "./battle.js";

test("HP and damage percentages are based on maximum HP", () => {
  assert.equal(hpPercent(75, 150), 50);
  assert.equal(hpPercent(200, 150), 100);
  assert.equal(damageAsPercent(30, 150), 20);
  assert.equal(hpPercent(10, 0), 0);
});

test("KO estimates handle invalid and zero damage safely", () => {
  assert.equal(hitsToKnockOut(101, 50), 3);
  assert.equal(hitsToKnockOut(100, 0), null);
  assert.equal(hitsToKnockOut(0, 20), 0);
});

test("damage ranges apply configured bounds and reject invalid values", () => {
  assert.deepEqual(calculateDamageRange({ baseDamage: 100, modifier: 1.5 }), { min: 127, max: 150 });
  assert.throws(() => calculateDamageRange({ baseDamage: -1 }), TypeError);
});

test("team validation enforces six unique Eleons and at most four moves", () => {
  const full = Array.from({ length: 6 }, (_, i) => ({ id: String(i), moves: ["a", "b", "c", "d"] }));
  assert.equal(validateTeam(full).valid, true);
  assert.equal(validateTeam(full.slice(0, 5)).valid, false);
  assert.equal(validateTeam([...full.slice(0, 5), { id: "0" }]).valid, false);
  assert.equal(validateTeam([...full.slice(0, 5), { id: "6", moves: [1, 2, 3, 4, 5] }]).valid, false);
});

test("Elo is zero-sum for equal ratings and rewards expected upsets", () => {
  assert.equal(expectedScore(1000, 1000), 0.5);
  assert.equal(updateElo(1000, 1000, 1, 32), 1016);
  assert.equal(updateElo(1000, 1000, 0, 32), 984);
  assert.ok(updateElo(1000, 1400, 1, 32) > 1020);
});

test("matchmaking range widens with wait and respects its cap", () => {
  assert.equal(matchmakingRange(0), 100);
  assert.equal(matchmakingRange(15), 150);
  assert.equal(matchmakingRange(1500), 600);
});
