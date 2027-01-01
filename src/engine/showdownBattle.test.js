import test from "node:test";
import assert from "node:assert/strict";
import { createShowdownBattle, resolveShowdownTurn, resolveShowdownPvPTurn, getActiveMember, getKnockedOutActiveSides } from "./showdownBattle.js";
import starterData from "../data/eleons.json" with { type: "json" };
import moveCatalog from "../data/moves.json" with { type: "json" };
import passiveData from "../data/passives.json" with { type: "json" };
import eleonIndex from "../data/eleonIndex.json" with { type: "json" };
import { parseShowdownTeamText } from "./teamFormat.js";

// Mechanics tests use a broad synthetic learnset so each move effect can be
// tested in isolation. The production engine still enforces each Eleon's
// actual recorded learnset; the legality test below uses the untouched data.
const [rawVinuki, rawCascub, rawScoraptor] = starterData.eleons;
const mechanicsLearnset = moveCatalog.map(move => ({ ...move }));
const vinuki = { ...rawVinuki, learnset: mechanicsLearnset };
const cascub = { ...rawCascub, learnset: mechanicsLearnset };
const scoraptor = { ...rawScoraptor, learnset: mechanicsLearnset };

test("team text imports preserve Training Points for all six stats", () => {
  const [set] = parseShowdownTeamText("Vinuki\nTraining Points: 3 hp / 8 attack / 4 defense / 12 magicAttack / 5 magicDefense / 7 speed");
  assert.deepEqual(set.trainingPoints, { hp: 3, attack: 8, defense: 4, magicAttack: 12, magicDefense: 5, speed: 7 });
});

test("training points add one point to each allocated Level 50 stat", () => {
  const baseline = createShowdownBattle([{ eleon: vinuki, moves: [] }], [cascub]);
  const trainedEleon = {
    ...vinuki,
    trainingPoints: { hp: 3, attack: 7, defense: 2, magicAttack: 11, magicDefense: 4, speed: 5 }
  };
  const trained = createShowdownBattle([{ eleon: trainedEleon, moves: [] }], [cascub]);
  for (const key of ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"]) {
    assert.equal(trained.left.team[0].stats[key], baseline.left.team[0].stats[key] + trainedEleon.trainingPoints[key], key);
  }
  assert.equal(trained.left.team[0].maxHp, baseline.left.team[0].maxHp + 3);
});

test("both PvP sides retain their Training Point-adjusted stats through turn resolution", () => {
  const leftPoints = { hp: 2, attack: 9, defense: 3, magicAttack: 0, magicDefense: 0, speed: 0 };
  const rightPoints = { hp: 0, attack: 0, defense: 0, magicAttack: 8, magicDefense: 10, speed: 4 };
  const battle = createShowdownBattle(
    [{ eleon: { ...vinuki, trainingPoints: leftPoints }, moves: ["Toughen Up"] }],
    [{ eleon: { ...cascub, trainingPoints: rightPoints }, moves: ["Toughen Up"] }],
    { isPvP: true }
  );
  const next = resolveShowdownPvPTurn(
    battle,
    { type: "move", move: "Toughen Up" },
    { type: "move", move: "Toughen Up" },
    50, 1, () => 0.5
  );
  assert.equal(next.turn, battle.turn + 1);
  assert.equal(next.isPvP, true);
  assert.deepEqual(next.left.team[0].trainingPoints, leftPoints);
  assert.deepEqual(next.right.team[0].trainingPoints, rightPoints);
  for (const key of Object.keys(leftPoints)) {
    assert.equal(next.left.team[0].stats[key], battle.left.team[0].stats[key], "left " + key);
    assert.equal(next.right.team[0].stats[key], battle.right.team[0].stats[key], "right " + key);
  }
});

test("battle training point normalization enforces 28 per stat and 60 total", () => {
  const trained = createShowdownBattle([{
    eleon: { ...vinuki, trainingPoints: { hp: 28, attack: 28, defense: 28, magicAttack: 28, magicDefense: 28, speed: 28 } },
    moves: []
  }], [cascub]);
  const values = Object.values(trained.left.team[0].trainingPoints);
  assert.ok(values.every(value => value >= 0 && value <= 28));
  assert.equal(values.reduce((sum, value) => sum + value, 0), 60);
});





test("faint detection catches a player's knockout even when the active index stays unchanged for forced switching", () => {
  const before = {
    left: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] },
    right: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] }
  };
  const after = {
    left: { activeIndex: 0, team: [{ hp: 0 }, { hp: 100 }] , needsSwitch: true },
    right: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] }
  };
  assert.deepEqual(getKnockedOutActiveSides(before, after), ["left"]);
});

test("faint detection catches an opponent knockout even when the engine auto-selects its replacement", () => {
  const before = {
    left: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] },
    right: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] }
  };
  const after = {
    left: { activeIndex: 0, team: [{ hp: 100 }, { hp: 100 }] },
    right: { activeIndex: 1, team: [{ hp: 0 }, { hp: 100 }] }
  };
  assert.deepEqual(getKnockedOutActiveSides(before, after), ["right"]);
});

test("move records are canonical across every Eleon learnset", () => {
  const canonical = new Map(moveCatalog.map(move => [move.name.toLowerCase(), move]));
  for (const eleon of starterData.eleons) {
    for (const learned of eleon.learnset) {
      const move = canonical.get(learned.name.toLowerCase());
      assert.ok(move, eleon.name + " has an unknown move " + learned.name);
      for (const key of ["type", "category", "power", "accuracy", "uses", "effect"]) {
        assert.equal(learned[key] ?? null, move[key] ?? null, eleon.name + " / " + learned.name + " has mismatched " + key);
      }
    }
  }
});

test("Steam Blast is Water-type and has its 30% burn effect", () => {
  const steamBlast = moveCatalog.find(move => move.name === "Steam Blast");
  assert.deepEqual(
    [steamBlast.type, steamBlast.category, steamBlast.power, steamBlast.accuracy, steamBlast.uses],
    ["Water", "special", 80, 100, 10]
  );
  assert.match(steamBlast.effect, /30% chance.*Burn/i);
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const durable = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Steam Blast"] }], [{ eleon: durable, moves: [] }]);
  const burned = resolveShowdownTurn(battle, { type: "move", move: "Steam Blast" }, 50, 1, () => 0.29);
  assert.equal(burned.right.team[0].status, "Burn", burned.log.join(" | "));
  const unburned = resolveShowdownTurn(battle, { type: "move", move: "Steam Blast" }, 50, 1, () => 0.31);
  assert.equal(unburned.right.team[0].status, null, unburned.log.join(" | "));
});



test("every move has a populated effect description", () => {
  const missing = moveCatalog.filter(move => !String(move.effect ?? "").trim()).map(move => move.name);
  assert.deepEqual(missing, []);
});

test("Toughen Up lowers Speed and raises Attack and Defense", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Toughen Up"] }], [{ eleon: cascub, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Toughen Up" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].stages.speed, -1);
  assert.equal(next.left.team[0].stages.attack, 1);
  assert.equal(next.left.team[0].stages.defense, 1);
});

test("Parasite Fangs heals half of the damage actually dealt, including with damage-boosting passives", () => {
  const attacker = { ...vinuki, passive: "Raw Power", baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const defender = { ...cascub, passive: "", hiddenPassive: "", baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Parasite Fangs"] }], [{ eleon: defender, moves: [] }]);
  const user = battle.left.team[0];
  user.hp = Math.floor(user.maxHp / 2);
  battle.right.team[0].shieldTurns = 1;
  const beforeTargetHp = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Parasite Fangs" }, 50, 1, () => 0.5);
  const dealt = beforeTargetHp - next.right.team[0].hp;
  const drainLog = next.log.find(line => line.includes(" drained ") && line.includes(" HP!"));
  const restored = Number(drainLog?.match(/drained (\d+) HP/)?.[1] ?? 0);
  assert.ok(dealt > 0, next.log.join(" | "));
  assert.equal(restored, Math.floor(dealt / 2), next.log.join(" | "));
});

test("Parasite Fangs does not stack its 50% drain with Life Drainer", () => {
  const attacker = { ...vinuki, passive: "Life Drainer", baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const defender = { ...cascub, passive: "", hiddenPassive: "", baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Parasite Fangs"] }], [{ eleon: defender, moves: [] }]);
  const user = battle.left.team[0];
  user.hp = Math.floor(user.maxHp / 2);
  battle.right.team[0].shieldTurns = 1;
  const beforeTargetHp = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Parasite Fangs" }, 50, 1, () => 0.5);
  const dealt = beforeTargetHp - next.right.team[0].hp;
  const drainLog = next.log.find(line => line.includes(" drained ") && line.includes(" HP!"));
  const restored = Number(drainLog?.match(/drained (\\d+) HP/)?.[1] ?? 0);
  assert.ok(dealt > 0, next.log.join(" | "));
  assert.equal(restored, Math.floor(dealt / 2), next.log.join(" | "));
  assert.ok(!next.log.some(line => line.includes("Life Drainer restored")), next.log.join(" | "));
});

test("Frostlash doubles its damage only when the target was hurt earlier that turn", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Frostlash"] }], [{ eleon: cascub, moves: [] }]);
  const normal = resolveShowdownTurn(battle, { type: "move", move: "Frostlash" }, 50, 0.99, () => 0.99);
  const primedBattle = structuredClone(battle);
  primedBattle.right.team[0].lastDamagedTurn = primedBattle.turn;
  const boosted = resolveShowdownTurn(primedBattle, { type: "move", move: "Frostlash" }, 50, 0.99, () => 0.99);
  const normalDamage = battle.right.team[0].hp - normal.right.team[0].hp;
  const boostedDamage = battle.right.team[0].hp - boosted.right.team[0].hp;
  assert.ok(normalDamage > 0);
  assert.equal(boostedDamage, normalDamage * 2);
});

test("Injection can apply Envenomate at its recorded 10% chance", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Injection"] }], [{ eleon: cascub, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Injection" }, 50, 1, () => 0.05);
  assert.equal(next.right.team[0].status, "Envenomate");
});



test("Envenomate and Static Shock apply their guaranteed status effects", () => {
  const venomBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Envenomate"] }], [{ eleon: cascub, moves: [] }]);
  const venomResult = resolveShowdownTurn(venomBattle, { type: "move", move: "Envenomate" }, 50, 1, () => 0.5);
  assert.equal(venomResult.right.team[0].status, "Envenomate");
  const unaffectedTarget = { ...cascub, passive: "", hiddenPassive: "" };
  const shockBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Static Shock"] }], [{ eleon: unaffectedTarget, moves: [] }]);
  const shockResult = resolveShowdownTurn(shockBattle, { type: "move", move: "Static Shock" }, 50, 1, () => 0.5);
  assert.ok(shockResult.log.some(line => line.includes("was afflicted with Stun")), shockResult.log.join(" | "));
});

test("Hope heals the active ally at the end of the following turn", () => {
  const unaffectedTarget = { ...cascub, passive: "", hiddenPassive: "" };
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Hope", "Bulk"] }, { eleon: scoraptor, moves: ["Cantrip"] }],
    [{ eleon: unaffectedTarget, moves: ["Bulk"] }]
  );
  battle.left.team[1].hp = Math.floor(battle.left.team[1].maxHp / 2);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Hope" }, 50, 1, () => 0.5);
  assert.ok(first.left.hopePending?.amount > 0);
  assert.equal(first.left.team[1].hp, Math.floor(battle.left.team[1].maxHp / 2));
  first.left.activeIndex = 1;
  const second = resolveShowdownTurn(first, { type: "move", move: "Cantrip" }, 50, 1, () => 0.5);
  assert.ok(second.left.team[1].hp > Math.floor(battle.left.team[1].maxHp / 2), second.log.join(" | "));
  assert.equal(second.left.hopePending, undefined);
});

test("Purge resets negative stat stages without removing positive stages", () => {
  const unaffectedTarget = { ...cascub, passive: "", hiddenPassive: "" };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Purge"] }], [{ eleon: unaffectedTarget, moves: ["Bulk"] }]);
  battle.left.team[0].stages = { attack: -2, defense: 1, magicAttack: -1, magicDefense: 0, speed: -3, accuracy: 0 };
  const next = resolveShowdownTurn(battle, { type: "move", move: "Purge" }, 50, 1, () => 0.5);
  assert.deepEqual(next.left.team[0].stages, { attack: 0, defense: 1, magicAttack: 0, magicDefense: 0, speed: 0, accuracy: 0 }, next.log.join(" | "));
});



test("Assistance boosts the next skill used by a living bench ally", () => {
  const weakOpponent = { ...cascub, passive: "", hiddenPassive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Assistance"] }, { eleon: scoraptor, moves: ["Cantrip"] }],
    [{ eleon: weakOpponent, moves: [] }]
  );
  const assisted = resolveShowdownTurn(battle, { type: "move", move: "Assistance" }, 50, 1, () => 0.5);
  assert.equal(assisted.left.team[1].assistanceBoost, 1.5);
  assisted.left.activeIndex = 1;
  const used = resolveShowdownTurn(assisted, { type: "move", move: "Cantrip" }, 50, 1, () => 0.99);
  assert.ok(used.log.some(line => line.includes("assisted skill dealt 50% more damage")));
  assert.equal(used.left.team[1].assistanceBoost, 1);
});

test("Drain Seed affects non-Flora targets but not Flora targets", () => {
  const normal = createShowdownBattle([{ eleon: vinuki, moves: ["Drain Seed"] }], [{ eleon: { ...cascub, passive: "" }, moves: [] }]);
  const seeded = resolveShowdownTurn(normal, { type: "move", move: "Drain Seed" }, 50, 1, () => 0.5);
  assert.equal(seeded.right.team[0].leechSeededBy, "left");
  const floraTarget = { ...cascub, types: ["Flora"], passive: "" };
  const immune = createShowdownBattle([{ eleon: vinuki, moves: ["Drain Seed"] }], [{ eleon: floraTarget, moves: [] }]);
  const notSeeded = resolveShowdownTurn(immune, { type: "move", move: "Drain Seed" }, 50, 1, () => 0.5);
  assert.equal(notSeeded.right.team[0].leechSeededBy, undefined);
});

