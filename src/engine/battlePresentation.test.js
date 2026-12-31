import test from "node:test";
import assert from "node:assert/strict";
import { getBattleSpriteClass } from "./battlePresentation.js";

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
\n\ntest("status moves animate the opposing target, not the acting Eleon", () => {\n  assert.equal(getBattleSpriteClass("player-status", "opponent"), "battle-status-hit");\n  assert.notEqual(getBattleSpriteClass("player-status", "player"), "battle-status-hit");\n  assert.equal(getBattleSpriteClass("opponent-status", "player"), "battle-status-hit");\n  assert.notEqual(getBattleSpriteClass("opponent-status", "opponent"), "battle-status-hit");\n});\n