import test from "node:test";
import assert from "node:assert/strict";
import index from "../data/eleonIndex.json" with { type: "json" };

test("the in-game Eleon index contains 131 unique numbered entries", () => {
  assert.equal(index.eleons.length, 131);
  assert.equal(new Set(index.eleons.map(e => e.id)).size, 131);
  assert.equal(new Set(index.eleons.map(e => e.number)).size, 131);
});

test("indexed Eleons use recorded sprites, sources and community base stats", () => {
  let withStats = 0;
  for (const eleon of index.eleons) {
    assert.match(eleon.sprite, /^https:\/\/eleon\.wiki\/images\/db\/thumbs\/eleons\/[a-z0-9-]+\.webp$/);
    assert.ok(eleon.source.startsWith("https://eleon.wiki/"));
    if (eleon.baseStats) {
      withStats += 1;
      assert.equal(Object.keys(eleon.baseStats).length, 6);
      assert.equal(Object.values(eleon.baseStats).reduce((sum, value) => sum + value, 0), eleon.baseStatTotal);
    }
  }
  assert.equal(withStats, 131);
});

test("known starters remain in the index", () => {
  for (const name of ["Vinuki", "Cascub", "Scoraptor", "Morfur", "Swordvereign"]) {
    assert.ok(index.eleons.some(e => e.name === name));
  }
});