test("Blink and Recall request an ally switch instead of doing nothing", () => {
  for (const name of ["Blink", "Recall"]) {
    const battle = createShowdownBattle(
      [{ eleon: vinuki, moves: [name] }, { eleon: scoraptor, moves: ["Cantrip"] }],
      [{ eleon: { ...cascub, passive: "" }, moves: [] }]
    );
    const next = resolveShowdownTurn(battle, { type: "move", move: name }, 50, 1, () => 0.99);
    assert.equal(next.needsSwitch, true, name + " should open the player's switch flow");
  }
});



test("Ward protects the user's entire team from status ailments for five turns", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Ward"] }, { eleon: scoraptor, moves: ["Cantrip"] }],
    [{ eleon: { ...cascub, passive: "" }, moves: ["Bulk"] }]
  );
  const next = resolveShowdownTurn(battle, { type: "move", move: "Ward" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].statusProtectedTurns, 5);
  assert.equal(next.left.team[1].statusProtectedTurns, 5);
});

test("Feint stuns only on the turn it is available after entering", () => {
  const target = { ...cascub, passive: "", hiddenPassive: "" };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Feint"] }], [{ eleon: target, moves: [] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Feint" }, 50, 1, () => 0.5);
  assert.ok(first.log.some(line => line.includes("was afflicted with Stun")), first.log.join(" | "));
  const lateBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Feint"] }], [{ eleon: target, moves: [] }]);
  lateBattle.left.team[0].feintAvailableTurn = 0;
  const late = resolveShowdownTurn(lateBattle, { type: "move", move: "Feint" }, 50, 1, () => 0.5);
  assert.equal(late.right.team[0].status, null);
  assert.ok(late.log.some(line => line.includes("only use Feint")));
});

test("Mystic Force forces a surviving opponent to switch out", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Mystic Force"] }],
    [{ eleon: { ...cascub, passive: "" }, moves: ["Cantrip"] }, { eleon: scoraptor, moves: ["Cantrip"] }]
  );
  const next = resolveShowdownTurn(battle, { type: "move", move: "Mystic Force" }, 50, 1, () => 0.99);
  assert.equal(next.right.activeIndex, 1);
});

test("Dustdevil and Sublimate become super effective against their named types", () => {
  const earthTarget = { ...cascub, types: ["Earth"], passive: "" };
  const neutralTarget = { ...cascub, types: ["Basic"], passive: "" };
  const dustBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Dustdevil"] }], [{ eleon: neutralTarget, moves: [] }]);
  const dustNormal = resolveShowdownTurn(dustBattle, { type: "move", move: "Dustdevil" }, 50, 0.99, () => 0.99);
  const dustSpecialBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Dustdevil"] }], [{ eleon: earthTarget, moves: [] }]);
  const dustSpecial = resolveShowdownTurn(dustSpecialBattle, { type: "move", move: "Dustdevil" }, 50, 0.99, () => 0.99);
  assert.ok(dustSpecial.log.some(line => line.includes("2× effectiveness")));
  const waterTarget = { ...cascub, types: ["Water"], passive: "" };
  const frostTarget = { ...cascub, types: ["Basic"], passive: "" };
  const subBattle = createShowdownBattle([{ eleon: vinuki, moves: ["Sublimate"] }], [{ eleon: waterTarget, moves: [] }]);
  const subResult = resolveShowdownTurn(subBattle, { type: "move", move: "Sublimate" }, 50, 0.99, () => 0.99);
  assert.ok(subResult.log.some(line => line.includes("2× effectiveness")));
});



test("Guard Up blocks all incoming skills for the turn", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 5000 } };
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Guard Up"] }], [{ eleon: attacker, moves: ["Aerial Impact"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Guard Up" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, next.left.team[0].maxHp);
  assert.ok(next.log.some(line => line.includes("Guard Up blocked Aerial Impact")));
});

test("Hard Shell prevents a hit from knocking the user out", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 5000 } };
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Hard Shell"] }], [{ eleon: attacker, moves: ["Aerial Impact"] }]);
  battle.left.team[0].hp = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Hard Shell" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, 1);
  assert.ok(next.log.some(line => line.includes("Hard Shell kept it standing")));
});

test("Stone Wall blocks multi-target attacks for the user's side", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 5000 } };
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Stone Wall"] }], [{ eleon: attacker, moves: ["Bloom Bomb"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Stone Wall" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, next.left.team[0].maxHp);
  assert.ok(next.log.some(line => line.includes("Stone Wall blocked the multi-target skill Bloom Bomb")));
});



test("Glacial Shift creates the Icy field", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Glacial Shift"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Glacial Shift" }, 50, 1, () => 0.5);
  assert.equal(next.field.terrain, "Icy");
});

test("Festival Flare burns when its secondary effect triggers and lowers the user's Magic Attack", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Festival Flare"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Festival Flare" }, 50, 1, () => 0.05);
  assert.equal(next.left.team[0].stages.magicAttack, -3);
  assert.equal(next.right.team[0].status, "Burn");
});

test("Can-described stat effects trigger and target the correct stat", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  for (const [name, key, value, side] of [
    ["Flowing Maw", "defense", -1, "right"],
    ["Corrosion", "magicDefense", -1, "right"],
    ["Shout of Power", "magicAttack", 1, "left"],
    ["Slime Wave", "accuracy", -1, "right"]
  ]) {
    const battle = createShowdownBattle([{ eleon: vinuki, moves: [name] }], [{ eleon: target, moves: ["Hope"] }]);
    const next = resolveShowdownTurn(battle, { type: "move", move: name }, 50, 1, () => 0.05);
    assert.equal(next[side].team[side === "left" ? next.left.activeIndex : next.right.activeIndex].stages[key], value, name + ": " + next.log.join(" | "));
  }
});

test("Chow Down and Sap Siphon take a consumable wild item from the target", () => {
  for (const name of ["Chow Down", "Sap Siphon"]) {
    const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
    const battle = createShowdownBattle([{ eleon: vinuki, moves: [name] }], [{ eleon: target, moves: ["Bulk"] }]);
    battle.right.team[0].heldItem = "Fresh Milk";
    const next = resolveShowdownTurn(battle, { type: "move", move: name }, 50, 1, () => 0.5);
    assert.equal(next.left.team[0].heldItem, "Fresh Milk", name + ": " + next.log.join(" | "));
    assert.equal(next.right.team[0].heldItem, "");
  }
});

test("Incantation doubles after a teammate has used it", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Incantation"] }, { eleon: scoraptor, moves: ["Incantation"] }],
    [{ eleon: target, moves: ["Bulk"] }]
  );
  const first = resolveShowdownTurn(battle, { type: "move", move: "Incantation" }, 50, 1, () => 0.5);
  first.left.activeIndex = 1;
  const second = resolveShowdownTurn(first, { type: "move", move: "Incantation" }, 50, 1, () => 0.5);
  assert.ok(second.log.some(line => line.includes("Incantation doubled in power")));
});

test("Vengeance doubles after an ally is defeated", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Vengeance"] }, { eleon: scoraptor, moves: ["Cantrip"] }],
    [{ eleon: target, moves: ["Bulk"] }]
  );
  battle.left.allyFaintedTurn = battle.turn;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Vengeance" }, 50, 1, () => 0.5);
  assert.ok(next.log.some(line => line.includes("Vengeance doubled in power")));
});

test("Reclaim forces the user to rest on the following turn if the target survives", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Reclaim", "Bulk"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Reclaim" }, 50, 1, () => 0.5);
  assert.equal(first.left.team[0].mustRestTurn, first.turn);
  const second = resolveShowdownTurn(first, { type: "move", move: "Bulk" }, 50, 1, () => 0.5);
  assert.ok(second.log.some(line => line.includes("must rest after using Reclaim")));
});

test("Spine Shot checks its Poison chance on each hit", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Spine Shot"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Spine Shot" }, 50, 1, () => 0.05);
  assert.equal(next.right.team[0].status, "Poison");
});



test("Aid restores half of the most injured living bench ally's maximum HP", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Aid"] }, { eleon: scoraptor, moves: ["Cantrip"] }],
    [{ eleon: target, moves: ["Bulk"] }]
  );
  battle.left.team[1].hp = Math.floor(battle.left.team[1].maxHp / 2);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Aid" }, 50, 1, () => 0.5);
  assert.ok(next.left.team[1].hp > Math.floor(battle.left.team[1].maxHp / 2));
});

test("Life Force costs half the user's maximum HP", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Life Force"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const maxHp = battle.left.team[0].maxHp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Life Force" }, 50, 1, () => 0.5);
  assert.ok(next.left.team[0].hp <= maxHp - Math.floor(maxHp / 2));
});

test("Calamitous Kick costs half maximum HP when it misses", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Calamitous Kick"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const maxHp = battle.left.team[0].maxHp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Calamitous Kick" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, maxHp - Math.floor(maxHp / 2));
});

test("Decimate and Obliterate require rest if they fail to knock out the target", () => {
  for (const name of ["Decimate", "Obliterate"]) {
    const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
    const battle = createShowdownBattle([{ eleon: vinuki, moves: [name, "Bulk"] }], [{ eleon: target, moves: ["Bulk"] }]);
    const first = resolveShowdownTurn(battle, { type: "move", move: name }, 50, 1, () => 0.5);
    assert.equal(first.left.team[0].mustRestTurn, first.turn, name);
  }
});

test("Round Trip and Vanishing Strike switch the user out after attacking", () => {
  for (const name of ["Round Trip", "Vanishing Strike"]) {
    const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
    const battle = createShowdownBattle(
      [{ eleon: vinuki, moves: [name] }, { eleon: scoraptor, moves: ["Cantrip"] }],
      [{ eleon: target, moves: ["Bulk"] }]
    );
    const next = resolveShowdownTurn(battle, { type: "move", move: name }, 50, 1, () => 0.5);
    assert.equal(next.needsSwitch, true, name);
  }
});

test("Forage Frenzy raises Attack by three tiers when it knocks out a target", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Forage Frenzy"] }], [{ eleon: target, moves: ["Bulk"] }]);
  battle.right.team[0].hp = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Forage Frenzy" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].stages.attack, 3);
});

test("Shrapnel doubles in power when its user was damaged this turn", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Shrapnel"] }], [{ eleon: target, moves: ["Bulk"] }]);
  battle.left.team[0].lastDamagedTurn = battle.turn;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Shrapnel" }, 50, 1, () => 0.5);
  assert.ok(next.log.some(line => line.includes("Shrapnel doubled in power")));
});

