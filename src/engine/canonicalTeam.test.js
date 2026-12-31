import test from "node:test";
import assert from "node:assert/strict";
import starterData from "../data/eleons.json" with { type: "json" };
import passiveData from "../data/passives.json" with { type: "json" };
import { canonicalizeTeam } from "./canonicalTeam.js";
import { createShowdownBattle } from "./showdownBattle.js";

const vinuki = starterData.eleons.find(eleon => eleon.id === "vinuki");

test("canonical team data ignores client-supplied stat, type, sprite, and learnset edits", () => {
  const forged = {
    eleon: { ...vinuki, baseStats: { hp: 999999, attack: 999999 }, types: ["Dark"], sprite: "https://invalid.example/fake.png", learnset: [] },
    moves: [vinuki.learnset[0].name],
    nature: "Hardy"
  };
  const [member] = canonicalizeTeam([forged]);
  assert.deepEqual(member.eleon.baseStats, vinuki.baseStats);
  assert.deepEqual(member.eleon.types, vinuki.types);
  assert.equal(member.eleon.sprite, vinuki.sprite);
  assert.equal(member.eleon.learnset.length, vinuki.learnset.length);
  assert.equal(member.nature, "Steady");
});

test("canonical teams reject moves outside the Eleon's recorded learnset", () => {
  assert.throws(() => canonicalizeTeam([{ eleon: vinuki, moves: ["Made Up Move"] }]), /outside its recorded learnset/);
});

test("canonical teams reject unrecorded abilities and held items", () => {
  assert.throws(() => canonicalizeTeam([{ eleon: { ...vinuki, passive: "Fake Passive" }, moves: [] }]), /not a recorded ability/);
  assert.throws(() => canonicalizeTeam([{ eleon: { ...vinuki, heldItem: "Fake Item" }, moves: [] }]), /not a recorded held item/);
});

test("canonical teams reject unknown Eleon IDs and duplicate moves", () => {
  assert.throws(() => canonicalizeTeam([{ eleon: { id: "fake-eleon" }, moves: [] }]), /Unknown or incomplete Eleon/);
  const move = vinuki.learnset[0].name;
  assert.throws(() => canonicalizeTeam([{ eleon: vinuki, moves: [move, move] }]), /duplicate moveset/);
});

test("canonical teams create a server-ready PvP battle with trusted stats and moves", () => {
  const cascub = starterData.eleons.find(eleon => eleon.id === "cascub");
  const [left] = canonicalizeTeam([{ eleon: vinuki, moves: [vinuki.learnset[0].name] }]);
  const [right] = canonicalizeTeam([{ eleon: cascub, moves: [cascub.learnset[0].name] }]);
  const battle = createShowdownBattle([left], [right], { isPvP: true });
  assert.equal(battle.isPvP, true);
  assert.equal(battle.left.team[0].maxHp, Math.floor((2 * vinuki.baseStats.hp + 31) / 2) + 60);
  assert.equal(battle.right.team[0].maxHp, Math.floor((2 * cascub.baseStats.hp + 31) / 2) + 60);
  assert.equal(battle.left.team[0].moves[0].name, vinuki.learnset[0].name);
});


test("canonical teams reject passives that are not native to the selected Eleon", () => {
  const alternate = passiveData.passives.find(passive => passive.name !== vinuki.passive && passive.name !== vinuki.hiddenPassive);
  assert.ok(alternate, "test requires a passive not native to Vinuki");
  assert.throws(
    () => canonicalizeTeam([{ eleon: vinuki, ability: alternate.name, moves: [] }]),
    new RegExp(alternate.name + " is not a recorded ability for " + vinuki.name)
  );
});

test("canonical teams allow either native or hidden passive for the selected Eleon", () => {
  const [native] = canonicalizeTeam([{ eleon: vinuki, ability: vinuki.passive, moves: [] }]);
  assert.equal(native.eleon.passive, vinuki.passive);
  if (vinuki.hiddenPassive) {
    const [hidden] = canonicalizeTeam([{ eleon: vinuki, ability: vinuki.hiddenPassive, moves: [] }]);
    assert.equal(hidden.eleon.passive, vinuki.hiddenPassive);
  }
});

test("canonical teams continue accepting each species' native hidden passive", () => {
  const speciesWithHiddenPassive = starterData.eleons.find(eleon => eleon.hiddenPassive);
  assert.ok(speciesWithHiddenPassive);
  const [member] = canonicalizeTeam([{ eleon: speciesWithHiddenPassive, ability: speciesWithHiddenPassive.hiddenPassive, moves: [] }]);
  assert.equal(member.eleon.passive, speciesWithHiddenPassive.hiddenPassive);
});
