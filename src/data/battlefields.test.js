import test from "node:test";
import assert from "node:assert/strict";
import { BATTLEFIELDS, getOnlineBattlefield, nextBattlefield } from "./battlefields.js";

test("the shared battlefield pool contains sixteen distinct arenas", () => {
  assert.equal(BATTLEFIELDS.length, 16);
  assert.equal(new Set(BATTLEFIELDS.map(arena => arena.id)).size, 16);
});

test("online players derive the same arena for the same match", () => {
  assert.deepEqual(getOnlineBattlefield("shared-match-id"), getOnlineBattlefield("shared-match-id"));
});

test("different match IDs can select different online arenas", () => {
  const selected = new Set(Array.from({ length: 64 }, (_, index) => getOnlineBattlefield("match-" + index).id));
  assert.ok(selected.size > 1);
});

test("Battle Lab can select a different arena without repeating the previous one", () => {
  const next = nextBattlefield("verdant", () => 0);
  assert.notEqual(next.id, "verdant");
  assert.equal(next.id, "volcanic");
});