test("Somniloquy only works while the user is asleep", () => {
  const target = { ...cascub, passive: "", baseStats: { ...cascub.baseStats, attack: 1, magicAttack: 1, speed: 1, hp: 9999 } };
  const awake = createShowdownBattle([{ eleon: vinuki, moves: ["Somniloquy"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const failed = resolveShowdownTurn(awake, { type: "move", move: "Somniloquy" }, 50, 1, () => 0.5);
  assert.ok(failed.log.some(line => line.includes("only use Somniloquy while asleep")));
  const asleep = createShowdownBattle([{ eleon: vinuki, moves: ["Somniloquy"] }], [{ eleon: target, moves: ["Bulk"] }]);
  asleep.left.team[0].status = "Sleep";
  asleep.left.team[0].statusTurns = 2;
  const used = resolveShowdownTurn(asleep, { type: "move", move: "Somniloquy" }, 50, 1, () => 0.5);
  assert.ok(used.log.some(line => line.includes("used Somniloquy")));
});

test("Nature Beam is cancelled by a super-effective hit while charging", () => {
  const user = { ...vinuki, types: ["Flora"], passive: "", baseStats: { ...vinuki.baseStats, speed: 999, hp: 9999 } };
  const ally = { ...scoraptor, passive: "" };
  const attacker = { ...cascub, types: ["Fire"], passive: "", baseStats: { ...cascub.baseStats, speed: 1, attack: 1, magicAttack: 1, hp: 9999 } };
  const battle = createShowdownBattle(
    [{ eleon: user, moves: ["Nature Beam"] }, { eleon: ally, moves: ["Cantrip"] }],
    [{ eleon: attacker, moves: ["Mini Fireball"] }]
  );
  const next = resolveShowdownPvPTurn(battle, { type: "move", move: "Nature Beam" }, { type: "move", move: "Mini Fireball" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].chargingMove, null, next.log.join(" | "));
  assert.equal(next.left.team[0].status, "Stun");
  assert.equal(next.left.team[1].stages.magicDefense, 2);
});

test("Fairy Swarm burns physical attackers that touch it while charging", () => {
  const user = { ...vinuki, passive: "", baseStats: { ...vinuki.baseStats, speed: 999, hp: 9999 } };
  const attacker = { ...scoraptor, passive: "", baseStats: { ...scoraptor.baseStats, speed: 1, attack: 1, magicAttack: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Fairy Swarm"] }], [{ eleon: attacker, moves: ["Aerial Impact"] }]);
  const next = resolveShowdownPvPTurn(battle, { type: "move", move: "Fairy Swarm" }, { type: "move", move: "Aerial Impact" }, 50, 1, () => 0.5);
  assert.equal(next.right.team[0].status, "Burn");
});

test("Dark Descent vanishes while charging and avoids the opponent's move", () => {
  const user = { ...vinuki, passive: "", baseStats: { ...vinuki.baseStats, speed: 999, hp: 9999 } };
  const attacker = { ...scoraptor, passive: "", baseStats: { ...scoraptor.baseStats, speed: 1, attack: 1, magicAttack: 1, hp: 9999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Dark Descent"] }], [{ eleon: attacker, moves: ["Cantrip"] }]);
  const next = resolveShowdownPvPTurn(battle, { type: "move", move: "Dark Descent" }, { type: "move", move: "Cantrip" }, 50, 1, () => 0.5);
  assert.ok(next.log.some(line => line.includes("vanished and avoided Cantrip")));
});

test("every status move has an implemented battle effect", () => {
  const unimplemented = [];
  for (const move of moveCatalog.filter(entry => entry.category === "status")) {
    const battle = createShowdownBattle([{ eleon: vinuki, moves: [move.name] }], [{ eleon: cascub, moves: [] }]);
    const next = resolveShowdownTurn(battle, { type: "move", move: move.name }, 50, 1, () => 0.5);
    if (next.log.some(line => line.includes("recorded effect for " + move.name + " is not implemented yet"))) {
      unimplemented.push(move.name);
    }
  }
  assert.deepEqual(unimplemented, []);
});

test("description-driven ailment effects respect their stated chance", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const slow = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const chanceMove = { ...mechanicsLearnset.find(move => move.name === "Zap"), accuracy: 100 };
  const attacker = { ...fast, learnset: [chanceMove] };
  const defender = { ...slow, learnset: [] };
  const failed = resolveShowdownTurn(
    createShowdownBattle([{ eleon: attacker, moves: ["Zap"] }], [{ eleon: defender, moves: [] }]),
    { type: "move", move: "Zap" }, 50, 1, () => 0.99
  );
  assert.equal(failed.right.team[0].status, null);
  const fastDefender = { ...defender, baseStats: { ...defender.baseStats, speed: 1000 } };
  const triggered = resolveShowdownTurn(
    createShowdownBattle([{ eleon: attacker, moves: ["Zap"] }], [{ eleon: fastDefender, moves: [] }]),
    { type: "move", move: "Zap" }, 50, 1, () => 0
  );
  assert.equal(triggered.right.team[0].status, "Stun", triggered.log.join(" | "));
});

test("Floral Hex selects one of its four documented ailments", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const slow = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Floral Hex"] }], [{ eleon: slow, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Floral Hex" }, 50, 1, () => 0);
  assert.equal(next.right.team[0].status, "Poison", next.log.join(" | "));
});

test("Freeze acts as magical Burn: halves Magic Attack, deals burn-like residual damage, and never blocks actions", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, magicAttack: 200 } };
  const durable = { ...cascub, baseStats: { ...cascub.baseStats, hp: 8000, magicDefense: 200, speed: 1 }, learnset: [] };
  const normalBattle = createShowdownBattle([{ eleon: fast, moves: ["Cantrip"] }], [{ eleon: durable, moves: [] }]);
  const frozenBattle = createShowdownBattle([{ eleon: fast, moves: ["Cantrip"] }], [{ eleon: durable, moves: [] }]);
  frozenBattle.left.team[0].status = "Freeze";
  const normalDamage = normalBattle.right.team[0].hp - resolveShowdownTurn(normalBattle, { type: "move", move: "Cantrip" }).right.team[0].hp;
  const frozenBefore = frozenBattle.left.team[0].hp;
  const frozenTargetBefore = frozenBattle.right.team[0].hp;
  const frozenNext = resolveShowdownTurn(frozenBattle, { type: "move", move: "Cantrip" });
  const frozenDamage = frozenTargetBefore - frozenNext.right.team[0].hp;
  assert.ok(frozenDamage > 0, frozenNext.log.join(" | "));
  assert.ok(frozenDamage < normalDamage, `Freeze should halve magical damage (normal=${normalDamage}, frozen=${frozenDamage})`);
  assert.equal(frozenNext.left.team[0].status, "Freeze");
  assert.ok(frozenNext.log.includes(fast.name + " took " + Math.max(1, Math.floor(frozenBattle.left.team[0].maxHp / 16)) + " freeze damage!"), "Freeze should deal exactly 1/16 max HP: " + frozenNext.log.join(" | "));
  assert.ok(frozenNext.log.some(line => line.includes("freeze damage")), frozenNext.log.join(" | "));

  const burnedBattle = createShowdownBattle([{ eleon: fast, moves: ["Cantrip"] }], [{ eleon: durable, moves: [] }]);
  burnedBattle.left.team[0].status = "Burn";
  const burnedBefore = burnedBattle.left.team[0].hp;
  const burnedNext = resolveShowdownTurn(burnedBattle, { type: "move", move: "Cantrip" });
  assert.ok(burnedNext.log.includes(fast.name + " took " + Math.max(1, Math.floor(burnedBattle.left.team[0].maxHp / 16)) + " burn damage!"), "Burn should deal exactly 1/16 max HP: " + burnedNext.log.join(" | "));
});

test("guaranteed status descriptions apply their named ailment without inferring extra ailments", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const slow = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Hoarfrost"] }], [{ eleon: slow, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Hoarfrost" }, 50, 1, () => 0.5);
  assert.equal(next.right.team[0].status, "Freeze", next.log.join(" | "));
});



test("a slower Eleon knocked out before its action never announces or spends PP on its selected move", () => {
  const slow = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 1, defense: 1, magicDefense: 1 } };
  const fast = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999, attack: 999, magicAttack: 999 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: slow, moves: ["Bulk"] }],
    [{ eleon: fast, moves: ["Aerial Impact"] }]
  );
  battle.left.team[0].hp = 1;
  const selectedMove = battle.left.team[0].moves.find(move => move.name === "Bulk");
  const initialPp = selectedMove.pp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].hp, 0, next.log.join(" | "));
  assert.equal(next.left.team[0].moves.find(move => move.name === "Bulk").pp, initialPp);
  assert.equal(next.log.some(line => line.includes(" used Bulk!")), false, next.log.join(" | "));
  assert.ok(next.log.some(line => line.includes(" used Aerial Impact!")), next.log.join(" | "));
});

test("all indexed Eleons have six base stats, their own learnsets, and documented passives", () => {
  const statKeys = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
  const passiveNames = new Set(passiveData.passives.map(passive => passive.name));
  assert.equal(starterData.eleons.length, 139);
  for (const eleon of starterData.eleons) {
    for (const key of statKeys) assert.ok(Number.isFinite(Number(eleon.baseStats?.[key])), eleon.name + " is missing " + key);
    assert.ok(Array.isArray(eleon.learnset) && eleon.learnset.length > 0, eleon.name + " is missing its learnset");
    for (const name of [eleon.passive, eleon.hiddenPassive].filter(Boolean)) assert.ok(passiveNames.has(name), eleon.name + " has undocumented passive " + name);
  }
  assert.ok(passiveData.passives.every(passive => passive.effect && passive.effect.trim().length > 0));
});

test("CPU teams support six Eleons, selectable difficulty, and legal learnset-only moves", () => {
  const cpuTeam = starterData.eleons.slice(3, 9).map(eleon => ({
    ...eleon,
    moves: eleon.learnset.filter(move => Number(move.power) > 0).slice(0, 4).map(move => move.name)
  }));
  const battle = createShowdownBattle([vinuki], cpuTeam, { aiDifficulty: "expert" });
  assert.equal(battle.right.team.length, 6);
  assert.equal(battle.aiDifficulty, "expert");
  for (const member of battle.right.team) {
    const legalNames = new Set(member.eleon.learnset.map(move => move.name));
    assert.ok(member.moves.length > 0);
    assert.ok(member.moves.every(move => legalNames.has(move.name)));
  }
});
test("creates team battle state with active Eleons and four-move limit", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  assert.equal(battle.left.team.length, 2);
  assert.equal(getActiveMember(battle.left).name, "Vinuki");
  assert.ok(getActiveMember(battle.left).moves.length <= 4);
});

test("resolves a selected move and records a battle log", () => {
  const battle = createShowdownBattle([vinuki], [cascub]);
  const move = battle.left.team[0].moves.find(item => Number(item.power) > 0);
  const next = resolveShowdownTurn(battle, { type: "move", move: move.name });
  assert.ok(next.log.some(line => line.includes(move.name)));
  assert.ok(next.right.team[0].hp < next.right.team[0].maxHp || next.left.team[0].hp < next.left.team[0].maxHp);
});

test("switching replaces the active Eleon and consumes a turn", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  const next = resolveShowdownTurn(battle, { type: "switch", index: 1 });
  assert.equal(getActiveMember(next.left).name, "Cascub");
  assert.ok(next.log.some(line => line.includes("Go, Cascub")));
});

test("rejects switching to a fainted or current member", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  const next = resolveShowdownTurn(battle, { type: "switch", index: 0 });
  assert.equal(next, battle);
});

test("decrements PP for both sides after a move is used", () => {
  const battle = createShowdownBattle([vinuki], [cascub]);
  const move = battle.left.team[0].moves.find(item => Number(item.power) > 0);
  const startingPp = move.pp;
  const next = resolveShowdownTurn(battle, { type: "move", move: move.name });
  assert.equal(next.left.team[0].moves.find(item => item.name === move.name).pp, startingPp - 1);
});

test("misses when the accuracy check fails", () => {
  const attacker = { ...vinuki, learnset: [{ ...vinuki.learnset[0], accuracy: 50, effect: "" }] };
  const defender = { ...cascub, learnset: cascub.learnset.map(move => ({ ...move })) };
  const battle = createShowdownBattle([attacker], [defender]);
  const next = resolveShowdownTurn(battle, { type: "move", move: attacker.learnset[0].name }, 50, 0.92, () => 0.99);
  assert.ok(next.log.some(line => line.includes("but it missed")));
});

test("status moves apply recorded stat boosts", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bulk"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" });
  assert.equal(next.left.team[0].stages.defense, 1);
  assert.ok(next.log.some(line => line.includes("Defense rose")));
});

test("status moves can lower opponent stats", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bully"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bully" });
  assert.equal(next.right.team[0].stages.defense, -1);
});

test("multi-stat status effects change each listed stat once", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bully"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bully" });
  assert.equal(next.right.team[0].stages.defense, -1);
  assert.equal(next.right.team[0].stages.magicDefense, -1);
});

test("chance-based burn applies and deals end-of-turn damage", () => {
  const fastVinuki = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const durableTarget = { ...cascub, baseStats: { ...cascub.baseStats, hp: 8000, defense: 150 } };
  const battle = createShowdownBattle([{ eleon: fastVinuki, moves: ["Blaze Punch"] }], [durableTarget]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Blaze Punch" }, 50, null, () => 0);
  assert.equal(next.right.team[0].status, "Burn");
  assert.ok(next.right.team[0].hp < before);
  assert.ok(next.log.some(line => line.includes("burn damage")));
});

test("taunt prevents a status move until its counter expires", () => {
  const fastVinuki = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const quietCascub = { ...cascub, learnset: [] };
  const battle = createShowdownBattle([{ eleon: fastVinuki, moves: ["Aggravate", "Bulk"] }], [quietCascub]);
  const taunted = resolveShowdownTurn(battle, { type: "move", move: "Aggravate" }, 50, 0.92, () => 0);
  assert.equal(taunted.right.team[0].tauntTurns, 3);
  const selfTaunted = structuredClone(taunted);
  selfTaunted.left.team[0].tauntTurns = 2;
  const attempted = resolveShowdownTurn(selfTaunted, { type: "move", move: "Bulk" }, 50, 0.92, () => 0);
  assert.equal(attempted.left.team[0].stages.defense, 0);
  assert.ok(attempted.log.some(line => line.includes("is taunted")));
});

test("Grow boosts Flora damage when the user is at one quarter HP or lower", () => {
  const lowVinuki = { ...vinuki, passive: "Grow" };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999 } };
  const battle = createShowdownBattle([{ eleon: lowVinuki, moves: ["Devitalize"] }], [target]);
  battle.left.team[0].hp = 13;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Devitalize" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("Grow boosted the attack")));
});

test("critical-hit moves announce critical hits", () => {
  const fastVinuki = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999 } };
  const battle = createShowdownBattle([{ eleon: fastVinuki, moves: ["Swipe"] }], [target]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0);
  assert.ok(next.log.some(line => line.includes("A critical hit")));
});

test("Hydrate absorbs Water moves and restores HP", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: "Hydrate" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Foam"] }], [defender]);
  battle.right.team[0].hp = 30;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Foam" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp > 30, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("Hydrate absorbed Water")));
});

test("Last Stand leaves a full-health Eleon at one HP instead of fainting", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, magicAttack: 999 } };
  const defender = { ...cascub, passive: "Last Stand", baseStats: { ...cascub.baseStats, hp: 20, magicDefense: 1 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Mini Fireball"] }], [defender]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Mini Fireball" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, 1, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("Last Stand")));
});

test("Unflappable prevents opponent stat drops", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: "Unflappable" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Bellow"] }], [defender]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bellow" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].stages.defense, 0);
  assert.ok(next.log.some(line => line.includes("Unflappable prevented")));
});

test("Magic Rebound reflects a Status move back to its user", () => {
  const caster = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const reflector = { ...cascub, passive: "Magic Rebound" };
  const battle = createShowdownBattle([{ eleon: caster, moves: ["Aggravate"] }], [reflector]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Aggravate" }, 50, 1, () => 0.99);
  assert.ok(next.left.team[0].tauntTurns > 0);
  assert.equal(next.right.team[0].tauntTurns, 0);
  assert.ok(next.log.some(line => line.includes("reflected the Status skill")));
});

test("entry passives establish battlefield terrain", () => {
  const scorvern = { ...scoraptor, name: "Scorvern", passive: "Ashfall" };
  const battle = createShowdownBattle([vinuki], [scorvern]);
  assert.equal(battle.field.terrain, "Burning");
  assert.equal(battle.field.turns, 5);
});

test("Meditation applies its boosts and Speed drawback", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Meditation"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Meditation" });
  assert.equal(next.left.team[0].stages.magicAttack, 1);
  assert.equal(next.left.team[0].stages.magicDefense, 1);
  assert.equal(next.left.team[0].stages.speed, -1);
});

test("All Out raises both Attack stats and lowers both defenses", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["All Out"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "All Out" });
  assert.equal(next.left.team[0].stages.attack, 2);
  assert.equal(next.left.team[0].stages.magicAttack, 2);
  assert.equal(next.left.team[0].stages.defense, -1);
  assert.equal(next.left.team[0].stages.magicDefense, -1);
});

test("Menacing lowers the opposing active Eleon's Attack on entry", () => {
  const menacing = { ...vinuki, passive: "Menacing" };
  const battle = createShowdownBattle([menacing], [cascub]);
  assert.equal(battle.right.team[0].stages.attack, -1);
});

test("Readjust prevents the same skill from missing twice consecutively", () => {
  const readjust = { ...vinuki, passive: "Readjust", baseStats: { ...vinuki.baseStats, speed: 999 } };
  const quietCascub = { ...cascub, learnset: [] };
  const battle = createShowdownBattle([{ eleon: readjust, moves: ["Wave Breaker"] }], [quietCascub]);
  const missed = resolveShowdownTurn(battle, { type: "move", move: "Wave Breaker" }, 50, 1, () => 0.99);
  assert.equal(missed.left.team[0].lastMoveMissed, true);
  const repeated = resolveShowdownTurn(missed, { type: "move", move: "Wave Breaker" }, 50, 1, () => 0.99);
  assert.equal(repeated.left.team[0].lastMoveMissed, false);
  assert.ok(repeated.log.some(line => line.includes("used Wave Breaker!") && !line.includes("missed")));
});

