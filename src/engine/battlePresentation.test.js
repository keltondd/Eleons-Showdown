import test from "node:test";
import assert from "node:assert/strict";
import { getBattleSpriteClass, getBattleAnimationDuration } from "./battlePresentation.js";

test("ordinary attack and status reactions never use the faint animation", () => {
  for (const animation of ["player-attack", "opponent-attack", "player-cast", "opponent-cast", "player-status", "opponent-status", "player-windup", "player-switch-in", "enemy-switch-in"]) {
    assert.notEqual(getBattleSpriteClass(animation, "player"), "battle-faint", animation + " player sprite");
    assert.notEqual(getBattleSpriteClass(animation, "opponent"), "battle-faint", animation + " opponent sprite");
  }
});

test("only the correct side receives the faint animation", () => {
  assert.equal(getBattleSpriteClass("player-faint", "player"), "battle-faint");
  assert.notEqual(getBattleSpriteClass("player-faint", "opponent"), "battle-faint");
  assert.equal(getBattleSpriteClass("enemy-faint", "opponent"), "battle-faint");
  assert.notEqual(getBattleSpriteClass("enemy-faint", "player"), "battle-faint");
  assert.equal(getBattleSpriteClass("both-faint", "player"), "battle-faint");
  assert.equal(getBattleSpriteClass("both-faint", "opponent"), "battle-faint");
});


test("status moves animate the opposing target, not the acting Eleon", () => {
  assert.equal(getBattleSpriteClass("player-status", "opponent"), "battle-status-hit");
  assert.notEqual(getBattleSpriteClass("player-status", "player"), "battle-status-hit");
  assert.equal(getBattleSpriteClass("opponent-status", "player"), "battle-status-hit");
  assert.notEqual(getBattleSpriteClass("opponent-status", "opponent"), "battle-status-hit");
});

test("online battle animation durations cover attacks, switches, casts, status, and fainting", () => {
  assert.equal(getBattleAnimationDuration("player-attack"), 420);
  assert.equal(getBattleAnimationDuration("opponent-attack"), 420);
  assert.equal(getBattleAnimationDuration("player-switch-out"), 280);
  assert.equal(getBattleAnimationDuration("enemy-switch-in"), 420);
  assert.equal(getBattleAnimationDuration("player-cast"), 420);
  assert.equal(getBattleAnimationDuration("opponent-status"), 600);
  assert.equal(getBattleAnimationDuration("both-faint"), 720);
});


test("move presentation snapshots preserve engine action order and repeated acting sides", async () => {
  const { getMoveActionSnapshots } = await import("./battlePresentation.js");
  const snapshots = [
    { kind: "switch", side: "left" },
    { kind: "move", side: "right", actorName: "Fast Eleon", moveName: "Quick Strike" },
    { kind: "move", side: "left", actorName: "Player Eleon", moveName: "Heavy Hit" },
    { kind: "move", side: "left", actorName: "Player Eleon", moveName: "Counter" },
    { kind: "move", side: "right", actorName: "Fast Eleon", moveName: null }
  ];
  assert.deepEqual(getMoveActionSnapshots(snapshots).map(item => [item.side, item.actorName, item.moveName]), [
    ["right", "Fast Eleon", "Quick Strike"],
    ["left", "Player Eleon", "Heavy Hit"],
    ["left", "Player Eleon", "Counter"]
  ]);
});
