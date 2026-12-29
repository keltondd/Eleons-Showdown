import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSavedTeams, normalizeTeamSlots } from "./teamStorage.js";

test("normalizes missing, malformed, and duplicate slots into six stable slots", () => {
  const slots = normalizeTeamSlots([
    { slot: 1, eleon: { id: "vinuki" }, moves: ["Leaf Cut", 4, ""] },
    { slot: 1, eleon: { id: "duplicate" } },
    null,
    { slot: 8, eleon: { id: "out-of-range" } }
  ]);
  assert.equal(slots.length, 6);
  assert.equal(slots[0].eleon.id, "vinuki");
  assert.deepEqual(slots[0].moves, ["Leaf Cut"]);
  assert.equal(slots[1].eleon, null);
});

test("recovers invalid saved-team payloads and preserves valid teams", () => {
  const recovered = normalizeSavedTeams([{ id: "bad", slots: {} }], [{ slot: 1, eleon: { id: "vinuki" } }], "Legacy");
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].slots.length, 6);
  assert.equal(recovered[0].slots[0].eleon.id, "vinuki");
  const valid = normalizeSavedTeams([{ id: "alpha", name: "Alpha", slots: [] }], [], "Legacy");
  assert.equal(valid[0].id, "alpha");
  assert.equal(valid[0].name, "Alpha");
});
