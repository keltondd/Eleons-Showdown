import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, legalActions, resolveMatchTurn, TURN_SECONDS } from "./match.js";
import records from "../data/eleons.json" with { type: "json" };

const base = records.eleons;
const makeTeam = (lead = 0) => { const order=[base[lead], ...base.filter((_,i)=>i!==lead)].slice(0,3); return [...order, ...base.slice(3,6).map((eleon,i)=>({...eleon,id:`${eleon.id}-bench-${i}`,name:`${eleon.name} Bench ${i}`}))]; };

test("creates singles and doubles with six roster slots and a 60 second clock", () => {
  const match=createMatch({teams:[makeTeam(),makeTeam()],now:1000});
  assert.equal(match.activeCount,1);
  assert.equal(match.turnDeadline,1000+TURN_SECONDS*1000);
  assert.equal(createMatch({format:"doubles",teams:[makeTeam(),makeTeam()]}).activeCount,2);
});

test("offers learned damaging moves and legal bench switches", () => {
  const match=createMatch({teams:[makeTeam(),makeTeam()]});
  const actions=legalActions(match,0);
  assert.ok(actions.some(a=>a.type==="move" && a.moveName==="Devitalize"));
  assert.ok(actions.some(a=>a.type==="switch" && a.benchSlot===1));
  assert.ok(!actions.some(a=>a.moveName==="Cuddle"));
});

test("resolves attacks, advances turn, and respects speed order", () => {
  const teams=[makeTeam(1),makeTeam(2)];
  const match=createMatch({teams,now:1000});
  const next=resolveMatchTurn(match,[
    [{type:"move",actorSlot:0,moveName:"Body Bash"}],
    [{type:"move",actorSlot:0,moveName:"Mini Fireball"}]
  ],{now:2000});
  assert.equal(next.turn,2);
  assert.ok(next.sides[1].team[0].hp<next.sides[1].team[0].maxHp);
  assert.ok(next.sides[0].team[0].hp<next.sides[0].team[0].maxHp);
});

test("switches resolve before attacks and keep the outgoing Eleon on the bench", () => {
  const teams=[makeTeam(),makeTeam(2)];
  const match=createMatch({teams});
  const next=resolveMatchTurn(match,[
    [{type:"switch",actorSlot:0,benchSlot:1}],
    [{type:"move",actorSlot:0,moveName:"Mini Fireball"}]
  ]);
  assert.equal(next.sides[0].active[0],1);
  assert.equal(next.sides[0].team[0].hp,teams[0][0].baseStats.hp);
  assert.ok(next.sides[0].team[1].hp<teams[0][1].baseStats.hp);
});

test("rejects expired turns, invalid moves, and malformed teams", () => {
  assert.throws(()=>createMatch({teams:[[base[0]],[base[0]]]}),/six-Eleon/);
  const match=createMatch({teams:[makeTeam(),makeTeam()],now:0});
  assert.throws(()=>resolveMatchTurn(match,[[{type:"move",actorSlot:0,moveName:"fake"}],[{type:"move",actorSlot:0,moveName:"fake"}]],{now:1}),/supported damaging move/);
  assert.throws(()=>resolveMatchTurn(match,[[{type:"move",actorSlot:0,moveName:"Devitalize"}],[{type:"move",actorSlot:0,moveName:"Mini Fireball"}]],{now:61001}),/deadline/);
});

test("a knocked-out active Eleon can be replaced with a forced switch", () => {
  const teams=[makeTeam(),makeTeam(2)];
  const match=createMatch({teams});
  const fainted=structuredClone(match);
  fainted.sides[0].team[0].hp=0;
  const choices=legalActions(fainted,0);
  assert.ok(choices.length>0);
  assert.ok(choices.every(choice=>choice.type==="switch"));
  const next=resolveMatchTurn(fainted,[
    [{type:"switch",actorSlot:0,benchSlot:1}],
    [{type:"move",actorSlot:0,moveName:"Mini Fireball"}]
  ]);
  assert.equal(next.sides[0].active[0],1);
});