test("Blistering can Burn an Eleon that makes contact", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: "Blistering" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [defender]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].status, "Burn");
});

test("Sound Veil blocks sound-based skills", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: "Sound Veil" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Shriek"] }], [defender]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Shriek" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, before, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("Sound Veil nullified")));
});

test("Savage boosts physical skill damage", () => {
  const attacker = { ...vinuki, passive: "Savage", baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("Savage boosted contact damage")));
});

test("Bellow lowers the opponent's Attack", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bellow"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bellow" });
  assert.equal(next.right.team[0].stages.attack, -1);
});

test("Revitalize restores half of the user's maximum Health", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Revitalize"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  battle.left.team[0].hp = 10;
  battle.right.team[0].status = "Sleep";
  battle.right.team[0].statusTurns = 2;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Revitalize" });
  assert.equal(next.left.team[0].hp, 10 + Math.floor(battle.left.team[0].maxHp / 2));
});

test("Unnerving lowers the opposing Magic Attack on entry", () => {
  const unnerving = { ...vinuki, passive: "Unnerving" };
  const battle = createShowdownBattle([unnerving], [cascub]);
  assert.equal(battle.right.team[0].stages.magicAttack, -1);
});

test("Snowfall and Snowmend establish Icy terrain and heal at turn end", () => {
  const snowmend = { ...vinuki, name: "Brawlcicle", passive: "Snowmend", baseStats: { ...vinuki.baseStats, hp: 90 } };
  const snowfall = { ...cascub, name: "Accoldt", passive: "Snowfall" };
  const battle = createShowdownBattle([{ eleon: snowmend, moves: ["Bulk"] }], [{ eleon: snowfall, moves: ["Glacial Shift"] }]);
  battle.left.team[0].hp = 20;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.equal(next.field.terrain, "Icy");
  assert.ok(next.left.team[0].hp > 20);
});

test("Victory Lap raises Speed after a knockout", () => {
  const mareoucel = { ...vinuki, name: "Mareoucel", passive: "Victory Lap", baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: mareoucel, moves: ["Swipe"] }], [cascub]);
  battle.right.team[0].hp = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].stages.speed, 1);
});

test("Honor Guard reduces damage to the whole allied team", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const guard = { ...cascub, passive: "Honor Guard" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [guard]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0.99);
  const line = next.log.find(entry => entry.includes("used Swipe"));
  assert.ok(line);
  assert.ok(next.right.team[0].hp < before);
});

test("Drain Seed damages the target and heals its user at turn end", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Drain Seed"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  battle.left.team[0].hp = 10;
  const targetBefore = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Drain Seed" }, 50, 1, () => 0);
  assert.equal(next.right.team[0].leechSeededBy, "left", next.log.join(" | "));
  assert.ok(next.right.team[0].hp < targetBefore);
  assert.ok(next.left.team[0].hp > 10);
});

test("Slugger boosts punching skills", () => {
  const slugger = { ...vinuki, passive: "Slugger", baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slugger, moves: ["Poison Punch"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Poison Punch" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("Slugger boosted punching damage")));
});

test("Purify clears the user's status and negative stat stages", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Purify"] }], [cascub]);
  battle.left.team[0].status = "Burn";
  battle.left.team[0].stages.defense = -2;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Purify" });
  assert.equal(next.left.team[0].status, null);
  assert.equal(next.left.team[0].stages.defense, 0);
});

test("Somniloquy can be used while its user is asleep", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Somniloquy"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  battle.left.team[0].status = "Sleep";
  battle.left.team[0].statusTurns = 2;
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Somniloquy" }, 50, 1, () => 0);
  assert.ok(next.right.team[0].hp < before);
});

test("Agile prevents Speed drops and Paralysis", () => {
  const agile = { ...cascub, passive: "Agile" };
  const speedDrop = createShowdownBattle([{ eleon: vinuki, moves: ["Down Coat"] }], [agile]);
  const dropped = resolveShowdownTurn(speedDrop, { type: "move", move: "Down Coat" }, 50, 1, () => 0);
  assert.equal(dropped.right.team[0].stages.speed, 0);
  const paralysis = createShowdownBattle([{ eleon: vinuki, moves: ["Static Shock"] }], [agile]);
  const shocked = resolveShowdownTurn(paralysis, { type: "move", move: "Static Shock" }, 50, 1, () => 0);
  assert.equal(shocked.right.team[0].status, null);
});

test("Gale Storm protects its side from priority skills", () => {
  const gale = { ...cascub, passive: "Gale Storm" };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Pixie Prance"] }], [gale]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Pixie Prance" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, before);
  assert.ok(next.log.some(line => line.includes("protected from the priority skill")));
});

test("Incendiary absorbs Fire and powers up its user's Fire skills", () => {
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: "Incendiary" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Fireball"] }], [{ eleon: defender, moves: [] }]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Fireball" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, before);
  assert.equal(next.right.team[0].incendiaryBoost, 1.5);
});

test("Soft Served restores the next Eleon's PP when it faints", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const soft = { ...cascub, passive: "Soft Served" };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [{ eleon: soft, moves: ["Foam"] }, { eleon: scoraptor, moves: ["Bolt"] }]);
  battle.right.team[0].hp = 1;
  battle.right.team[1].moves[0].pp = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Swipe" }, 50, 1, () => 0.99);
  assert.equal(next.right.activeIndex, 1);
  assert.equal(next.right.team[1].moves[0].pp, next.right.team[1].moves[0].maxPp);
});

test("Magic Mirror reflects an incoming Special skill", () => {
  const fastVinuki = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const fireball = { name: "Fireball", type: "Fire", category: "special", power: 90, accuracy: 80, uses: 5, effect: "" };
  const enemyScoraptor = { ...scoraptor, learnset: [fireball], moves: ["Fireball"] };
  const battle = createShowdownBattle([{ eleon: fastVinuki, moves: ["Magic Mirror"] }], [enemyScoraptor]);
  assert.equal(battle.right.team[0].moves.length, 1);
  assert.equal(battle.right.team[0].moves[0].name, "Fireball");
  const playerBefore = battle.left.team[0].hp;
  const enemyBefore = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Magic Mirror" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].hp, playerBefore, next.log.join("\n"));
  assert.ok(next.right.team[0].hp < enemyBefore);
  assert.ok(next.log.some(line => line.includes("Magic Mirror reflected")), next.log.join("\n"));
});

test("Resentment gains two Attack stages once when an opponent lowers multiple stats", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, hp: 9999, defense: 9999, speed: 999 } };
  const target = { ...cascub, passive: "Resentment" };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Bully"] }], [target]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bully" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].stages.attack, 2);
});

test("Unflappable blocks opponent stat drops", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, passive: "Unflappable" };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Bellow"] }], [target]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bellow" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].stages.attack, 0);
});

test("Shadow Step evades the first incoming damaging skill", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, passive: "Shadow Step" };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Leaf Cutter"] }], [target]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Leaf Cutter" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, before);
  assert.equal(next.right.team[0].shadowStepAvailable, false);
});

test("switching a Dark-type Shadow Step Eleon into Psychic immunity does not consume Shadow Step", () => {
  const psychicAttacker = {
    ...vinuki,
    baseStats: { ...vinuki.baseStats, speed: 999 },
    learnset: [...vinuki.learnset, {
      name: "Psychic Test",
      type: "Psychic",
      category: "special",
      power: 60,
      accuracy: 100,
      uses: 10,
      effect: ""
    }]
  };
  const darkShadowStep = { ...cascub, name: "Dark Shadow Step", types: ["Dark"], passive: "Shadow Step" };
  const battle = createShowdownBattle(
    [{ eleon: psychicAttacker, moves: ["Psychic Test"] }],
    [{ eleon: vinuki, moves: ["Bulk"] }, { eleon: darkShadowStep, moves: ["Bulk"] }],
    { isPvP: true }
  );
  const next = resolveShowdownPvPTurn(
    battle,
    { type: "move", move: "Psychic Test" },
    { type: "switch", index: 1 },
    50, 1, () => 0.99
  );
  assert.equal(next.right.activeIndex, 1);
  assert.equal(next.right.team[1].hp, next.right.team[1].maxHp);
  assert.equal(next.right.team[1].shadowStepAvailable, true);
  assert.ok(!next.log.some(line => line.includes("Shadow Step evaded")));
});

test("Hydro Absorber absorbs Water skills and restores HP", () => {
  const fast = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const target = { ...cascub, passive: "Hydro Absorber" };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Water Ball"] }], [target]);
  battle.right.team[0].hp -= 30;
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Water Ball" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, Math.min(next.right.team[0].maxHp, before + Math.floor(next.right.team[0].maxHp / 4)));
  assert.ok(next.log.some(line => line.includes("absorbed Water")));
});

test("Ward blocks status ailments for its protection duration", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const fireball = { name: "Mini Fireball", type: "Fire", category: "special", power: 40, accuracy: 100, uses: 30, effect: "20% chance to Burn the target." };
  const enemy = { ...scoraptor, learnset: [fireball], moves: ["Mini Fireball"] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Ward"] }], [enemy]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Ward" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].status, null);
  assert.ok(next.left.team[0].statusProtectedTurns > 0);
});

test("Caltrops are placed on the opposing side", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Caltrops"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Caltrops" }, 50, 1, () => 0.99);
  assert.equal(next.hazards.right.caltrops, 1);
});

test("Round Trip forces the user to choose a replacement", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Round Trip"] }, cascub], [scoraptor]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Round Trip" }, 50, 1, () => 0.99);
  assert.equal(next.needsSwitch, true);
});

test("Firepower converts Basic skills to Fire and boosts their damage", () => {
  const fast = { ...vinuki, passive: "Firepower", types: ["Basic"], baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, types: ["Basic"] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Body Bash"] }], [target]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Body Bash" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp < before);
  assert.ok(next.log.some(line => line.includes("Firepower")));
});

test("Solid reduces super-effective damage by 25 percent", () => {
  const fast = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const floraTarget = { ...vinuki, types: ["Flora"], baseStats: { ...vinuki.baseStats, hp: 8000, defense: 9999 } };
  const normalBattle = createShowdownBattle([{ eleon: fast, moves: ["Fireball"] }], [floraTarget]);
  const solidBattle = createShowdownBattle([{ eleon: fast, moves: ["Fireball"] }], [{ ...floraTarget, passive: "Solid" }]);
  const normalBefore = normalBattle.right.team[0].hp;
  const solidBefore = solidBattle.right.team[0].hp;
  const normal = resolveShowdownTurn(normalBattle, { type: "move", move: "Fireball" }, 50, 1, () => 0);
  const solid = resolveShowdownTurn(solidBattle, { type: "move", move: "Fireball" }, 50, 1, () => 0);
  assert.ok(solidBefore - solid.right.team[0].hp < normalBefore - normal.right.team[0].hp);
});

test("Arcane Veil prevents residual Poison and Leech Seed damage", () => {
  const passiveEnemy = { ...cascub, learnset: [{ name: "Bulk", type: "Basic", category: "status", power: null, accuracy: null, uses: 20, effect: "" }], moves: ["Bulk"] };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bulk"] }], [passiveEnemy]);
  const member = battle.left.team[0];
  member.passive = "Arcane Veil";
  member.status = "Poison";
  member.leechSeededBy = "right";
  const before = member.hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, before);
});

test("Extremophile ignores Burning battlefield damage", () => {
  const passiveEnemy = { ...cascub, learnset: [{ name: "Bulk", type: "Basic", category: "status", power: null, accuracy: null, uses: 20, effect: "" }], moves: ["Bulk"] };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bulk"] }], [passiveEnemy]);
  battle.left.team[0].passive = "Extremophile";
  battle.field = { terrain: "Burning", turns: 3 };
  const before = battle.left.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, before);
});

test("Nature Pulse doubles its power on Overgrown terrain", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const durable = { ...cascub, types: ["Basic"], baseStats: { ...cascub.baseStats, hp: 8000, defense: 9999 } };
  const normal = createShowdownBattle([{ eleon: fast, moves: ["Nature Pulse"] }], [durable]);
  const overgrown = createShowdownBattle([{ eleon: fast, moves: ["Nature Pulse"] }], [durable]);
  overgrown.field = { terrain: "Overgrown", turns: 5 };
  const normalBefore = normal.right.team[0].hp;
  const fieldBefore = overgrown.right.team[0].hp;
  const normalNext = resolveShowdownTurn(normal, { type: "move", move: "Nature Pulse" }, 50, 1, () => 0.99);
  const fieldNext = resolveShowdownTurn(overgrown, { type: "move", move: "Nature Pulse" }, 50, 1, () => 0.99);
  assert.ok(fieldBefore - fieldNext.right.team[0].hp > normalBefore - normalNext.right.team[0].hp);
});

test("Thousand Cuts doubles its power each time the user repeats it", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const durable = { ...cascub, baseStats: { ...cascub.baseStats, hp: 8000, defense: 150, speed: 1 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Thousand Cuts"] }], [durable]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Thousand Cuts" }, 50, 1, () => 0.1);
  const firstDamage = battle.right.team[0].hp - first.right.team[0].hp;
  const second = resolveShowdownTurn(first, { type: "move", move: "Thousand Cuts" }, 50, 1, () => 0.1);
  const secondDamage = first.right.team[0].hp - second.right.team[0].hp;
  assert.ok(secondDamage > firstDamage, JSON.stringify({ firstDamage, secondDamage, count: second.left.team[0].moveUseCounts, firstLog: first.log.slice(-4), secondLog: second.log.slice(-5) }));
});


