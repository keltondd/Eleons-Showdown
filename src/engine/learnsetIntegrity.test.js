import test from "node:test";
import assert from "node:assert/strict";
import eleonData from "../data/eleons.json" with { type: "json" };
import moveData from "../data/moves.json" with { type: "json" };
import { createShowdownBattle } from "./showdownBattle.js";

const moveNames = new Set(moveData.map(move => move.name.toLowerCase()));
const bookMoves = ["Guard Up", "Head Bash", "Toughen Up", "Aggravate", "Hold Back", "Diamond Dust", "Stone Wall", "Lay Waste", "Tremor"];
const dwarvertKnown = ["Aid", "Assistance", "Bad Vibes", "Bellow", "Body Bash", "Boulder Crash", "Bulk", "Clear Mist", "Crystal Claw", "Crystallize", "Cuddle", "Determination", "Detonate", "Enchantment", "Endear", "Envenomate", "Glamour", "Gravelrocks", "Great Vibration", "Heavy Impact", "Hope", "Incantation", "Lethal Dosage", "Magic Mirror", "Mudball", "Pixie Dust", "Poison Shards", "Psychokinesis", "Ravage", "Revitalize", "Sandblast", "Shimmer Burst", "Shrapnel", "Shriek", "Spiral Drain", "Spray Sludge", "Stone Throw", "Strike Back", "Toxic Mist", "Vengeance"];
const dwarvertStarts = {
  "Dwarvert (Passion)": ["Aid", "Crystal Claw", "Bulk"],
  "Dwarvert (Anger)": ["Gravelrocks", "Body Bash", "Mudball", "Bulk"],
  "Dwarvert (Happiness)": ["Gravelrocks", "Body Bash", "Mudball", "Bulk", "Pixie Dust"],
  "Dwarvert (Disgust)": ["Gravelrocks", "Body Bash", "Mudball", "Bulk", "Bad Vibes"],
  "Dwarvert (Sadness)": ["Bad Vibes", "Crystal Claw", "Bulk"]
};
const sharedLevelMoves = dwarvertKnown.filter(name => !Object.values(dwarvertStarts).some(list => list.includes(name)));

test("every recorded learnset move exists in the global move catalog", () => {
  const missing = eleonData.eleons.flatMap(eleon => eleon.learnset
    .filter(move => !moveNames.has(move.name.toLowerCase()))
    .map(move => eleon.name + ": " + move.name));
  assert.deepEqual(missing, []);
});

test("every Eleon has a unique, de-duplicated learnset", () => {
  for (const eleon of eleonData.eleons) {
    const names = eleon.learnset.map(move => move.name.toLowerCase());
    assert.equal(new Set(names).size, names.length, eleon.name + " has duplicate learnset entries");
  }
});

test("all Dwarvert moods include their own starts, shared level-up moves, and all nine skill books", () => {
  for (const [name, starts] of Object.entries(dwarvertStarts)) {
    const eleon = eleonData.eleons.find(item => item.name === name);
    assert.ok(eleon, name + " exists");
    const byName = new Map(eleon.learnset.map(move => [move.name, move]));
    for (const move of starts) assert.ok(byName.has(move), name + " is missing starting move " + move);
    for (const move of sharedLevelMoves) assert.ok(byName.has(move), name + " is missing level-up move " + move);
    for (const move of bookMoves) assert.equal(byName.get(move)?.skillBook, true, name + " is missing skill-book move " + move);
    assert.equal(eleon.learnset.filter(move => move.skillBook).length, 9, name + " should have nine skill books");
  }
});

test("Accoldt's Freeze Beam is marked as a skill-book move", () => {
  const accoldt = eleonData.eleons.find(item => item.name === "Accoldt");
  assert.equal(accoldt.learnset.find(move => move.name === "Freeze Beam")?.skillBook, true);
});

test("Durgeode skill-book moves are not duplicated as level-up entries", () => {
  const bookSet = new Set(bookMoves.map(name => name.toLowerCase()));
  for (const eleon of eleonData.eleons.filter(item => item.name.startsWith("Durgeode ("))) {
    assert.equal(eleon.learnset.filter(move => move.skillBook).length, 9, eleon.name);
    assert.equal(eleon.learnset.filter(move => bookSet.has(move.name.toLowerCase()) && !move.skillBook).length, 0, eleon.name);
  }
});

test("selected moves load case-insensitively into battles", () => {
  const dwarvert = eleonData.eleons.find(item => item.name === "Dwarvert (Passion)");
  const vinuki = eleonData.eleons.find(item => item.name === "Vinuki");
  const battle = createShowdownBattle(
    [{ eleon: dwarvert, moves: ["ravage", "Shrapnel", "Body Bash", "Crystal Claw"] }],
    [vinuki]
  );
  assert.deepEqual(battle.left.team[0].moves.map(move => move.name), ["Ravage", "Shrapnel", "Body Bash", "Crystal Claw"]);
});

test("unmatched saved moves are surfaced in the battle log instead of silently disappearing", () => {
  const dwarvert = eleonData.eleons.find(item => item.name === "Dwarvert (Passion)");
  const vinuki = eleonData.eleons.find(item => item.name === "Vinuki");
  const battle = createShowdownBattle(
    [{ eleon: dwarvert, moves: ["Ravage", "Old Move Name"] }],
    [vinuki]
  );
  assert.ok(battle.log.some(line => line.includes("could not load saved move(s): Old Move Name")));
});
