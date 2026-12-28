import test from "node:test";
import assert from "node:assert/strict";
import moves from "../data/moves.json" with { type: "json" };

test("community skill snapshot has unique names and source attribution", () => {
  assert.equal(moves.length, 76);
  assert.equal(new Set(moves.map(move => move.name)).size, moves.length);
  for (const move of moves) {
    assert.ok(move.name && move.type && move.category);
    assert.equal(move.dataStatus, "community-recorded");
    assert.match(move.source, /^https:\/\/eleonadventure\.com\/skills$/);
    assert.ok(["physical", "special", "status"].includes(move.category));
    if (move.category === "status") assert.equal(move.power, null);
    else assert.ok(Number.isFinite(move.power) && move.power > 0);
  }
});

test("recorded skill accuracy and uses remain nullable when the source has no value", () => {
  const abyssal = moves.find(move => move.name === "Abyssal Edge");
  const aid = moves.find(move => move.name === "Aid");
  assert.equal(abyssal.accuracy, null);
  assert.equal(aid.uses, null);
});
