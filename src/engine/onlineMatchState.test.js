import test from "node:test";
import assert from "node:assert/strict";
import { getRankedQueueStateForMatchStatus } from "./onlineMatchState.js";

test("completed Ranked matches return the player to an idle queue state", () => {
  assert.equal(getRankedQueueStateForMatchStatus("completed"), "idle");
});

test("cancelled Ranked matches return the player to an idle queue state", () => {
  assert.equal(getRankedQueueStateForMatchStatus("cancelled"), "idle");
});

test("ready and active Ranked matches remain in the matched state", () => {
  assert.equal(getRankedQueueStateForMatchStatus("ready"), "matched");
  assert.equal(getRankedQueueStateForMatchStatus("active"), "matched");
});


test("online turn submission remains locked when the server response is recovered locally", async () => {
  const { getOnlineTurnSubmissionState } = await import("./onlineMatchState.js");
  const pending = getOnlineTurnSubmissionState({}, "player-1", 4, {
    turn: 4,
    action: { type: "move", move: "Cantrip" }
  });
  assert.equal(pending.submitted, true);
  assert.equal(pending.submittedCount, 1);
  assert.deepEqual(pending.action, { type: "move", move: "Cantrip" });
});

test("online turn submission prefers the server-confirmed action without double counting", async () => {
  const { getOnlineTurnSubmissionState } = await import("./onlineMatchState.js");
  const serverAction = { type: "switch", index: 2 };
  const pending = getOnlineTurnSubmissionState(
    { "player-1": serverAction, "player-2": { type: "move", move: "Cantrip" } },
    "player-1",
    4,
    { turn: 4, action: { type: "move", move: "Cantrip" } }
  );
  assert.equal(pending.submitted, true);
  assert.equal(pending.submittedCount, 2);
  assert.deepEqual(pending.action, serverAction);
});

test("online local submission state expires when the authoritative turn advances", async () => {
  const { getOnlineTurnSubmissionState } = await import("./onlineMatchState.js");
  const pending = getOnlineTurnSubmissionState(
    {},
    "player-1",
    5,
    { turn: 4, action: { type: "move", move: "Cantrip" } }
  );
  assert.equal(pending.submitted, false);
  assert.equal(pending.submittedCount, 0);
  assert.equal(pending.action, null);
});
