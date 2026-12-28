import test from "node:test";
import assert from "node:assert/strict";
import { calculateEleonDamage, calculateEleonDamageRange, resolveSimpleTurn } from "./eleonDamage.js";
import { typeEffectiveness } from "../data/typeChart.js";
import records from "../data/eleons.json" with { type: "json" };

test("type effectiveness multiplies dual type matchups", () => {
  assert.equal(typeEffectiveness("Fire", ["Flora", "Bug"]), 2);
  assert.equal(typeEffectiveness("Soul", ["Basic"]), 0);
  assert.equal(typeEffectiveness("Basic", ["Flora"]), 1);
});

test("damage uses STAB and matchup and can be reported as percent", () => {
  const neutral = calculateEleonDamage({ level:50,power:50,attack:80,defense:70,moveType:"Basic",roll:1 });
  const stab = calculateEleonDamage({ level:50,power:50,attack:80,defense:70,moveType:"Flora",attackerTypes:["Flora"],roll:1 });
  assert.ok(stab.damage > neutral.damage);
  assert.equal(stab.percent, stab.damage);
});

test("damage range is bounded by the configured random roll", () => {
  const range=calculateEleonDamageRange({level:50,power:60,attack:90,defense:80,moveType:"Water"});
  assert.ok(range.min <= range.max);
  assert.ok(range.min > 0);
});

test("starter source records can resolve their level-up damage moves", () => {
  const vinuki=records.eleons.find(e=>e.id==="vinuki");
  const move=vinuki.learnset.find(m=>m.name==="Devitalize");
  const result=resolveSimpleTurn({attacker:vinuki,defender:records.eleons.find(e=>e.id==="scoraptor"),move,level:50,roll:1});
  assert.equal(result.ok,true);
  assert.ok(result.damage>0);
});

test("unsupported status moves fail safely instead of dealing fake damage", () => {
  const vinuki=records.eleons[0];
  const result=resolveSimpleTurn({attacker:vinuki,defender:records.eleons[1],move:vinuki.learnset.find(m=>m.name==="Cuddle")});
  assert.equal(result.ok,false);
});
