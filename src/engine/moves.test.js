import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const moves = JSON.parse(readFileSync(new URL("../data/moves.json", import.meta.url), "utf8"));

test("community skill snapshot has unique names and source attribution", () => {
  assert.ok(moves.length >= 150);
  assert.equal(new Set(moves.map(move => move.name)).size, moves.length);
  for (const move of moves) {
    assert.ok(move.name && move.type && move.category);
    assert.ok(["community-recorded", "community-recorded-skill-book", "community-recorded-egg-move"].includes(move.dataStatus), `${move.name} has an unsupported source status`);
    assert.match(move.source, /^https:\/\/(?:eleonstrat\.com\/(?:moves|eleons\/[a-z-]+)|eleondb\.com\/moves|eleonadventure\.com\/(?:skills|skill-books)|eleonsatlas\.com\/moves|eleon\.wiki\/database\/eleons|bloxinformer\.com\/wikis\/eleons\/skills)/);
    assert.ok(["physical", "special", "status"].includes(move.category));
    if (move.category === "status") assert.equal(move.power, null);
    else assert.ok(Number.isFinite(move.power) && move.power > 0);
  }
});

test("recorded accuracy and uses remain nullable when the source has no value", () => {
  const abyssal = moves.find(move => move.name === "Abyssal Edge");
  const aid = moves.find(move => move.name === "Aid");
  assert.equal(abyssal.accuracy, null);
  assert.equal(aid.uses, null);
});