test("Incompatible reverses both positive and negative stat-stage changes", () => {
  const altered = { ...vinuki, name: "Incompatible test", passive: "Incompatible", baseStats: { ...vinuki.baseStats, speed: 999 }, learnset: vinuki.learnset };
  const quietScoraptor = { ...scoraptor, learnset: [] };
  const battle = createShowdownBattle([{ eleon: altered, moves: ["Bulk"] }], [quietScoraptor]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.ok(next.left.team[0].stages.defense < 0);
  assert.ok(next.log.some(line => line.includes("Defense fell")));
});

test("CPU selects a super-effective move instead of blindly choosing the highest power", () => {
  const enemy = {
    ...scoraptor,
    baseStats: { ...scoraptor.baseStats, speed: 1 },
    learnset: [
      { name: "Water Ball", type: "Water", category: "special", power: 100, accuracy: 100, uses: 10, effect: "" },
      { name: "Fireball", type: "Fire", category: "special", power: 60, accuracy: 100, uses: 10, effect: "" }
    ]
  };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bulk"] }], [enemy]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("used Fireball!")), next.log.join("\n"));
});

test("rejects moves that are not in the selected Eleon's own learnset", () => {
  const foreignMove = rawCascub.learnset[0].name;
  assert.ok(!rawVinuki.learnset.some(move => move.name === foreignMove));
  const battle = createShowdownBattle([{ eleon: rawVinuki, moves: [foreignMove] }], [rawScoraptor]);
  assert.deepEqual(battle.left.team[0].moves, []);
});


test("Struggle is available when all moves are out of PP and causes recoil", () => {
  const quiet = { ...cascub, learnset: [{ name: "Rest", type: "Basic", category: "status", power: null, accuracy: null, uses: 1, effect: "" }] };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Swipe"] }], [quiet]);
  battle.left.team[0].moves[0].pp = 0;
  const beforeUser = battle.left.team[0].hp;
  const beforeTarget = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "struggle" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp < beforeTarget);
  assert.ok(next.left.team[0].hp < beforeUser);
  assert.ok(next.log.some(line => line.includes("used Struggle")));
  assert.ok(next.log.some(line => line.includes("Struggle recoil")));
});

test("CPU uses Struggle rather than skipping its action when out of PP", () => {
  const quiet = { ...cascub, learnset: [{ name: "Rest", type: "Basic", category: "status", power: null, accuracy: null, uses: 1, effect: "" }] };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Swipe"] }], [{ eleon: quiet, moves: ["Rest"] }]);
  battle.right.team[0].moves[0].pp = 0;
  const next = resolveShowdownTurn(battle, { type: "move", move: battle.left.team[0].moves[0].name }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("used Struggle")));
});

test("Taunt allows Struggle when the user has no usable attacking move", () => {
  const quiet = { ...vinuki, learnset: [{ name: "Rest", type: "Basic", category: "status", power: null, accuracy: null, uses: 3, effect: "" }] };
  const battle = createShowdownBattle([{ eleon: quiet, moves: ["Rest"] }], [cascub]);
  battle.left.team[0].tauntTurns = 2;
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "struggle" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp < before, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("used Struggle")));
});


test("taunted CPU uses Struggle when its only recorded move is a status move", () => {
  const statusOnly = { ...cascub, learnset: [{ ...moveCatalog.find(move => move.name === "Bulk") }] };
  const battle = createShowdownBattle([vinuki], [{ eleon: statusOnly, moves: ["Bulk"] }]);
  battle.right.team[0].tauntTurns = 2;
  const before = battle.left.team[0].hp;
  const attack = battle.left.team[0].moves.find(move => Number(move.power) > 0);
  const next = resolveShowdownTurn(battle, { type: "move", move: attack.name }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("Cascub used Struggle!")));
  assert.ok(next.left.team[0].hp < before);
});


test("multi-hit moves resolve each strike separately and stop at the selected hit count", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999, speed: 1 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Pellet Pelt"] }], [target]);
  const rng = (() => { let calls = 0; return () => calls++ < 2 ? 0 : 0.99; })();
  const next = resolveShowdownTurn(battle, { type: "move", move: "Pellet Pelt" }, 50, 1, rng);
  assert.equal(next.log.filter(line => /^Hit \d+ dealt \d+ damage!$/.test(line)).length, 5, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("The attack hit 5 times!")));
  assert.ok(next.right.team[0].hp < battle.right.team[0].hp);
});

test("fixed two-hit moves always strike exactly twice", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999, speed: 1 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Double Sting"] }], [target]);
  const rng = (() => { let calls = 0; return () => calls++ === 0 ? 0 : 0.99; })();
  const next = resolveShowdownTurn(battle, { type: "move", move: "Double Sting" }, 50, 1, rng);
  assert.equal(next.log.filter(line => /^Hit \d+ dealt \d+ damage!$/.test(line)).length, 2);
  assert.ok(next.log.some(line => line.includes("The attack hit 2 times!")));
});

test("multi-hit attacks stop immediately when the first strike knocks out the target", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, attack: 999 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 1, defense: 1, speed: 1 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Pellet Pelt"] }], [target]);
  const rng = (() => { let calls = 0; return () => calls++ < 2 ? 0 : 0.99; })();
  const next = resolveShowdownTurn(battle, { type: "move", move: "Pellet Pelt" }, 50, 1, rng);
  assert.equal(next.log.filter(line => /^Hit \d+ dealt \d+ damage!$/.test(line)).length, 1, next.log.join("\n"));
  assert.ok(next.log.some(line => line.includes("The attack hit 1 time!")));
  assert.equal(next.right.team[0].hp, 0);
});

test("Forcefield halves physical damage for five turns without affecting magical damage", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const shieldBearer = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999, magicDefense: 9999, speed: 1 } };
  const baseline = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [{ eleon: shieldBearer, moves: ["Bulk"] }]);
  const baselineHit = resolveShowdownPvPTurn(baseline, { type: "move", move: "Swipe" }, { type: "move", move: "Bulk" }, 50, 1, () => 0);
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Swipe"] }], [{ eleon: shieldBearer, moves: ["Forcefield", "Bulk"] }]);
  const raised = resolveShowdownPvPTurn(battle, { type: "move", move: "Swipe" }, { type: "move", move: "Forcefield" }, 50, 1, () => 0);
  assert.equal(raised.right.team[0].shieldTurns, 5);
  const before = raised.right.team[0].hp;
  const protectedHit = resolveShowdownPvPTurn(raised, { type: "move", move: "Swipe" }, { type: "move", move: "Bulk" }, 50, 1, () => 0);
  const protectedDamage = before - protectedHit.right.team[0].hp;
  const normalDamage = baseline.right.team[0].hp - baselineHit.right.team[0].hp;
  assert.ok(protectedDamage > 0);
  assert.ok(protectedDamage <= Math.ceil(normalDamage * 0.55));
  assert.equal(protectedHit.right.team[0].shieldTurns, 4);
});

test("Mystic Shield halves magical damage for five turns without blocking it", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const shieldBearer = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, magicDefense: 9999, speed: 1 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Fireball"] }], [{ eleon: shieldBearer, moves: ["Mystic Shield", "Bulk"] }]);
  const raised = resolveShowdownPvPTurn(battle, { type: "move", move: "Fireball" }, { type: "move", move: "Mystic Shield" }, 50, 1, () => 0);
  assert.equal(raised.right.team[0].magicShieldTurns, 5);
  const before = raised.right.team[0].hp;
  const protectedHit = resolveShowdownPvPTurn(raised, { type: "move", move: "Fireball" }, { type: "move", move: "Bulk" }, 50, 1, () => 0);
  assert.ok(protectedHit.right.team[0].hp < before);
  assert.equal(protectedHit.right.team[0].magicShieldTurns, 4);
});

test("Abyssal Edge pierces Forcefield and never misses", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Abyssal Edge"] }], [target]);
  battle.right.team[0].shieldTurns = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Abyssal Edge" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp < battle.right.team[0].hp);
  assert.ok(next.log.some(line => line.includes("used Abyssal Edge!")));
});

test("Vine Bind traps the target and deals residual damage", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const target = { ...cascub, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Vine Bind"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Vine Bind" }, 50, 1, () => 0);
  assert.equal(next.right.team[0].bindTurns, 2);
  assert.ok(next.right.team[0].hp < battle.right.team[0].hp);
  assert.ok(next.log.some(line => line.includes("trapped by Vine Bind")));
});

test("a Vine Bind target cannot switch out", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  battle.left.team[0].bindTurns = 2;
  const attemptedSwitch = resolveShowdownTurn(battle, { type: "switch", index: 1 }, 50, 1, () => 0.99);
  assert.equal(attemptedSwitch.left.activeIndex, 0);
  assert.ok(attemptedSwitch.log.some(line => line.includes("cannot switch out")));
});

test("Tripwire is placed on the opposing side", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Tripwire"] }], [cascub]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Tripwire" }, 50, 1, () => 0.99);
  assert.equal(next.hazards.right.tripwire, true);
});

test("Tripwire lowers Speed when a member enters its affected side", () => {
  const battle = createShowdownBattle([vinuki, cascub], [scoraptor]);
  battle.hazards.left.tripwire = true;
  const next = resolveShowdownTurn(battle, { type: "switch", index: 1 }, 50, 1, () => 0.99);
  assert.equal(next.left.team[1].stages.speed, -1);
});

test("Clear Landing leaves entry hazards in place while making the user vulnerable to Earth skills", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Clear Landing"] }], [cascub]);
  battle.hazards.left = { caltrops: 2, poisonShards: true, toxicMist: true, tripwire: true, windBarrier: false };
  const next = resolveShowdownTurn(battle, { type: "move", move: "Clear Landing" }, 50, 1, () => 0.99);
  assert.deepEqual(next.hazards.left, { caltrops: 2, poisonShards: true, toxicMist: true, tripwire: true, windBarrier: false });
  assert.ok(next.log.some(line => line.includes("vulnerable to Earth skills")));
});

test("Dispose damages the target and clears all hazards plus binding and draining from the user's side", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Dispose"] }, cascub], [cascub]);
  battle.hazards.left = { caltrops: 3, poisonShards: true, toxicMist: true, tripwire: true, windBarrier: true };
  const active = battle.left.team[0];
  active.bindTurns = 3;
  active.bindSource = "right";
  active.soulBoundBy = "right";
  active.leechSeededBy = "right";
  const next = resolveShowdownTurn(battle, { type: "move", move: "Dispose" }, 50, 1, () => 0.99);
  assert.ok(next.right.team[0].hp < next.right.team[0].maxHp, "Dispose should still deal its physical damage");
  assert.equal(next.hazards.left.caltrops, 0);
  assert.equal(next.hazards.left.poisonShards, false);
  assert.equal(next.hazards.left.toxicMist, false);
  assert.equal(next.hazards.left.tripwire, false);
  assert.equal(next.hazards.left.windBarrier, false, "the one-turn barrier should expire after blocking this turn");
  assert.equal(next.left.team[0].bindTurns, 0);
  assert.equal(next.left.team[0].bindSource, null);
  assert.equal(next.left.team[0].soulBoundBy, null);
  assert.equal(next.left.team[0].leechSeededBy, null);
  assert.ok(next.log.some(line => line.includes("cleared all entry hazards")));
});

test("Blow Away clears hazards and binding effects", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Blow Away"] }], [cascub]);
  battle.hazards.left = { caltrops: 1, poisonShards: true, toxicMist: false, tripwire: true, windBarrier: false };
  battle.left.team[0].bindTurns = 2;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Blow Away" }, 50, 1, () => 0.99);
  assert.equal(next.hazards.left.caltrops, 0);
  assert.equal(next.hazards.left.poisonShards, false);
  assert.equal(next.hazards.left.tripwire, false);
  assert.equal(next.left.team[0].bindTurns, 0);
});

test("Thermal Shield halves Fire and Frost damage for five turns", () => {
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const defender = { ...cascub, passive: null, hiddenPassive: null, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000, magicDefense: 9999 } };
  const makeBattle = () => createShowdownBattle(
    [{ eleon: attacker, moves: ["Fireball", "Freeze Beam", "Bulk"] }],
    [{ eleon: defender, moves: ["Thermal Shield", "Bulk"] }]
  );

  // Verify the move activates on its user's side and preserves five full turns
  // after the activation turn has ended.
  let activation = resolveShowdownPvPTurn(
    makeBattle(),
    { type: "move", move: "Bulk" },
    { type: "move", move: "Thermal Shield" },
    50, 1, () => 0
  );
  assert.equal(activation.right.team[0].thermalShieldTurns, 5, "Thermal Shield should leave five protected turns after activation");

  // Compare identical single-turn attacks, changing only whether the defender
  // has Thermal Shield active. This isolates the reduction from turn-order,
  // prior-move, and passive side effects.
  const runAttack = (attackMove, useShield) => {
    const battle = makeBattle();
    if (useShield) battle.right.team[0].thermalShieldTurns = 5;
    const before = battle.right.team[0].hp;
    const next = resolveShowdownPvPTurn(
      battle,
      { type: "move", move: attackMove },
      { type: "move", move: "Bulk" },
      50, 1, () => 0.5
    );
    return { damage: before - next.right.team[0].hp, turns: next.right.team[0].thermalShieldTurns, log: next.log };
  };

  for (const move of ["Fireball", "Freeze Beam"]) {
    const normal = runAttack(move, false).damage;
    const protectedHit = runAttack(move, true);
    assert.ok(normal > 0, move + " should deal baseline damage");
    assert.ok(protectedHit.damage > 0, move + " should still deal damage through Thermal Shield");
    assert.ok(protectedHit.damage <= Math.ceil(normal * 0.55), move + " should deal about half damage (normal: " + normal + ", shielded: " + protectedHit.damage + "; battle log: " + JSON.stringify(protectedHit.log) + ")");
    assert.ok(protectedHit.damage >= Math.floor(normal * 0.4), move + " should not be fully blocked");
    assert.equal(protectedHit.turns, 4, "one of the five protected turns should elapse after this attack");
  }
});

test("Wind Barrier blocks one opposing priority attack", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 5000, defense: 9999 } };
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Wind Barrier", "Bulk"] }], [{ eleon: attacker, moves: ["Pixie Prance"] }]);
  const barrier = resolveShowdownPvPTurn(
    battle,
    { type: "move", move: "Wind Barrier" },
    { type: "move", move: "Pixie Prance" },
    50, 1, () => 0.99
  );
  assert.equal(barrier.hazards.left.windBarrier, false, "Wind Barrier expires at the end of the turn");
  assert.equal(barrier.left.team[0].hp, barrier.left.team[0].maxHp);
  assert.ok(barrier.log.some(line => line.includes("Wind Barrier blocked the priority skill Pixie Prance")), barrier.log.join(" | "));
});

