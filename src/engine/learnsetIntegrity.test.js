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
    [{ eleon: dwarvert, moves: ["ravage", "Shrapnel", "Aid", "Crystal Claw"] }],
    [vinuki]
  );
  assert.deepEqual(battle.left.team[0].moves.map(move => move.name), ["Ravage", "Shrapnel", "Aid", "Crystal Claw"]);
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

test("Floruxie's full EleonStrat learnset includes all starting, level-up, and skill-book moves", () => {
  const floruxie = eleonData.eleons.find(item => item.name === "Floruxie");
  assert.ok(floruxie);
  const byName = new Map(floruxie.learnset.map(move => [move.name, move]));
  const starting = ["Floral Hex", "Premeditate", "Devitalize", "Cuddle", "Brain Wave", "Drain Seed", "Spring Wind", "Flora Blast", "Incantation", "Forcefield", "Bloom Bomb", "Mystic Shield", "Life Steal", "Parasite Fangs", "Enchantment", "Swipe", "Surprise Attack"];
  const levelUp = {"Leaf Cutter":11,"Static Shock":25,"Cultivate":27,"Psychokinesis":31,"Nature Pulse":34,"Counter Punch":35,"Reclaim":36,"Temporal Warp":38,"Revitalize":39,"Psionic Surge":40};
  const books = ["Guard Up","Corner Break","Aggravate","Hold Back","Vine Bind","Cultivate","Ooze Deluge","Psycho Reversal","Spirit Burst","Freeze Beam","Raise Spirits","Aid","Drowsy Spell"];
  for (const name of starting) assert.ok(byName.has(name), "Floruxie missing starting move " + name);
  for (const [name, level] of Object.entries(levelUp)) assert.equal(byName.get(name)?.level, level, "Floruxie level for " + name);
  for (const name of books) assert.equal(byName.get(name)?.skillBook, true, "Floruxie missing skill-book move " + name);
  assert.equal(floruxie.learnset.filter(move => move.skillBook).length, books.length);
});

test("all 16 Morfur evolutions inherit every Morfur level-up, machine, and egg move", () => {
  const evolutionNames = ["Morthorn","Morfloat","Morblitz","Morspark","Morswirl","Morquartz","Morslice","Morsilk","Morfloof","Morbrave","Morgician","Morsplit","Morcrylic","Morfiesta","Mormyth","Morsanct"];
  const expectedLevels = {"Body Bash":null,"Endear":null,"Mudball":4,"Surprise Attack":7,"Chomp":10,"Cantrip":13,"Fairy Ring":16,"Stomp":19,"Assistance":22,"Roundhouse Kick":25,"Crystal Claw":28,"Spirit Burst":31,"Incantation":34,"Guard Up":37,"Reckless Charge":40};
  const machine = ["Head Bash","Hold Back","Slash","Corner Break","Wave Breaker","Dusty Surge","Burning Claw","Disarm","Shock Stream","Psycho Reversal","Freeze Beam","Firebreathing","Lightning Strike","Tremor"];
  const egg = ["Doze Off","Dispose","Goading","Burning Claw","Leaf Cutter","Water Ball","Bolt","Pixie Dust","Spring Wind","Nibble","Toxic Swipe","Speed Jab","Snow Throw","Brain Wave","Drone","Tail Lash"];
  for (const name of evolutionNames) {
    const evo = eleonData.eleons.find(item => item.name === name);
    assert.ok(evo, name + " exists");
    const byName = new Map(evo.learnset.map(move => [move.name.toLowerCase(), move]));
    for (const [move, level] of Object.entries(expectedLevels)) assert.equal(byName.get(move.toLowerCase())?.level, level, name + " missing/inaccurate inherited level-up " + move);
    for (const move of machine) assert.equal(byName.get(move.toLowerCase())?.skillBook, true, name + " missing inherited machine move " + move);
    for (const move of egg) assert.equal(byName.get(move.toLowerCase())?.eggMove, true, name + " missing inherited egg move " + move);
    assert.equal(byName.get("tremor")?.inheritedFrom, "Morfur", name + " should inherit Tremor from Morfur");
  }
});


