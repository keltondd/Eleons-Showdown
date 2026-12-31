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
