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

import { readFileSync } from "node:fs";

test("all JSX components used by the main app are defined or imported", () => {
  for (const path of ["./main.jsx", "./OnlinePlay.jsx", "./ReplayViewer.jsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const lucideImport = source.match(/import\\s*\\{([^}]+)\\}\\s*from\\s*["']lucide-react["']/s);
    const lucideNames = new Set((lucideImport?.[1] ?? "").split(",").map(value => value.trim().split(/\\s+as\\s+/)[0]).filter(Boolean));
    const defaultImports = new Set([...source.matchAll(/import\\s+([A-Z][A-Za-z0-9]*)\\s+from\\s+["']/g)].map(match => match[1]));
    const localComponents = new Set([...source.matchAll(/function\\s+([A-Z][A-Za-z0-9]*)\\s*\\(/g)].map(match => match[1]));
    const jsxNames = new Set([...source.matchAll(/<([A-Z][A-Za-z0-9]*)\\b/g)].map(match => match[1]));
    // Icon is a component passed in as a prop to the reusable Stat component.
    const unresolved = [...jsxNames].filter(name => name !== "Icon" && !lucideNames.has(name) && !defaultImports.has(name) && !localComponents.has(name));
    assert.deepEqual(unresolved, [], `Unresolved JSX component(s) in ${path}: ${unresolved.join(", ")}`);
  }
});

import { createShowdownBattle, resolveShowdownTurn } from "./engine/showdownBattle.js";
import starterData from "./data/eleons.json" with { type: "json" };

test("Battle Lab can build and resolve a battle from the current canonical Eleon data", () => {
  const player = starterData.eleons.find(eleon => eleon.name === "Vinuki");
  const opponent = starterData.eleons.find(eleon => eleon.name === "Scoraptor");
  assert.ok(player?.baseStats && player.learnset?.length);
  assert.ok(opponent?.baseStats && opponent.learnset?.length);
  const battle = createShowdownBattle(
    [{ ...player, moves: player.learnset.filter(move => Number(move.power) > 0).slice(0, 4).map(move => move.name) }],
    [{ ...opponent, moves: opponent.learnset.filter(move => Number(move.power) > 0).slice(0, 4).map(move => move.name) }]
  );
  assert.equal(battle.left.team.length, 1);
  assert.equal(battle.right.team.length, 1);
  assert.ok(battle.left.team[0].moves.length > 0);
  const resolved = resolveShowdownTurn(battle, { type: "move", move: battle.left.team[0].moves[0].name });
  assert.ok(resolved.turn >= battle.turn);
  assert.ok(Array.isArray(resolved.log));
});