test("EleonStrat and linked move data egg moves are available and explicitly tagged", () => {
  const expected = {
    Vinuki: ["Head Rush","Ward","Temporal Warp","Shimmer Burst","Wild Rush","Allure","Final Hope","Energy Flow","Assistance","Doze Off","Mind Meld"],
    Cascub: ["Deluge","Deluge Heal","Echo Strike","Bulk","Quick Draw","Radio Wave"],
    Squipup: ["Blight","Bulk","Burning Slash"],
    Strigump: ["Enchantment","Determination","Shadow Surge"],
    Morfur: ["Bolt","Brain Wave","Burning Claw","Dispose","Doze Off","Drone","Goading","Leaf Cutter","Nibble","Pixie Dust","Snow Throw","Speed Jab","Spring Wind","Tail Lash","Toxic Swipe","Water Ball"]
  };
  for (const [speciesName, moves] of Object.entries(expected)) {
    const eleon = eleonData.eleons.find(item => item.name === speciesName);
    assert.ok(eleon, speciesName + " exists");
    for (const name of moves) assert.equal(eleon.learnset.find(move => move.name === name)?.eggMove, true, speciesName + " missing egg move " + name);
  }
  for (const eleon of eleonData.eleons) {
    for (const move of eleon.learnset.filter(item => item.eggMove)) {
      assert.ok(moveNames.has(move.name.toLowerCase()) || move.name === "Head Rush", eleon.name + " egg move missing global move " + move.name);
    }
  }
});


test("additional EleonDB egg learner records are tagged as egg moves", () => {
  const expected = {
    "Kindernal": ["Cyclone","Detonate","Fireball","Ignite"],
    "Moldarv": ["Deluge Heal","Flutter Wings","Life Steal","Pick","Piercing Slash","Toxic Mist"],
    "Zapfee": ["Blow Away","Envenomate","Hard Shell","Pollen Blast","Purge","Swarm","Thermal Shield","Vita Pollen"],
    "Squirumpit": ["Determination","Gravelrocks","Strike Back","Warm Aura"],
    "Marollimo": ["Counter Punch","Dive Punch","Forge Fist","Lightning Kick","Lightning Punch","Mini Fireball","Poison Punch","Reckless Charge","Soul Punch"],
    "Cutiquill": ["Crystallize","Nature Pulse","Seed Burst","Thunder Rush"],
    "Lurmaw": ["Beast Chomp","Burning Maw","Chomp","Drain Seed","Explosive Fury","Jumpscare","Mini Fireball","Power Pulse","Resonant Wave","Scuttle"]
  };
  for (const [speciesName, moves] of Object.entries(expected)) {
    const eleon = eleonData.eleons.find(item => item.name === speciesName);
    assert.ok(eleon, speciesName + " exists");
    for (const name of moves) assert.equal(eleon.learnset.find(move => move.name === name)?.eggMove, true, speciesName + " missing egg move " + name);
  }
});


test("final verified egg rows include all additional source-only pairs", () => {
  const expected = {
    Decompear: ["Cultivate","Leaf Cutter","Lethal Dosage","Toxic Swipe"],
    Marollimo: ["Freeze Punch","Lightning Kick","Lightning Punch","Soul Punch"],
    Pyrurnace: ["Bulk","Detonate","Fireball","Hurl","Pixie Prance","Prismatic Beam"],
    Finghoul: ["Aggravate","Daze Punch","Disarm","Drowsy Spell","Meditation","Raise Spirits","Stone Wall","Toxic Swipe","Unease","Vanishing Strike"]
  };
  for (const [speciesName, moves] of Object.entries(expected)) {
    const eleon = eleonData.eleons.find(item => item.name === speciesName);
    for (const name of moves) assert.equal(eleon.learnset.find(move => move.name === name)?.eggMove, true, speciesName + " missing egg move " + name);
  }
});


test("late-index egg move rows are tagged and level-up Mend is not mislabeled", () => {
  const get = (species, move) => eleonData.eleons.find(e => e.name === species)?.learnset.find(m => m.name === move);
  for (const species of ["Finghoul","Dullahand"]) assert.equal(get(species,"Static Shock")?.eggMove,true,species+" Static Shock");
  assert.equal(get("Marollimo","Stomp")?.eggMove,true);
  for (const species of ["Moldarv","Slimpture","Dandeboon","Wuchimian"]) assert.equal(get(species,"Stridulation")?.eggMove,true,species+" Stridulation");
  assert.notEqual(get("Morfloat","Mend")?.eggMove,true);
});


test("non-egg level-up records are not mislabeled as egg moves", () => {
  const get = (species, move) => eleonData.eleons.find(e => e.name === species)?.learnset.find(m => m.name === move);
  assert.notEqual(get("Pestipith","Allure")?.eggMove,true);
  assert.notEqual(get("Squachess","Goading")?.eggMove,true);
  assert.notEqual(get("Morfloat","Mend")?.eggMove,true);
});