test("Devastation destroys active protective barriers", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Devastation"] }], [cascub]);
  battle.right.team[0].shieldTurns = 1;
  battle.right.team[0].magicShieldTurns = 1;
  battle.right.team[0].thermalShieldTurns = 1;
  battle.hazards.right.windBarrier = true;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Devastation" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].shieldTurns, 0);
  assert.equal(next.right.team[0].magicShieldTurns, 0);
  assert.equal(next.right.team[0].thermalShieldTurns, 0);
  assert.equal(next.hazards.right.windBarrier, false);
});

test("Calamitous Kick costs half the user's maximum HP when it misses", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, moves: ["Bulk"] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Calamitous Kick"] }], [defender]);
  const before = battle.left.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Calamitous Kick" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("but it missed")));
  assert.ok(next.left.team[0].hp <= before - Math.floor(before / 2));
});

test("Explosive Fury cannot be used on consecutive turns", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, moves: ["Bulk"], baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Explosive Fury"] }], [defender]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Explosive Fury" }, 50, 1, () => 0.99);
  const before = first.right.team[0].hp;
  const second = resolveShowdownTurn(first, { type: "move", move: "Explosive Fury" }, 50, 1, () => 0.99);
  assert.equal(second.right.team[0].hp, before);
  assert.ok(second.log.some(line => line.includes("cannot use Explosive Fury twice in a row")));
});

test("Acid Crash, Reckless Charge, and Head Bash apply their recorded recoil percentages", () => {
  for (const [moveName, fraction] of [["Acid Crash", 0.5], ["Reckless Charge", 0.33], ["Head Bash", 0.1]]) {
    const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, attack: 999 } };
    const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, defense: 9999, speed: 1 } };
    const battle = createShowdownBattle([{ eleon: attacker, moves: [moveName] }], [{ eleon: target, moves: ["Bulk"] }]);
    const before = battle.left.team[0].hp;
    const next = resolveShowdownTurn(battle, { type: "move", move: moveName }, 50, 1, () => 0.99);
    const recoilLine = next.log.find(line => line.includes("recoil damage"));
    assert.ok(recoilLine, moveName + " did not apply recoil: " + next.log.join("\n"));
    assert.ok(next.left.team[0].hp < before, moveName + " did not reduce the user's HP");
    assert.ok(Math.abs((before - next.left.team[0].hp) - Math.floor(Number(recoilLine.match(/took (\d+)/)?.[1] ?? 0))) < 1);
  }
});

test("Hold Back leaves the target with at least one HP", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, attack: 999 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 100, defense: 1, speed: 1 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Hold Back"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Hold Back" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].hp, 1);
  assert.ok(!next.log.some(line => line.includes("was knocked out")));
});

test("Destruction Beam costs half the user's maximum HP after it hits", () => {
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999, hp: 200 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, magicDefense: 9999, speed: 1 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Destruction Beam"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Destruction Beam" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].hp, battle.left.team[0].maxHp - Math.floor(battle.left.team[0].maxHp / 2));
  assert.ok(next.log.some(line => line.includes("lost " + Math.floor(battle.left.team[0].maxHp / 2) + " HP from Destruction Beam")));
});

test("Detonate damages the opponent and knocks out its user", () => {
  const attacker = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 999, hp: 200 } };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000, magicDefense: 9999, speed: 1 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Detonate"] }], [{ eleon: target, moves: ["Bulk"] }]);
  const before = battle.right.team[0].hp;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Detonate" }, 50, 1, () => 0.99);
  assert.equal(next.left.team[0].hp, 0);
  assert.ok(next.right.team[0].hp < before);
  assert.ok(next.finished);
});


test("CPU avoids self-knockout Detonate when the target is healthy", () => {
  const cpu = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 1 }, learnset: [
    { name: "Detonate", type: "Basic", category: "special", power: 300, accuracy: 100, uses: 1, effect: "Hits the whole field and knocks out the user." },
    { name: "Fireball", type: "Fire", category: "special", power: 110, accuracy: 100, uses: 5, effect: "" }
  ] };
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Bulk"] }], [{ eleon: cpu, moves: ["Detonate", "Fireball"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.ok(next.log.some(line => line.includes("used Fireball!")), next.log.join("\n"));
  assert.ok(next.right.team[0].hp > 0);
});

test("Soul Bind releases its target when the user switches out", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Soul Bind"] }, cascub], [{ eleon: scoraptor, moves: ["Bulk"] }]);
  const bound = resolveShowdownTurn(battle, { type: "move", move: "Soul Bind" }, 50, 1, () => 0.99);
  assert.equal(bound.right.team[0].soulBoundBy, "left");
  const switched = resolveShowdownTurn(bound, { type: "switch", index: 1 }, 50, 1, () => 0.99);
  assert.equal(switched.right.team[0].soulBoundBy, null);
});

test("Vine Bind ends when its user switches out", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Vine Bind"] }, cascub], [{ eleon: scoraptor, moves: ["Bulk"] }]);
  const bound = resolveShowdownTurn(battle, { type: "move", move: "Vine Bind" }, 50, 1, () => 0);
  assert.ok(bound.right.team[0].bindTurns > 0);
  const switched = resolveShowdownTurn(bound, { type: "switch", index: 1 }, 50, 1, () => 0.99);
  assert.equal(switched.right.team[0].bindTurns, 0);
});


test("Fairy Swarm charges for one turn, then strikes without spending PP twice", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Fairy Swarm"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  const startingHp = battle.right.team[0].hp;
  const first = resolveShowdownTurn(battle, { type: "move", move: "Fairy Swarm" }, 50, 1, () => 0.99);
  assert.equal(first.left.team[0].chargingMove, "Fairy Swarm");
  assert.equal(first.left.team[0].moves[0].pp, battle.left.team[0].moves[0].pp - 1);
  assert.equal(first.right.team[0].hp, startingHp);
  const second = resolveShowdownTurn(first, { type: "move", move: "Fairy Swarm" }, 50, 1, () => 0);
  assert.equal(second.left.team[0].chargingMove, null);
  assert.equal(second.left.team[0].moves[0].pp, first.left.team[0].moves[0].pp);
  assert.ok(second.right.team[0].hp < startingHp);
  assert.ok(second.log.some(line => line.includes("unleashed Fairy Swarm")));
});

test("Premeditate waits two full turns before striking", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Premeditate"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  const startingHp = battle.right.team[0].hp;
  const first = resolveShowdownTurn(battle, { type: "move", move: "Premeditate" }, 50, 1, () => 0);
  assert.equal(first.left.team[0].chargeTurnsRemaining, 2);
  const second = resolveShowdownTurn(first, { type: "move", move: "Premeditate" }, 50, 1, () => 0);
  assert.equal(second.left.team[0].chargeTurnsRemaining, 1);
  assert.equal(second.right.team[0].hp, startingHp);
  const third = resolveShowdownTurn(second, { type: "move", move: "Premeditate" }, 50, 1, () => 0);
  assert.equal(third.left.team[0].chargingMove, null);
  assert.ok(third.right.team[0].hp < startingHp);
});

test("a charging Eleon is locked into its charge move until it releases", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Fairy Swarm", "Bulk"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Fairy Swarm" }, 50, 1, () => 0);
  const second = resolveShowdownTurn(first, { type: "move", move: "Bulk" }, 50, 1, () => 0);
  assert.equal(second.left.team[0].stages.defense, 0);
  assert.equal(second.left.team[0].chargingMove, null);
  assert.ok(second.log.some(line => line.includes("unleashed Fairy Swarm")));
});

test("switching cancels a move charge", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Premeditate"] }, cascub], [{ ...scoraptor, learnset: [] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Premeditate" }, 50, 1, () => 0);
  const switched = resolveShowdownTurn(first, { type: "switch", index: 1 }, 50, 1, () => 0);
  assert.equal(switched.left.team[0].chargingMove, null);
  assert.equal(switched.left.team[0].chargeTurnsRemaining, 0);
});


test("Clear Mist resets stat stages on both active Eleons", () => {
  const slowUser = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1 } };
  const fastCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slowUser, moves: ["Clear Mist"] }], [{ eleon: fastCpu, moves: ["Bulk"] }]);
  battle.left.team[0].stages.attack = 2;
  battle.right.team[0].stages.defense = -2;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Clear Mist" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].stages.attack, 0);
  assert.equal(next.right.team[0].stages.defense, 0);
  assert.ok(next.log.some(line => line.includes("reset every active Eleon")));
});

test("Blight clears the opponent's stages without clearing the user's", () => {
  const slowUser = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1 } };
  const fastCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slowUser, moves: ["Blight"] }], [{ eleon: fastCpu, moves: ["Bulk"] }]);
  battle.left.team[0].stages.attack = 2;
  battle.right.team[0].stages.defense = -2;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Blight" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].stages.attack, 2);
  assert.equal(next.right.team[0].stages.defense, 0);
});


test("Cultivate creates Overgrown terrain for five turns", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Cultivate"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Cultivate" }, 50, 1, () => 0);
  assert.equal(next.field.terrain, "Overgrown");
  assert.equal(next.field.turns, 4);
  assert.ok(next.log.some(line => line.includes("changed the battlefield to Overgrown")));
});


test("Concentration raises Accuracy and Allure requires an active ally to redirect attacks", () => {
  const battle = createShowdownBattle([{ eleon: vinuki, moves: ["Concentration", "Allure"] }], [{ eleon: cascub, moves: ["Bulk"] }]);
  const focused = resolveShowdownTurn(battle, { type: "move", move: "Concentration" }, 50, 1, () => 0);
  assert.equal(focused.left.team[0].stages.accuracy, 2);
  const lowered = resolveShowdownTurn(focused, { type: "move", move: "Allure" }, 50, 1, () => 0);
  assert.ok(lowered.log.some(line => line.includes("needs an active ally")));
});


test("priority skills act before a much faster normal attack", () => {
  const slowPlayer = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1 } };
  const fastCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slowPlayer, moves: ["Pixie Prance"] }], [{ eleon: fastCpu, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Pixie Prance" }, 50, 1, () => 0);
  const playerAction = next.log.findIndex(line => line.includes("Vinuki used Pixie Prance"));
  const cpuAction = next.log.findIndex(line => line.includes("Cascub used"));
  assert.ok(playerAction >= 0);
  assert.ok(cpuAction >= 0);
  assert.ok(playerAction < cpuAction);
});

test("Surprise Attack acts before a much faster normal attack", () => {
  const slowPlayer = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1 } };
  const fastCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slowPlayer, moves: ["Surprise Attack"] }], [{ eleon: fastCpu, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Surprise Attack" }, 50, 1, () => 0);
  const playerAction = next.log.findIndex(line => line.includes("Vinuki used Surprise Attack"));
  const cpuAction = next.log.findIndex(line => line.includes("Cascub used"));
  assert.ok(playerAction >= 0);
  assert.ok(cpuAction >= 0);
  assert.ok(playerAction < cpuAction);
});

test("higher priority brackets outrun ordinary priority attacks", () => {
  // Use a type that is not immune to Fairy so this test isolates turn order.
  const slowPlayer = { ...vinuki, types: ["Water"], baseStats: { ...vinuki.baseStats, speed: 1 } };
  const fastCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999 } };
  const battle = createShowdownBattle([{ eleon: slowPlayer, moves: ["Cnidoblast"] }], [{ eleon: fastCpu, moves: ["Pixie Prance"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Cnidoblast" }, 50, 1, () => 0);
  const cpuAction = next.log.findIndex(line => line.includes("Cascub used Pixie Prance"));
  const playerAction = next.log.findIndex(line => line.includes("Vinuki used Cnidoblast"));
  assert.ok(cpuAction >= 0);
  assert.ok(playerAction >= 0);
  assert.ok(cpuAction < playerAction);
});

test("equal-Speed Eleons use a randomized turn-order tie break", () => {
  const sameSpeedPlayer = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 100 } };
  const sameSpeedCpu = { ...cascub, baseStats: { ...cascub.baseStats, speed: 100 } };
  const battle = createShowdownBattle([{ eleon: sameSpeedPlayer, moves: ["Bulk"] }], [{ eleon: sameSpeedCpu, moves: ["Bulk"] }]);
  const leftFirst = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0);
  const rightFirst = resolveShowdownTurn(battle, { type: "move", move: "Bulk" }, 50, 1, () => 0.99);
  assert.ok(leftFirst.log.findIndex(line => line.includes("Vinuki used Bulk")) < leftFirst.log.findIndex(line => line.includes("Cascub used Bulk")));
  assert.ok(rightFirst.log.findIndex(line => line.includes("Cascub used Bulk")) < rightFirst.log.findIndex(line => line.includes("Vinuki used Bulk")));
});

test("every indexed Eleon has a derived six-stat base stat total", () => {
  const statKeys = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
  const starterById = new Map(starterData.eleons.map(eleon => [eleon.id, eleon]));
  assert.equal(eleonIndex.eleons.length, 139);
  for (const indexed of eleonIndex.eleons) {
    const eleon = { ...indexed, ...(starterById.get(indexed.id) ?? {}) };
    assert.ok(statKeys.every(key => Number.isFinite(Number(eleon.baseStats?.[key]))), eleon.name + " has an incomplete stat spread");
    const total = statKeys.reduce((sum, key) => sum + Number(eleon.baseStats[key]), 0);
    assert.equal(Number(eleon.baseStatTotal), total, eleon.name + " has an incorrect BST");
  }
});

test("Showdown-style team text parser reads Eleons, abilities, held items, and moves", () => {
  const parsed = parseShowdownTeamText(["Vinuki @ Floral Prism Talisman", "Ability: Quick Wit", "- Surprise Attack", "- Bulk", "", "Tynooki", "- Guard"].join("\n"));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, "Vinuki");
  assert.equal(parsed[0].item, "Floral Prism Talisman");
  assert.equal(parsed[0].ability, "Quick Wit");
  assert.deepEqual(parsed[0].moves, ["Surprise Attack", "Bulk"]);
  assert.equal(parsed[1].name, "Tynooki");
  assert.deepEqual(parsed[1].moves, ["Guard"]);
});

