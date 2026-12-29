import test from "node:test";
import assert from "node:assert/strict";
import starterData from "../data/eleons.json" with { type: "json" };
import { canonicalizeTeam } from "./canonicalTeam.js";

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