test("PvP resolves both players' selected moves into one shared turn", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Bulk"] }],
    [{ eleon: cascub, moves: ["Bulk"] }],
    { isPvP: true }
  );
  const next = resolveShowdownPvPTurn(battle, { type: "move", move: "Bulk" }, { type: "move", move: "Bulk" });
  assert.equal(next.turn, 2);
  assert.equal(next.left.team[0].stages.defense, 1);
  assert.equal(next.right.team[0].stages.defense, 1);
  assert.ok(next.log.some(line => line.includes("used Bulk")));
});

test("PvP switching is synchronized and the opposing move targets the new Eleon", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Bulk"] }, { eleon: cascub, moves: ["Bulk"] }],
    [{ eleon: scoraptor, moves: ["Surprise Attack"] }],
    { isPvP: true }
  );
  const next = resolveShowdownPvPTurn(battle, { type: "switch", index: 1 }, { type: "move", move: "Surprise Attack" }, 50, null, () => 0.5);
  assert.equal(getActiveMember(next.left).name, "Cascub");
  assert.ok(next.left.team[1].hp < next.left.team[1].maxHp);
  assert.equal(next.turn, 2);
});

test("PvP allows either player to make a voluntary switch, including simultaneous switches", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Bulk"] }, { eleon: cascub, moves: ["Bulk"] }],
    [{ eleon: scoraptor, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  const bothSwitch = resolveShowdownPvPTurn(
    battle,
    { type: "switch", index: 1 },
    { type: "switch", index: 1 },
    50, null, () => 0.5
  );
  assert.equal(bothSwitch.left.activeIndex, 1);
  assert.equal(bothSwitch.right.activeIndex, 1);
  assert.equal(getActiveMember(bothSwitch.left).name, "Cascub");
  assert.equal(getActiveMember(bothSwitch.right).name, "Vinuki");
  assert.deepEqual(
    bothSwitch.actionSnapshots.filter(snapshot => snapshot.kind === "switch").map(snapshot => snapshot.side),
    ["left", "right"]
  );
  assert.equal(bothSwitch.turn, 2);

  const rightOnlySwitch = resolveShowdownPvPTurn(
    battle,
    { type: "move", move: "Bulk" },
    { type: "switch", index: 1 },
    50, null, () => 0.5
  );
  assert.equal(rightOnlySwitch.right.activeIndex, 1);
  assert.equal(getActiveMember(rightOnlySwitch.right).name, "Vinuki");
  assert.ok(rightOnlySwitch.actionSnapshots.some(snapshot => snapshot.kind === "switch" && snapshot.side === "right"));
});

test("PvP forced replacement is a separate phase and does not let the opponent attack the new Eleon", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, attack: 999, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: attacker, moves: ["Aerial Impact"] }, { eleon: reserve, moves: ["Bulk"] }],
    [{ eleon: defender, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.needsSwitch = true;
  battle.left.team[0].hp = 0;
  const opponentPp = battle.right.team[0].moves.find(move => move.name === "Bulk").pp;
  const replacement = resolveShowdownPvPTurn(
    battle,
    { type: "switch", index: 1 },
    { type: "wait" },
    50, 1, () => 0.5
  );
  assert.equal(replacement.left.activeIndex, 1);
  assert.equal(replacement.right.team[0].hp, battle.right.team[0].hp);
  assert.equal(replacement.right.team[0].moves.find(move => move.name === "Bulk").pp, opponentPp);
  assert.equal(replacement.turn, battle.turn + 1);
  assert.deepEqual(replacement.actionSnapshots.map(snapshot => snapshot.kind), ["switch"]);
  assert.equal(replacement.log.some(line => line.includes(" used Bulk!")), false);
});

test("PvP resolves simultaneous forced replacements without consuming moves", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Bulk"] }, { eleon: cascub, moves: ["Bulk"] }],
    [{ eleon: scoraptor, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.left.team[0].hp = 0;
  battle.right.team[0].hp = 0;
  battle.needsSwitch = true;
  battle.needsSwitchRight = true;
  const leftPp = battle.left.team[1].moves.find(move => move.name === "Bulk").pp;
  const rightPp = battle.right.team[1].moves.find(move => move.name === "Bulk").pp;
  const next = resolveShowdownPvPTurn(
    battle,
    { type: "switch", index: 1 },
    { type: "switch", index: 1 },
    50, null, () => 0.5
  );
  assert.equal(next.left.activeIndex, 1);
  assert.equal(next.right.activeIndex, 1);
  assert.equal(next.needsSwitch, false);
  assert.equal(next.needsSwitchRight, false);
  assert.equal(next.left.team[1].moves.find(move => move.name === "Bulk").pp, leftPp);
  assert.equal(next.right.team[1].moves.find(move => move.name === "Bulk").pp, rightPp);
  assert.deepEqual(next.actionSnapshots.map(snapshot => snapshot.kind), ["switch", "switch"]);
});

test("PvP keeps the knocked-out active Eleon on the field until its owner chooses a replacement", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, attack: 999, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: attacker, moves: ["Aerial Impact"] }],
    [{ eleon: defender, moves: ["Bulk"] }, { eleon: reserve, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.right.team[0].hp = 1;
  const knockedOut = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Aerial Impact" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(knockedOut.right.activeIndex, 0);
  assert.equal(knockedOut.right.team[0].hp, 0);
  assert.equal(knockedOut.needsSwitchRight, true);
  assert.ok(knockedOut.actionSnapshots.some(snapshot => snapshot.kind === "move" && snapshot.state.right.activeIndex === 0 && snapshot.state.right.team[0].hp === 0));

  // Forced replacements must remain legal even when the defeated active
  // still carries switch-blocking statuses or the field is in Deadlock.
  knockedOut.deadlockTurns = 3;
  knockedOut.right.team[0].cannotSwitch = true;
  knockedOut.right.team[0].bindTurns = 2;
  knockedOut.right.team[0].soulBoundBy = "left";
  const chosen = resolveShowdownPvPTurn(
    knockedOut, { type: "wait" }, { type: "switch", index: 1 }, 50, 1, () => 0.5
  );
  assert.equal(chosen.right.activeIndex, 1);
  assert.equal(chosen.needsSwitchRight, false);
  assert.ok(chosen.actionSnapshots.some(snapshot =>
    snapshot.kind === "switch" && snapshot.side === "right" &&
    snapshot.targetName === reserve.name &&
    snapshot.beforeState.right.activeIndex === 0 &&
    snapshot.state.right.activeIndex === 1
  ));
});



test("Bully lowers the opposing Eleon's Defense and Magic Defense, not the user's", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Bully"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Bully" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].stages.defense, 0);
  assert.equal(next.left.team[0].stages.magicDefense, 0);
  assert.equal(next.right.team[0].stages.defense, -1);
  assert.equal(next.right.team[0].stages.magicDefense, -1);
});

test("All Out raises the user's offenses and lowers the user's defenses", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["All Out"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "All Out" }, 50, 1, () => 0);
  assert.equal(next.left.team[0].stages.attack, 2);
  assert.equal(next.left.team[0].stages.magicAttack, 2);
  assert.equal(next.left.team[0].stages.defense, -1);
  assert.equal(next.left.team[0].stages.magicDefense, -1);
  assert.equal(next.right.team[0].stages.defense, 0);
});


test("Floral Hex can apply its documented Leech Seed effect", () => {
  const floralMoves = mechanicsLearnset.map(move => move.name === "Floral Hex" ? { ...move, accuracy: 100 } : move);
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: floralMoves };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Floral Hex"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Floral Hex" }, 50, 1, () => 0.99);
  assert.equal(next.right.team[0].leechSeededBy, "left");
});


test("Scarlet Vow also defeats the attacker if its user is knocked out before its next skill", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const powerful = { ...cascub, baseStats: { ...cascub.baseStats, attack: 9999, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle([{ eleon: fast, moves: ["Scarlet Vow"] }], [{ eleon: powerful, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Scarlet Vow" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].hp, 0);
  assert.equal(next.right.team[0].hp, 0);
  assert.ok(next.log.some(line => line.includes("Scarlet Vow")));
});


test("guaranteed poison, paralysis, and panic descriptions map to the correct ailments", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1000, hp: 5000 } };
  for (const [move, expected] of [["Envenomate", "Envenomate"], ["Static Shock", "Stun"], ["Unease", "Panic"]]) {
    const battle = createShowdownBattle([{ eleon: attacker, moves: [move] }], [{ eleon: defender, moves: [] }]);
    const next = resolveShowdownTurn(battle, { type: "move", move }, 50, 1, () => 0.5);
    assert.equal(next.right.team[0].status, expected, move + ": " + next.log.join(" | "));
  }
});


test("Bellow, Raise Spirits, and Fairy Ring apply their documented stat changes", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  for (const [move, verify] of [
    ["Bellow", next => assert.equal(next.right.team[0].stages.attack, -1)],
    ["Raise Spirits", next => { assert.equal(next.left.team[0].stages.attack, 1); assert.equal(next.left.team[0].stages.magicAttack, 1); }],
    ["Fairy Ring", next => assert.equal(next.right.team[0].stages.accuracy, -1)]
  ]) {
    const battle = createShowdownBattle([{ eleon: attacker, moves: [move] }], [{ eleon: defender, moves: [] }]);
    const next = resolveShowdownTurn(battle, { type: "move", move }, 50, 1, () => 0.5);
    verify(next);
  }
});


test("Mind Meld reveals the opposing Eleon's active passive", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Mind Meld"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Mind Meld" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].passive, "Drench");
  assert.equal(next.right.team[0].passive, "Grow");
  assert.ok(next.log.some(line => line.includes("swapped passives")));
});


test("Envenomate damage starts at 1/16 max HP and increases by 1/16 each turn", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Envenomate", "Bulk"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Envenomate" }, 50, 1, () => 0.5);
  assert.equal(first.right.team[0].status, "Envenomate");
  const firstDamage = battle.right.team[0].maxHp - first.right.team[0].hp;
  const second = resolveShowdownTurn(first, { type: "move", move: "Bulk" }, 50, 1, () => 0.5);
  const secondDamage = first.right.team[0].hp - second.right.team[0].hp;
  assert.equal(firstDamage, Math.floor(battle.right.team[0].maxHp / 16), first.log.join(" | "));
  assert.equal(secondDamage, Math.floor(battle.right.team[0].maxHp / 8), second.log.join(" | "));
});

test("Lethal Dosage doubles its power against Poisoned and Envenomated targets", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const damageFor = status => {
    const battle = createShowdownBattle([{ eleon: attacker, moves: ["Lethal Dosage"] }], [{ eleon: defender, moves: [] }]);
    battle.right.team[0].status = status;
    const next = resolveShowdownTurn(battle, { type: "move", move: "Lethal Dosage" }, 50, 1, () => 0.5);
    const line = next.log.find(entry => entry.includes("used Lethal Dosage!"));
    return Number(line.match(/(\d+) damage/)?.[1]);
  };
  const normal = damageFor(null);
  const poisoned = damageFor("Poison");
  const envenomated = damageFor("Envenomate");
  assert.ok(poisoned > normal * 1.5);
  assert.equal(envenomated, poisoned);
});

test("two layers of Poison Shards Envenomate grounded Eleons entering the field", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const active = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Poison Shards", "Bulk"] }], [{ eleon: active, moves: [] }, { eleon: reserve, moves: [] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Poison Shards" }, 50, 1, () => 0.5);
  const second = resolveShowdownTurn(first, { type: "move", move: "Poison Shards" }, 50, 1, () => 0.5);
  assert.equal(second.hazards.right.poisonShardsLayers, 2);
  const switched = resolveShowdownPvPTurn(second, { type: "move", move: "Bulk" }, { type: "switch", index: 1 }, 50, 1, () => 0.5);
  assert.equal(switched.right.team[1].status, "Envenomate");
});


test("Down Coat lowers the opponent's Speed by two tiers", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Down Coat"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Down Coat" }, 50, 1, () => 0.5);
  assert.equal(next.right.team[0].stages.speed, -2);
});

test("Clear Landing heals half max HP and lets an Air target be hit by Earth skills for that turn", () => {
  const airborne = { ...vinuki, types: ["Air"], baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const earthAttacker = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: airborne, moves: ["Clear Landing"] }], [{ eleon: earthAttacker, moves: ["Tremor"] }]);
  battle.left.team[0].hp = Math.floor(battle.left.team[0].maxHp / 2);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Clear Landing" }, 50, 1, () => 0.5);
  assert.ok(next.left.team[0].hp < next.left.team[0].maxHp);
  assert.ok(next.log.some(line => line.includes("vulnerable to Earth skills")));
  assert.ok(next.log.some(line => line.includes("1× effectiveness")));
});

test("Halve Life cuts the target's remaining HP in half", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Halve Life"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Halve Life" }, 50, 1, () => 0.5);
  assert.equal(next.right.team[0].hp, Math.ceil(battle.right.team[0].maxHp / 2));
});

test("Final Hope fully restores the ally that replaces its user", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const enemy = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Final Hope"] }, { eleon: reserve, moves: ["Bulk"] }], [{ eleon: enemy, moves: ["Bulk"] }]);
  battle.left.team[1].hp = 1000;
  battle.left.team[1].status = "Poison";
  const first = resolveShowdownTurn(battle, { type: "move", move: "Final Hope" }, 50, 1, () => 0.5);
  assert.equal(first.left.team[0].hp, 0);
  assert.equal(first.needsSwitch, true);
  const next = resolveShowdownTurn(first, { type: "switch", index: 1 }, 50, 1, () => 0.5);
  assert.equal(next.left.team[1].hp, next.left.team[1].maxHp);
  assert.equal(next.left.team[1].status, null);
  assert.equal(next.left.finalHopePending, false);
});

test("Memento Mori faints its user and lowers the target's Attack stats by two tiers", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Memento Mori"] }], [{ eleon: defender, moves: [] }]);
  const next = resolveShowdownTurn(battle, { type: "move", move: "Memento Mori" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].hp, 0);
  assert.equal(next.right.team[0].stages.attack, -2);
  assert.equal(next.right.team[0].stages.magicAttack, -2);
});

test("Maintenance restores 1/16 max HP each turn and ends when its user switches out", () => {
  const user = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const enemy = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: user, moves: ["Maintenance"] }, { eleon: reserve, moves: ["Bulk"] }], [{ eleon: enemy, moves: ["Bulk"] }]);
  battle.left.team[0].hp = 2500;
  const first = resolveShowdownTurn(battle, { type: "move", move: "Maintenance" }, 50, 1, () => 0.5);
  assert.equal(first.left.team[0].hp, 2500 + Math.floor(battle.left.team[0].maxHp / 16));
  assert.equal(first.left.team[0].maintenanceActive, true);
  const next = resolveShowdownTurn(first, { type: "switch", index: 1 }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].maintenanceActive, false);
});

test("Splash About raises Magic Defense and doubles the next Water skill", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Splash About", "Water Ball"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Splash About" }, 50, 1, () => 0.5);
  assert.equal(first.left.team[0].stages.magicDefense, 1);
  assert.equal(first.left.team[0].nextWaterPowerBoost, 2);
  const next = resolveShowdownTurn(first, { type: "move", move: "Water Ball" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].nextWaterPowerBoost, 1, next.log.join(" | "));
});

test("Starlight heals one quarter of current HP and cures status", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Starlight"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  battle.left.team[0].hp = 2000;
  battle.left.team[0].status = "Poison";
  const next = resolveShowdownTurn(battle, { type: "move", move: "Starlight" }, 50, 1, () => 0.5);
  assert.equal(next.left.team[0].hp, 2500);
  assert.equal(next.left.team[0].status, null);
});

test("Telepathy copies the target's stat stages", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: [] };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Telepathy"] }], [{ eleon: defender, moves: [] }]);
  battle.right.team[0].stages = { attack: 2, defense: -1, magicAttack: 1, magicDefense: 0, speed: 1, accuracy: -1 };
  const next = resolveShowdownTurn(battle, { type: "move", move: "Telepathy" }, 50, 1, () => 0.5);
  assert.deepEqual(next.left.team[0].stages, next.right.team[0].stages);
});

test("Lay Waste creates Rocky terrain and Level Terrain clears field conditions and hazards", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Lay Waste", "Level Terrain"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Lay Waste" }, 50, 1, () => 0.5);
  assert.equal(first.field.terrain, "Rocky");
  first.hazards.left.caltrops = 2;
  first.hazards.right.poisonShards = true;
  first.hazards.right.poisonShardsLayers = 2;
  const next = resolveShowdownTurn(first, { type: "move", move: "Level Terrain" }, 50, 1, () => 0.5);
  assert.equal(next.field.terrain, null);
  assert.equal(next.hazards.left.caltrops, 0);
  assert.equal(next.hazards.right.poisonShards, false);
  assert.equal(next.hazards.right.poisonShardsLayers, undefined);
});


test("Deadlock blocks switching and stat changes until Level Terrain clears it", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...cascub, baseStats: { ...cascub.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...scoraptor, baseStats: { ...scoraptor.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle([{ eleon: attacker, moves: ["Deadlock", "Level Terrain"] }, { eleon: reserve, moves: ["Bulk"] }], [{ eleon: defender, moves: ["Bulk"] }]);
  const first = resolveShowdownTurn(battle, { type: "move", move: "Deadlock" }, 50, 1, () => 0.5);
  assert.equal(first.deadlockTurns, 4);
  assert.equal(first.right.team[0].stages.defense, 0);
  const blocked = resolveShowdownTurn(first, { type: "switch", index: 1 }, 50, 1, () => 0.5);
  assert.equal(blocked.left.activeIndex, 0);
  assert.ok(blocked.log.some(line => line.includes("Deadlock prevents switching")));
  const cleared = resolveShowdownTurn(first, { type: "move", move: "Level Terrain" }, 50, 1, () => 0.5);
  assert.equal(cleared.deadlockTurns, 0);
});


test("PvP pivot moves request the player's chosen replacement and preserve the opponent's pending move", () => {
  const pivotUser = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: pivotUser, moves: ["Round Trip"] }, { eleon: reserve, moves: ["Bulk"] }],
    [{ eleon: target, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  const opponentHp = battle.right.team[0].hp;
  const waiting = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Round Trip" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(waiting.left.activeIndex, 0, "pivot must not auto-select a bench Eleon");
  assert.equal(waiting.needsSwitch, true);
  assert.equal(waiting.pivotPending.side, "left");
  assert.equal(waiting.pendingPivotAction.side, "right", "the opponent's submitted move must be preserved");
  assert.equal(waiting.right.team[0].moves.find(move => move.name === "Bulk").pp, battle.right.team[0].moves.find(move => move.name === "Bulk").pp);

  const switched = resolveShowdownPvPTurn(
    waiting, { type: "switch", index: 1 }, { type: "wait" }, 50, 1, () => 0.5
  );
  assert.equal(switched.left.activeIndex, 1, "the player-selected Eleon must enter");
  assert.ok(switched.right.team[0].hp < opponentHp, "the opponent's stored move must resolve against the new Eleon");
  assert.equal(switched.pendingPivotAction, undefined);
  assert.equal(switched.pivotPending, undefined);
});

test("PvP pivot moves still offer a replacement when they knock out the target", () => {
  const pivotUser = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: pivotUser, moves: ["Round Trip"] }, { eleon: reserve, moves: ["Bulk"] }],
    [{ eleon: target, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.right.team[0].hp = 1;
  const knockedOut = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Round Trip" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(knockedOut.right.team[0].hp, 0);
  assert.equal(knockedOut.needsSwitchRight, true);
  assert.equal(knockedOut.needsSwitch, true);
  assert.equal(knockedOut.pivotPending.side, "left");
  assert.equal(knockedOut.pendingPivotAction, undefined, "a fainted opponent's move must not be carried forward");
});

test("a fainted active Eleon does not get a move snapshot or attack callout", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: attacker, moves: ["Nature Beam"] }],
    [{ eleon: defender, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.left.team[0].hp = 0;
  const resolved = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Nature Beam" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(resolved.left.team[0].hp, 0);
  assert.deepEqual(resolved.actionSnapshots, []);
});

test("a slower Eleon knocked out before acting does not receive an attack snapshot", () => {
  const attacker = { ...vinuki, baseStats: { ...vinuki.baseStats, attack: 999, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const defender = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: attacker, moves: ["Aerial Impact"] }],
    [{ eleon: defender, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.right.team[0].hp = 1;
  const resolved = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Aerial Impact" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(resolved.right.team[0].hp, 0);
  assert.deepEqual(resolved.actionSnapshots.map(snapshot => snapshot.moveName), ["Aerial Impact"]);
});

test("server-resolved PvP turns are deterministic for the same state, actions, and seed", () => {
  const battle = createShowdownBattle(
    [{ eleon: vinuki, moves: ["Nature Beam"] }],
    [{ eleon: cascub, moves: ["Mini Fireball"] }],
    { isPvP: true }
  );
  assert.equal(battle.isPvP, true, "online battle state must preserve PvP mode");
  const seeded = seed => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const first = resolveShowdownPvPTurn(
    structuredClone(battle),
    { type: "move", move: "Nature Beam" },
    { type: "move", move: "Mini Fireball" },
    50, null, seeded(20261229)
  );
  const second = resolveShowdownPvPTurn(
    structuredClone(battle),
    { type: "move", move: "Nature Beam" },
    { type: "move", move: "Mini Fireball" },
    50, null, seeded(20261229)
  );
  assert.deepEqual(first, second);
});

test("Level 50 battles calculate stats from customizable IVs with a default of 31", () => {
  const defaultBattle = createShowdownBattle([{ eleon: vinuki, moves: [] }], [{ eleon: cascub, moves: [] }]);
  const expectedHp = Math.floor((2 * Number(vinuki.baseStats.hp) + 31) * 0.5) + 60;
  const expectedAttack = Math.floor((Math.floor((2 * Number(vinuki.baseStats.attack) + 31) * 0.5) + 5));
  assert.deepEqual(defaultBattle.left.team[0].ivs, { hp: 31, attack: 31, defense: 31, magicAttack: 31, magicDefense: 31, speed: 31 });
  assert.equal(defaultBattle.left.team[0].maxHp, expectedHp);
  assert.equal(defaultBattle.left.team[0].stats.attack, expectedAttack);
  const custom = createShowdownBattle([{ eleon: vinuki, ivs: { hp: 0, attack: 0, defense: 31, magicAttack: 31, magicDefense: 31, speed: 31 }, moves: [] }], [{ eleon: cascub, moves: [] }]);
  assert.ok(custom.left.team[0].maxHp < defaultBattle.left.team[0].maxHp);
  assert.ok(custom.left.team[0].stats.attack < defaultBattle.left.team[0].stats.attack);
});


test("PvP pivot resolution completes shared end-of-turn cleanup and advances field duration", () => {
  const pivotUser = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 }, learnset: mechanicsLearnset };
  const target = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 }, learnset: mechanicsLearnset };
  const reserve = { ...scoraptor, baseStats: { ...scoraptor.baseStats, hp: 5000 }, learnset: mechanicsLearnset };
  const battle = createShowdownBattle(
    [{ eleon: pivotUser, moves: ["Round Trip"] }, { eleon: reserve, moves: ["Bulk"] }],
    [{ eleon: target, moves: ["Bulk"] }, { eleon: vinuki, moves: ["Bulk"] }],
    { isPvP: true }
  );
  battle.field = { terrain: "Rocky", turns: 2 };
  const waiting = resolveShowdownPvPTurn(
    battle, { type: "move", move: "Round Trip" }, { type: "move", move: "Bulk" }, 50, 1, () => 0.5
  );
  assert.equal(waiting.field.turns, 2, "the turn remains paused while the pivoting player chooses a replacement");
  const switched = resolveShowdownPvPTurn(
    waiting, { type: "switch", index: 1 }, { type: "wait" }, 50, 1, () => 0.5
  );
  assert.equal(switched.field.turns, 1, "the deferred opponent action completes the turn and advances terrain duration");
});


test("entry hazard type immunities: Air avoids Caltrops and Air/Poison avoid Poison Shards", () => {
  for (const [types, shouldTakeCaltrops, shouldGetPoisoned] of [
    [["Air"], false, false],
    [["Poison"], true, false],
    [["Flora"], true, true],
    [["Metal"], true, true]
  ]) {
    const entrant = { ...cascub, types };
    const battle = createShowdownBattle([cascub, entrant], [vinuki]);
    battle.hazards.left = { caltrops: 1, poisonShards: true, poisonShardsLayers: 2, toxicMist: false, tripwire: true, windBarrier: false };
    // Treat this as a forced replacement so the CPU does not attack after the switch;
    // the assertion should measure entry-hazard effects only.
    battle.needsSwitch = true;
    const before = battle.left.team[1].hp;
    const nextState = resolveShowdownTurn(battle, { type: "switch", index: 1 }, 50, 1, () => 0.5);
    assert.equal(nextState.left.team[1].hp < before, shouldTakeCaltrops, "Caltrops immunity should follow type");
    assert.equal(nextState.left.team[1].status === "Envenomate", shouldGetPoisoned, "Poison Shards immunity should follow type");
    assert.equal(nextState.left.team[1].stages.speed, -1, "Tripwire should still affect every type");
  }
});

test("Magic Rebound reflects entry hazards onto the hazard user's side", () => {
  for (const moveName of ["Caltrops", "Tripwire", "Poison Shards", "Toxic Mist"]) {
    const reflector = { ...cascub, passive: "Magic Rebound" };
    const battle = createShowdownBattle([{ eleon: vinuki, moves: [moveName] }], [reflector]);
    const next = resolveShowdownTurn(battle, { type: "move", move: moveName }, 50, 1, () => 0.5);
    const key = moveName === "Caltrops" ? "caltrops" : moveName === "Tripwire" ? "tripwire" : moveName === "Poison Shards" ? "poisonShards" : "toxicMist";
    assert.ok(next.hazards.left[key], moveName + " should be reflected to the user's side");
    assert.equal(next.hazards.right.caltrops, 0);
    assert.equal(next.hazards.right.poisonShards, false);
    assert.equal(next.hazards.right.tripwire, false);
    assert.equal(next.hazards.right.toxicMist, false);
    assert.ok(next.log.some(line => line.includes("Magic Rebound sent " + moveName)));
  }
});

test("Magic Mirror reflects incoming Status moves, including entry hazards", () => {
  const caster = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999 } };
  const reflector = { ...cascub };
  const battle = createShowdownBattle([{ eleon: caster, moves: ["Caltrops"] }], [reflector]);
  battle.right.team[0].magicMirrorTurns = 1;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Caltrops" }, 50, 1, () => 0.5);
  assert.ok(next.hazards.left.caltrops > 0, "Caltrops should bounce to the move user's side");
  assert.equal(next.hazards.right.caltrops, 0, "Caltrops must not be placed on the reflector's side");
  assert.ok(next.log.some(line => line.includes("Magic Mirror sent Caltrops back")));
});


test("Goading locks the target into its previous move and makes a different move fail", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 999, hp: 5000 } };
  const slow = { ...cascub, baseStats: { ...cascub.baseStats, speed: 1, hp: 5000 } };
  const battle = createShowdownBattle(
    [{ eleon: fast, moves: ["Goading"] }],
    [{ eleon: slow, moves: ["Bulk"] }]
  );
  const target = battle.right.team[0];
  target.lastMove = "Tackle";
  target.lastMoveTurn = 0;
  const next = resolveShowdownTurn(battle, { type: "move", move: "Goading" }, 50, 0.92, () => 0);
  assert.equal(next.right.team[0].goadedMove, "Tackle");
  assert.equal(next.right.team[0].goadingTurns, 2);
  assert.ok(next.log.some(line => line.includes("Bulk failed")));
  assert.equal(next.right.team[0].moves.find(move => move.name === "Bulk").pp, battle.right.team[0].moves.find(move => move.name === "Bulk").pp);
});

test("Goading fails if the target already used a move during that turn", () => {
  const fast = { ...vinuki, baseStats: { ...vinuki.baseStats, speed: 1, hp: 5000 } };
  const slow = { ...cascub, baseStats: { ...cascub.baseStats, speed: 999, hp: 5000 } };
  const battle = createShowdownBattle(
    [{ eleon: fast, moves: ["Goading"] }],
    [{ eleon: slow, moves: ["Tackle"] }]
  );
  const next = resolveShowdownTurn(battle, { type: "move", move: "Goading" }, 50, 0.92, () => 0);
  assert.equal(next.right.team[0].goadingTurns ?? 0, 0);
  assert.ok(next.log.some(line => line.includes("Goading failed")));
});
