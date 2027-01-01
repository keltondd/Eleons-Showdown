import { resolveSimpleTurn } from "./eleonDamage.js";
import starterData from "../data/eleons.json" with { type: "json" };
import heldItemCatalog from "../data/items.json" with { type: "json" };
import { typeEffectiveness } from "../data/typeChart.js";
import { getNatureMultiplier } from "../data/natures.js";

const IV_KEYS = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
function normalizeIvs(value) {
  return Object.fromEntries(IV_KEYS.map(key => [key, Math.max(0, Math.min(31, Math.floor(Number(value?.[key] ?? 31) || 0)))]));
}
function normalizeTrainingPoints(value) {
  const result = {};
  let remaining = 60;
  for (const key of IV_KEYS) {
    const requested = Math.max(0, Math.min(28, Math.floor(Number(value?.[key] ?? 0) || 0)));
    result[key] = Math.min(requested, remaining);
    remaining -= result[key];
  }
  return result;
}
function calculateLevel50Stats(eleon, ivs, trainingPoints) {
  const stats = {};
  for (const key of IV_KEYS) {
    const base = Number(eleon.baseStats[key]) || 1;
    const core = Math.floor((2 * base + ivs[key]) * 50 / 100);
    const baseStat = key === "hp" ? core + 50 + 10 : Math.floor((core + 5) * getNatureMultiplier(eleon.nature || "Steady", key));
    stats[key] = baseStat + trainingPoints[key];
  }
  return stats;
}



function makeMember(entry) {
  const eleon = entry?.eleon ?? entry;
  if (!eleon?.baseStats || !Array.isArray(eleon.learnset)) return null;
  const chosen = Array.isArray(entry?.moves) ? entry.moves.filter(Boolean) : [];
  const ivs = normalizeIvs(entry?.ivs ?? eleon.ivs);
  const trainingPoints = normalizeTrainingPoints(entry?.trainingPoints ?? eleon.trainingPoints);
  const stats = calculateLevel50Stats(eleon, ivs, trainingPoints);
  // A set may only contain moves in this Eleon's own recorded learnset.
  // Resolve names case-insensitively so older saved teams do not silently lose moves.
  const legalLearnset = eleon.learnset.filter(move => move && typeof move.name === "string");
  const resolved = chosen.map(name => legalLearnset.find(move => move.name.trim().toLowerCase() === String(name).trim().toLowerCase()));
  const missingMoves = chosen.filter((name, index) => !resolved[index]).map(String);
  const learned = chosen.length
    ? resolved.filter(Boolean)
    : legalLearnset.filter(move => Number(move.power) > 0).slice(0, 4);
  return {
    eleon,
    name: eleon.name,
    level: 50,
    ivs,
    trainingPoints,
    stats,
    missingMoves,
    passive: eleon.passive ?? "",
    hiddenPassive: eleon.hiddenPassive ?? "",
    heldItem: eleon.heldItem || "",
    itemConsumed: false,
    sureHit: false,
    shadowStepAvailable: true,
    moveUseCounts: {},
    statusProtectedTurns: 0,
    shieldTurns: 0,
    magicShieldTurns: 0,
    thermalShieldTurns: 0,
    hp: stats.hp,
    maxHp: stats.hp,
    status: null,
    statusTurns: 0,
    tauntTurns: 0,
    goadedMove: null,
    goadingTurns: 0,
    lastMoveTurn: null,
    stages: { attack: 0, defense: 0, magicAttack: 0, magicDefense: 0, speed: 0, accuracy: 0 },
    moves: learned.slice(0, 4).map(move => ({ ...move, pp: Number(move.uses) > 0 ? Number(move.uses) : 20, maxPp: Number(move.uses) > 0 ? Number(move.uses) : 20 }))
  };
}


function restoreMemberPp(member) {
  for (const move of member?.moves ?? []) move.pp = move.maxPp;
}

function consumeHeldItem(state, member, reason) {
  if (!member?.heldItem || member.itemConsumed) return null;
  const item = member.heldItem;
  member.heldItem = "";
  member.itemConsumed = true;
  if (member.passive === "Emergency Rations" && !member.emergencyRationsUsed) {
    member.emergencyRationsUsed = true;
    member.emergencyRestoreItem = item;
  }
  state.log.push(member.name + " consumed " + item + (reason ? " (" + reason + ")!" : "!"));
  return item;
}

function transferConsumableHeldItem(state, actor, target, moveName, rng) {
  const itemName = target?.heldItem;
  if (!itemName) {
    state.log.push(moveName + " found no held item to consume!");
    return;
  }
  const item = heldItemCatalog.items?.find(entry => entry.name === itemName);
  if (!item || item.category !== "wild") {
    state.log.push(itemName + " cannot be consumed by " + moveName + "!");
    return;
  }
  target.heldItem = "";
  target.itemConsumed = false;
  if (actor.heldItem && !actor.itemConsumed) {
    state.log.push(target.name + "'s " + itemName + " was destroyed because " + actor.name + " already holds an item.");
    return;
  }
  actor.heldItem = itemName;
  actor.itemConsumed = false;
  state.log.push(actor.name + " took " + itemName + " from " + target.name + " and gained its held-item effect!");
  triggerThresholdItem(state, actor, rng);
}

function itemActive(member, name) {
  return member?.heldItem === name && !member.itemConsumed;
}

function applyEntryHazards(state, side, member) {
  const hazards = state.hazards?.[side];
  if (!hazards || !member || member.hp <= 0) return;
  // Air-type Eleons avoid Caltrops; Air and Poison types resist Poison Shards.
  const types = Array.isArray(member.eleon?.types) ? member.eleon.types : Array.isArray(member.types) ? member.types : [];
  const isAir = types.includes("Air");
  const isPoison = types.includes("Poison");
  if (hazards.caltrops > 0 && !isAir) {
    const damage = Math.max(1, Math.floor(member.maxHp * (hazards.caltrops / 8) * (state.field?.terrain === "Rocky" ? 2 : 1)));
    member.hp = Math.max(0, member.hp - damage);
    state.log.push(member.name + " took " + damage + " damage from Caltrops!");
  } else if (hazards.caltrops > 0 && isAir) {
    state.log.push(member.name + " avoided Caltrops as an Air type!");
  }
  if (hazards.poisonShards && !isAir && !isPoison) {
    const layers = Number(hazards.poisonShardsLayers ?? 1);
    applyAilment(state, member, layers >= 2 ? "Envenomate" : "Poison", "Poison Shards");
  } else if (hazards.poisonShards && (isAir || isPoison)) {
    state.log.push(member.name + " is immune to Poison Shards!");
  } else if (hazards.toxicMist) applyAilment(state, member, "Poison", "Toxic Mist");
  if (hazards.tripwire) applyStatChange(state, member, "Speed", -1, "Tripwire");
}

function applyEntryHazardMove(state, side, move) {
  const sideLabel = side === "left" ? "your" : "the opposing";
  if (move.name === "Caltrops") {
    state.hazards[side].caltrops = Math.min(3, state.hazards[side].caltrops + 1);
    state.log.push("Caltrops were scattered on " + sideLabel + " side!");
    return true;
  }
  if (move.name === "Tripwire") {
    state.hazards[side].tripwire = true;
    state.log.push("Tripwire was placed on " + sideLabel + " side!");
    return true;
  }
  if (move.name === "Poison Shards") {
    const hazards = state.hazards[side];
    const layers = Number(hazards.poisonShardsLayers ?? (hazards.poisonShards ? 1 : 0));
    hazards.poisonShardsLayers = Math.min(2, layers + 1);
    hazards.poisonShards = true;
    state.log.push("Poison Shards were scattered on " + sideLabel + " side (" + hazards.poisonShardsLayers + "/2 layers)!");
    return true;
  }
  if (move.name === "Toxic Mist") {
    state.hazards[side].toxicMist = true;
    state.log.push("A Toxic Mist now covers " + sideLabel + " side!");
    return true;
  }
  return false;
}

function applyHazardRemovalEffects(state, actor, actorSide, move) {
  const effect = String(move.effect ?? "");
  if (/clears? (?:all )?(?:entry )?hazards|removes? (?:all )?(?:entry )?hazards/i.test(effect)) {
    const hazards = state.hazards[actorSide];
    hazards.caltrops = 0;
    hazards.poisonShards = false;
    delete hazards.poisonShardsLayers;
    hazards.toxicMist = false;
    hazards.tripwire = false;
    // Keep the hazard state shape stable while preserving an active Wind Barrier.
    hazards.windBarrier ??= false;
    state.log.push(actor.name + " cleared all entry hazards from its side!");
  }
  if (/frees? (?:the user|allies|the user's side).*binding/i.test(effect) || ["Blow Away", "Dispose"].includes(move.name)) {
    for (const member of state[actorSide].team) {
      member.bindTurns = 0;
      member.bindSource = null;
      member.soulBoundBy = null;
      member.leechSeededBy = null;
    }
    state.log.push(actor.name + " freed its side from binding and draining effects!");
  }
}

function forceSwitchSide(state, side, source) {
  const active = state[side].team[state[side].activeIndex];
  const replacement = nextAlive(state[side].team, state[side].activeIndex);
  if (replacement < 0) return false;
  if (state.deadlockTurns > 0 && active?.hp > 0) { state.log.push("Deadlock prevents switching!"); return false; }
  if (active?.cannotSwitch || active?.bindTurns > 0 || active?.soulBoundBy) { state.log.push(active.name + " cannot switch out!"); return false; }
  if (active) { active.chargingMove = null; active.chargeTurnsRemaining = 0; active.maintenanceActive = false; }
  if (side === "left" && !state.isPvP) {
    state.needsSwitch = true;
    state.log.push(active.name + " was forced to switch by " + source + "!");
  } else {
    state[side].activeIndex = replacement;
    state.log.push(active.name + " was forced out by " + source + "! " + state[side].team[replacement].name + " entered.");
    applyEntryHazards(state, side, state[side].team[replacement]);
    activateEntryPassive(state, state[side].team[replacement]);
  }
  return true;
}

function requestPivotSwitch(state, side, source) {
  const active = state[side].team[state[side].activeIndex];
  const replacement = nextAlive(state[side].team, state[side].activeIndex);
  if (replacement < 0 || !active || active.hp <= 0) return false;
  if (state.deadlockTurns > 0 || active.cannotSwitch || active.bindTurns > 0 || active.soulBoundBy) {
    state.log.push(active.name + " could not pivot out because switching is blocked!");
    return false;
  }
  active.chargingMove = null;
  active.chargeTurnsRemaining = 0;
  active.maintenanceActive = false;
  if (side === "left") state.needsSwitch = true;
  else state.needsSwitchRight = true;
  state.pivotPending = { side, source };
  state.log.push(active.name + " used " + source + " and is ready to pivot out!");
  return true;
}

function alive(team) {
  return team.some(member => member.hp > 0);
}

function nextAlive(team, currentIndex) {
  return team.findIndex((member, index) => index !== currentIndex && member.hp > 0);
}

export function createShowdownBattle(playerTeam = [starterData.eleons[0]], enemyTeam = [starterData.eleons.find(e => e.name === "Scoraptor")], options = {}) {
  const left = (Array.isArray(playerTeam) ? playerTeam : [playerTeam]).map(makeMember).filter(Boolean);
  const right = (Array.isArray(enemyTeam) ? enemyTeam : [enemyTeam]).map(makeMember).filter(Boolean);
  if (!left.length || !right.length) throw new TypeError("Both battle teams need at least one Eleon with base stats and a learnset.");
  const moveWarnings = [...left, ...right]
    .filter(member => member.missingMoves?.length)
    .map(member => member.name + " could not load saved move(s): " + member.missingMoves.join(", "));
  const battle = {
    left: { team: left, activeIndex: 0 },
    right: { team: right, activeIndex: 0 },
    turn: 1,
    aiDifficulty: ["easy", "standard", "expert"].includes(options.aiDifficulty) ? options.aiDifficulty : "standard",
    finished: false,
    isPvP: Boolean(options.isPvP),
    needsSwitch: false,
    field: { terrain: null, turns: 0 },
    hazards: { left: { caltrops: 0, poisonShards: false, toxicMist: false, tripwire: false, windBarrier: false }, right: { caltrops: 0, poisonShards: false, toxicMist: false, tripwire: false, windBarrier: false } },
    log: [`Battle started! ${left.length} vs ${right.length}. ${left[0].name} entered the battle!`, `The opposing ${right[0].name} appeared!`, ...moveWarnings]
  };
  activateEntryPassive(battle, left[0], true);
  activateEntryPassive(battle, right[0], true);
  return battle;
}


function activateEntryPassive(state, member, initial = false) {
  const passive = member?.passive;
  const terrain = passive === "Flowerfall" ? "Overgrown" : passive === "Rainfall" ? "Flooded" : passive === "Ashfall" ? "Burning" : passive === "Snowfall" ? "Icy" : null;
  if (member) member.feintAvailableTurn = state.turn + (initial ? 0 : 1);
  const side = state.left.team.includes(member) ? "left" : "right";
  const opponent = state[side === "left" ? "right" : "left"].team[state[side === "left" ? "right" : "left"].activeIndex];
  if (state[side].finalHopePending) {
    member.hp = member.maxHp;
    member.status = null;
    member.statusTurns = 0;
    delete member.envenomateTurns;
    member.sleepyTurns = 0;
    state[side].finalHopePending = false;
    state.log.push(member.name + " was fully restored by Final Hope!");
  }
  if (passive === "Observant" && opponent?.heldItem) state.log.push(member.name + "'s Observant revealed " + opponent.heldItem + "!");
  if (itemActive(member, "Thornberry")) {
    member.hp = Math.max(1, Math.floor(member.maxHp / 2));
    consumeHeldItem(state, member, "entry penalty");
  }
  if (itemActive(member, "Reflect Gelatin") && opponent) {
    for (const key of Object.keys(member.stages)) member.stages[key] = Math.max(member.stages[key], opponent.stages[key] ?? 0);
    consumeHeldItem(state, member, "copied the opponent's positive stat stages");
  }
  if (passive === "Starfall") {
    state.field = { terrain: "Enchanted", turns: 5 };
    state.log.push(member.name + "'s Starfall enchanted the battlefield for 5 turns!");
  } else if (passive === "Gale Storm") {
    state.field = { terrain: "Gale Storm", turns: 0, sourceSide: side };
    state.log.push(member.name + "'s Gale Storm empowered Air skills and blocked priority attacks!");
  } else if (terrain) {
    state.field = { terrain, turns: 5 };
    state.log.push(member.name + "'s " + passive + " made the battlefield " + terrain + " for 5 turns!");
  }
  if (passive === "Menacing" && opponent) applyStatChange(state, opponent, "Attack", -1, passive);
  if (passive === "Unnerving" && opponent) applyStatChange(state, opponent, "Magic Attack", -1, passive);
}

const STAT_KEYS = {
  "attack": "attack", "defense": "defense", "magic attack": "magicAttack",
  "magic defense": "magicDefense", "speed": "speed", "accuracy": "accuracy"
};

function stageMultiplier(stage) {
  const value = Math.max(-6, Math.min(6, Number(stage) || 0));
  return value >= 0 ? (2 + value) / 2 : 2 / (2 - value);
}

function stageStat(member, key, field = null) {
  const shell = member.passive === "Tough Shell" && key === "defense" ? 1.3 : 1;
  const terrain = member.passive === "Hydrodynamic" && key === "speed" && field?.terrain === "Flooded" ? 2 : 1;
  const overgrown = field?.terrain === "Overgrown" && key === "defense" && (member.eleon.types ?? []).some(t => ["Flora", "Toxic"].includes(t)) ? 1.25 : 1;
  const geo = member.passive === "Geospeed" && key === "speed" && field?.terrain === "Rocky" ? 2 : 1;
  return Number(member.stats?.[key] ?? member.eleon.baseStats[key]) * stageMultiplier(member.stages[key] ?? 0) * shell * terrain * geo * overgrown;
}

function applyAccuracyChange(state, member, amount, source) {
  if (state.deadlockTurns > 0) {
    state.log.push("Deadlock prevented " + member.name + "'s Accuracy from changing!");
    return false;
  }
  const before = member.stages.accuracy ?? 0;
  const after = Math.max(-6, Math.min(6, before + amount));
  member.stages.accuracy = after;
  if (after !== before) state.log.push(member.name + "'s Accuracy " + (amount > 0 ? "rose" : "fell") + " (" + source + ").");
  return true;
}

function applyStatChange(state, member, statLabel, amount, source) {
  if (state.deadlockTurns > 0) {
    state.log.push("Deadlock prevented " + member.name + "'s stat tiers from changing!");
    return false;
  }
  if (member.passive === "Incompatible") amount *= -1;
  if (member.passive === "Unflappable" && amount < 0) { state.log.push(member.name + "'s Unflappable prevented the stat drop!"); return; }
  if (member.passive === "Agile" && String(statLabel).toLowerCase() === "speed" && amount < 0) {
    state.log.push(member.name + "'s Agile prevented its Speed from falling!");
    return true;
  }
  const key = STAT_KEYS[String(statLabel).toLowerCase()];
  if (!key) return false;
  const before = member.stages[key] ?? 0;
  const after = Math.max(-6, Math.min(6, before + amount));
  member.stages[key] = after;
  if (after !== before && member.passive !== "Empathy") {
    const side = state.left.team.includes(member) ? "left" : state.right.team.includes(member) ? "right" : null;
    const ally = side ? state[side].team[state[side].activeIndex] : null;
    if (ally && ally !== member && ally.passive === "Empathy") {
      ally.stages[key] = after;
      state.log.push(ally.name + "'s Empathy copied " + member.name + "'s " + statLabel + " change!");
    }
  }
  if (after < before && member.passive === "Resentment" && String(source).includes("from opponent")) {
    const triggerKey = state.turn + ":" + source;
    if (member.resentmentLastTrigger !== triggerKey) {
      member.resentmentLastTrigger = triggerKey;
      applyStatChange(state, member, "Attack", 2, "Resentment");
    }
  }
  if (after < before && itemActive(member, "Aguant Berry")) {
    for (const stage of Object.keys(member.stages)) if (member.stages[stage] < 0) member.stages[stage] = 0;
    consumeHeldItem(state, member, "cleared negative stat stages");
  }
  if (after < before && itemActive(member, "Spike Berry")) {
    member.forceSwitch = true;
    consumeHeldItem(state, member, "forced switch");
  }
  if (before === after) {
    state.log.push(`${member.name}'s ${statLabel} won't go any ${amount > 0 ? "higher" : "lower"}!`);
  } else {
    state.log.push(`${member.name}'s ${statLabel} ${amount > 0 ? "rose" : "fell"} (${source}).`);
  }
  return true;
}

function applyRecordedEffect(state, actor, target, move) {
  const effect = String(move.effect ?? "");
  if (!effect) return;
  const sourceFor = recipient => recipient === target && recipient !== actor ? move.name + " from opponent" : move.name;
  if (move.name === "Toughen Up") {
    applyStatChange(state, actor, "Speed", -1, move.name);
    applyStatChange(state, actor, "Attack", 1, move.name);
    applyStatChange(state, actor, "Defense", 1, move.name);
    return;
  }
  let matched = /Taunts the target for \d+ turns|traps the target|prevents the target from switching|opposing Eleons entering lose|drains? 1\/16 of (?:the opposing|opposing) Eleons'? maximum Health each turn|removes entry hazards|clears? (?:entry )?hazards|frees (?:the user|allies).*binding|scatters? (?:spikes|shards)|toxic mist|protects? the user(?: and its allies)? from (?:the next damaging skill|the next Special skill|Fire skills)|protects? the user's side from opposing priority skills|burn|paraly|poison|freeze|sleep|panic/i.test(effect) || ["Aid","Allure","Assistance","Blink","Drain Seed","Envenomate","Forcefield","Goading","Guard Up","Hard Shell","Hope","Mystic Shield","Purge","Recall","Sleight of Hand","Static Shock","Stone Wall","Thermal Shield","Ward","Wind Barrier"].includes(move.name);
  if (move.name === "Halve Life" && target.hp > 1) {
    const lost = Math.floor(target.hp / 2);
    target.hp = Math.max(1, target.hp - lost);
    state.log.push(target.name + " lost " + lost + " HP to Halve Life!");
    matched = true;
  }
  const actorSide = state.left.team.includes(actor) ? "left" : "right";
  if (move.name === "Final Hope") {
    const finalHopeSide = actorSide;
    state[finalHopeSide].finalHopePending = true;
    actor.hp = 0;
    state[finalHopeSide].allyFaintedTurn = state.turn;
    state.log.push(actor.name + " fainted to Final Hope; its replacement will be fully restored!");
    matched = true;
  }
  if (move.name === "Assistance") {
    const ally = state[actorSide].team.find((member, index) => index !== state[actorSide].activeIndex && member.hp > 0);
    if (ally) {
      ally.assistanceBoost = 1.5;
      state.log.push(actor.name + " prepared " + ally.name + "'s next skill to deal 50% more damage!");
    } else state.log.push(actor.name + " called for an ally, but no teammate is available to assist.");
    matched = true;
  }
  if (move.name === "Aid") {
    const ally = state[actorSide].team.filter(member => member !== actor && member.hp > 0)
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (ally) {
      const healing = Math.min(ally.maxHp - ally.hp, Math.max(1, Math.floor(ally.maxHp * 0.5)));
      ally.hp += healing;
      state.log.push(actor.name + " used Aid to restore " + healing + " HP to " + ally.name + "!");
    } else state.log.push(actor.name + " used Aid, but no injured ally was available.");
    matched = true;
  }
  if (move.name === "Allure") {
    state.log.push(actor.name + "'s Allure needs an active ally to redirect attacks; none is on the field in this battle format.");
    matched = true;
  }
  if (move.name === "Ward") {
    for (const ally of state[actorSide].team) if (ally.hp > 0) ally.statusProtectedTurns = 6;
    state.log.push(actor.name + " raised Ward, protecting its side from status ailments and Stun for 5 turns!");
    matched = true;
  }
  if (move.name === "Guard Up") {
    actor.guardUpTurns = 1;
    state.log.push(actor.name + " guarded against all incoming skills this turn!");
    matched = true;
  }
  if (move.name === "Hard Shell") {
    actor.hardShellTurns = 1;
    state.log.push(actor.name + " braced with Hard Shell and will survive any hit this turn!");
    matched = true;
  }
  if (move.name === "Stone Wall") {
    state[actorSide].stoneWallTurns = 1;
    state.log.push(actor.name + " raised Stone Wall to block multi-target skills this turn!");
    matched = true;
  }
  if (move.name === "Blink" || move.name === "Recall") {
    forceSwitchSide(state, actorSide, move.name);
    matched = true;
  }
  if (move.name === "Hope") {
    state[actorSide].hopePending = { amount: Math.floor(actor.maxHp * 0.5), dueTurn: state.turn + 1 };
    state.log.push(actor.name + " made a wish; the active ally will be healed at the end of next turn!");
    matched = true;
  }
  if (move.name === "Purge") {
    if (state.deadlockTurns > 0) state.log.push("Deadlock prevented Purge from resetting stat changes!");
    else for (const key of Object.keys(actor.stages)) if (actor.stages[key] < 0) actor.stages[key] = 0;
    state.log.push(actor.name + " purged its lowered stat stages!");
    matched = true;
  }
  if (move.name === "Memento Mori") {
    applyStatChange(state, target, "Attack", -2, sourceFor(target));
    applyStatChange(state, target, "Magic Attack", -2, sourceFor(target));
    actor.hp = 0;
    state.log.push(actor.name + " fainted after using Memento Mori!");
    matched = true;
  }
  if (move.name === "Maintenance") {
    actor.maintenanceActive = true;
    state.log.push(actor.name + " will recover 1/16 of its maximum Health each turn until it leaves battle!");
    matched = true;
  }
  if (move.name === "Splash About") {
    actor.nextWaterPowerBoost = 2;
    matched = true;
  }
  if (move.name === "Starlight") {
    const healing = Math.min(actor.maxHp - actor.hp, Math.max(1, Math.floor(actor.hp / 4)));
    actor.hp += healing;
    actor.status = null;
    actor.statusTurns = 0;
    delete actor.envenomateTurns;
    actor.sleepyTurns = 0;
    state.log.push(actor.name + " restored " + healing + " HP and was cured of its status ailments!");
    matched = true;
  }
  if (move.name === "Telepathy") {
    if (state.deadlockTurns > 0) state.log.push("Deadlock prevented Telepathy from copying stat changes!");
    else {
      actor.stages = { ...target.stages };
      state.log.push(actor.name + " copied " + target.name + "'s stat changes!");
    }
    matched = true;
  }
  if (move.name === "Deadlock") {
    state.deadlockTurns = 5;
    state.log.push("Deadlock prevents switching and all stat-tier changes for 5 turns!");
    matched = true;
  }
  if (move.name === "Level Terrain") {
    state.field = { terrain: null, turns: 0 };
    state.deadlockTurns = 0;
    for (const side of ["left", "right"]) {
      const hazards = state.hazards[side];
      hazards.caltrops = 0;
      hazards.poisonShards = false;
      delete hazards.poisonShardsLayers;
      hazards.toxicMist = false;
      hazards.tripwire = false;
      hazards.windBarrier = false;
    }
    state.log.push("Level Terrain cleared all field conditions and entry hazards!");
    matched = true;
  }
  if (move.name === "Clear Landing") {
    const healing = Math.min(actor.maxHp - actor.hp, Math.floor(actor.maxHp / 2));
    actor.hp += healing;
    actor.earthSusceptibleTurns = 1;
    state.log.push(actor.name + " restored " + healing + " HP but became vulnerable to Earth skills!");
    matched = true;
  }
  if (move.name === "Mind Meld") {
    const formChanging = Boolean(actor.eleon.formChangingPassive || target.eleon.formChangingPassive || actor.formChangingPassive || target.formChangingPassive);
    if (formChanging) {
      state.log.push("Mind Meld failed because a form-changing passive cannot be swapped!");
    } else {
      const previousPassive = actor.passive;
      actor.passive = target.passive;
      target.passive = previousPassive;
      state.log.push(actor.name + " and " + target.name + " swapped passives!");
    }
    matched = true;
  }
  if (move.name === "Fairy Ring") {
    applyAccuracyChange(state, target, -1, move.name);
    matched = true;
  }
  if (move.name === "Scarlet Vow") {
    actor.scarletVowArmed = true;
    state.log.push(actor.name + " swore a Scarlet Vow: the next attacker to defeat it will also faint!");
    matched = true;
  }
  if (move.name === "Clear Mist" || move.name === "Blight") {
    if (state.deadlockTurns > 0) {
      state.log.push("Deadlock prevented " + move.name + " from changing stat tiers!");
    } else {
      const affected = ["left", "right"]
        .map(side => state[side].team[state[side].activeIndex])
        .filter(member => member && (move.name === "Clear Mist" || member !== actor));
      for (const member of affected) for (const key of Object.keys(member.stages)) member.stages[key] = 0;
      state.log.push(move.name === "Clear Mist"
        ? "Clear Mist reset every active Eleon's stat changes!"
        : "Blight cleared the stat changes of every other active Eleon!");
    }
    matched = true;
  }
  if (/lowers the Attack of all opposing Eleons by 1 tier/i.test(effect)) {
    applyStatChange(state, target, "Attack", -1, sourceFor(target));
    matched = true;
  }
  const multiStat = effect.match(/(Raises|Lowers) (?:(?:the user's|the target's|an opponent's) )?(Attack|Defense|Magic Attack|Magic Defense|Speed) and (Attack|Defense|Magic Attack|Magic Defense|Speed) by (\d+)/i);
  if (multiStat) {
    const recipient = /user's|its|their/i.test(effect) || /^Raises/i.test(effect) ? actor : target;
    const amount = (multiStat[1].toLowerCase() === "raises" ? 1 : -1) * Number(multiStat[4]);
    matched = applyStatChange(state, recipient, multiStat[2], amount, sourceFor(recipient)) || matched;
    matched = applyStatChange(state, recipient, multiStat[3], amount, sourceFor(recipient)) || matched;
  }
  if (/(?:sharply raises? (?:both )?Attack stats|raises? (?:both )?Attack and Magic Attack sharply)/i.test(effect)) {
    applyStatChange(state, actor, "Attack", 2, move.name);
    applyStatChange(state, actor, "Magic Attack", 2, move.name);
    matched = true;
  }
  const statChange = effect.match(/(Raises|Lowers) (?:(?:the user's|the target's|an opponent's) )?(Attack|Defense|Magic Attack|Magic Defense|Speed|Accuracy) by (\d+)/i);
  if (statChange && !multiStat) {
    const recipient = /user's|its|their/i.test(effect) || /^Raises/i.test(effect) ? actor : target;
    const stat = statChange[2].toLowerCase();
    if (stat === "accuracy") {
      applyAccuracyChange(state, recipient, (statChange[1].toLowerCase() === "raises" ? 1 : -1) * Number(statChange[3]), move.name);
      matched = true;
    } else {
      matched = applyStatChange(state, recipient, statChange[2], (statChange[1].toLowerCase() === "raises" ? 1 : -1) * Number(statChange[3]), sourceFor(recipient)) || matched;
    }
  }
  let heal = effect.match(/(?:heals?|restores?|recovers?) (?:the user by |the user |an ally by |the target by )?(half|one third|25%|50%|95%) of (?:the user's |its |an ally's |the target's )?max(?:imum)? (?:HP|Health)/i) || (effect.includes("1/3") ? [effect, "one third"] : effect.includes("1/4") ? [effect, "25%"] : effect.includes("1/2") ? [effect, "half"] : null);
  if (move.name === "Starlight") heal = null;
  if (/when used on an ally|if used on an ally/i.test(effect)) heal = null;
  if (move.name === "Deluge Heal") {
    const fraction = state.field?.terrain === "Flooded" ? 0.5 : 0.25;
    const amount = Math.min(actor.maxHp - actor.hp, Math.max(1, Math.floor(actor.maxHp * fraction)));
    actor.hp += amount;
    if (amount > 0) state.log.push(actor.name + " restored " + amount + " HP with Deluge Heal!");
    matched = true;
    heal = null;
  }
  if (heal) {
    const fraction = /half|50%/i.test(heal[1]) ? 0.5 : /one third/i.test(heal[1]) ? 1 / 3 : /95%/i.test(heal[1]) ? 0.95 : 0.25;
    const recipient = /ally's|target's/i.test(heal[0]) ? target : actor;
    const amount = Math.min(recipient.maxHp - recipient.hp, Math.max(1, Math.floor(recipient.maxHp * fraction)));
    recipient.hp += amount;
    state.log.push(`${recipient.name} restored ${amount} HP!`);
    matched = true;
  }
  const terrain = effect.match(/(?:Makes|sets?|floods?) (?:the battlefield )?(Overgrown|Flooded|Burning|Icy|Rocky)(?: terrain)? for (\d+) turns/i);
  if (terrain) {
    state.field = { terrain: terrain[1], turns: Number(terrain[2]) };
    state.log.push("The battlefield became " + terrain[1] + " for " + terrain[2] + " turns!");
    matched = true;
  }
  if (/clears? (?:all |every )?(?:of the user's )?stat changes|resets? every Eleon's stat changes/i.test(effect)) {
    const clearOthers = /every other Eleon/i.test(effect);
    for (const side of ["left", "right"]) for (const member of state[side].team) {
      if (clearOthers && member === actor) continue;
      Object.keys(member.stages).forEach(key => { member.stages[key] = 0; });
    }
    state.log.push(clearOthers ? "Stat changes on every other Eleon were cleared!" : "All stat changes were reset!");
    matched = true;
  }
  if (!multiStat && !statChange) {
    const genericStats = [...effect.matchAll(/(raises?|boosts?|increases?|lowers?|reduces?) (?:the user's|the target's|user's|target's|its|their) (Attack|Defense|Magic Attack|Magic Defense|Speed|Accuracy)(?: by (\d+))?(?: tier| tiers| stage| stages)?/gi)];
    for (const change of genericStats) {
      const recipient = /user's|its/i.test(change[0]) && !/target's/i.test(change[0]) || /raises|boosts|increases/i.test(change[1]) ? actor : target;
      const verb = change[1].toLowerCase();
      const amount = Number(change[3] ?? (/sharply/i.test(effect) ? 2 : /harshly/i.test(effect) ? 3 : 1));
      const delta = /lower|reduce/i.test(verb) ? -amount : amount;
      if (change[2].toLowerCase() === "accuracy") {
        applyAccuracyChange(state, recipient, delta, move.name);
      } else applyStatChange(state, recipient, change[2], delta, move.name);
      matched = true;
    }
  }
  const extraEffectText = multiStat ? effect.slice(effect.indexOf(multiStat[0]) + multiStat[0].length) : statChange ? effect.slice(effect.indexOf(statChange[0]) + statChange[0].length) : effect;
  const secondaryMulti = extraEffectText.match(/(raises?|boosts?|lowers?|reduces?)[\s\S]*?(Attack|Defense|Magic Attack|Magic Defense|Speed)\s+and\s+(Attack|Defense|Magic Attack|Magic Defense|Speed)\s+by\s+(\d+)/i);
  if (secondaryMulti) {
    const recipient = /target's|opponent/i.test(secondaryMulti[0]) ? target : actor;
    const delta = /lower|reduce/i.test(secondaryMulti[1]) ? -Number(secondaryMulti[4]) : Number(secondaryMulti[4]);
    applyStatChange(state, recipient, secondaryMulti[2], delta, sourceFor(recipient));
    applyStatChange(state, recipient, secondaryMulti[3], delta, sourceFor(recipient));
    matched = true;
  } else {
    const secondaryChange = extraEffectText.match(/(?:but|,|and)?\s*(raises?|boosts?|lowers?|reduces?)\s+(?:(?:its|the user's|their|the target's)\s+)?(Attack|Defense|Magic Attack|Magic Defense|Speed|Accuracy)\s+by\s+(\d+)/i);
    if (secondaryChange) {
      const recipient = /target's|opponent/i.test(secondaryChange[0]) ? target : actor;
      const delta = /lower|reduce/i.test(secondaryChange[1]) ? -Number(secondaryChange[3]) : Number(secondaryChange[3]);
      if (secondaryChange[2] === "Accuracy") recipient.stages.accuracy = Math.max(-6, Math.min(6, (recipient.stages.accuracy ?? 0) + delta));
      else applyStatChange(state, recipient, secondaryChange[2], delta, sourceFor(recipient));
      matched = true;
    }
  }
  if (/protects? the user and its allies from status ailments|status protection for 5 turns/i.test(effect) && move.name !== "Ward") {
    actor.statusProtectedTurns = 5;
    state.log.push(actor.name + " is protected from status conditions for 5 turns!");
    matched = true;
  }
  const terrainMove = { Wildfire: "Burning", Flooding: "Flooded", Cultivate: "Overgrown", "Temporal Warp": "Temporal Warp", "Lay Waste": "Rocky", "Glacial Shift": "Icy" }[move.name];
  if (terrainMove) {
    state.field = { terrain: terrainMove, turns: 5 };
    state.log.push(move.name + " changed the battlefield to " + terrainMove + " for 5 turns!");
    matched = true;
  }
  if (move.name === "Flutter Dance") {
    applyStatChange(state, actor, "Magic Attack", 1, move.name);
    applyStatChange(state, actor, "Magic Defense", 1, move.name);
    applyStatChange(state, actor, "Speed", 1, move.name);
    matched = true;
  }
  if (move.name === "Now or Never") {
    for (const stat of ["Attack","Defense","Magic Attack","Magic Defense","Speed","Accuracy"]) applyStatChange(state, actor, stat, 1, move.name);
    actor.cannotSwitch = true;
    matched = true;
  }
  if (/reflects? incoming Special skills|reflects? all incoming Status moves/i.test(effect)) {
    actor.magicMirrorTurns = 1;
    state.log.push(actor.name + " raised a Magic Mirror for the next Special skill!");
    matched = true;
  }
  if (/restores? (?:their|the user's) lowered stats|clears? negative volatile conditions|removes? (?:the user's )?status ailments and negative stat stages/i.test(effect)) {
    if (!(state.deadlockTurns > 0)) {
      for (const key of Object.keys(actor.stages)) if (actor.stages[key] < 0) actor.stages[key] = 0;
    } else {
      state.log.push("Deadlock prevented stat tiers from being restored!");
    }
    actor.status = null;
    actor.tauntTurns = 0;
    state.log.push(actor.name + "'s negative conditions were cleared!");
    matched = true;
  }
  if (!matched && move.category === "status") {
    state.log.push(`The recorded effect for ${move.name} is not implemented yet.`);
  }
}


function applyAilment(state, target, ailment, source) {
  if (target.statusProtectedTurns > 0) {
    state.log.push(target.name + "'s Ward prevented the status condition!");
    return false;
  }
  if (target.passive === "Crystal Clear") {
    state.log.push(target.name + "'s Crystal Clear prevented the status condition!");
    return false;
  }
  if (itemActive(target, "Citrejo Pepper")) {
    target.status = null;
    consumeHeldItem(state, target, "prevented a status condition");
    return false;
  }
  if (target.passive === "Agile" && ailment === "Stun") {
    state.log.push(target.name + "'s Agile prevented Paralysis!");
    return false;
  }
  if (target.status) {
    state.log.push(target.name + " is already affected by " + target.status + ".");
    return false;
  }
  target.status = ailment;
  target.statusTurns = ailment === "Sleep" ? 2 : 0;
  if (ailment === "Envenomate") target.envenomateTurns = 0;
  else delete target.envenomateTurns;
  state.log.push(target.name + " was afflicted with " + ailment + " by " + source + "!");
  return true;
}

function applyDescriptionAilment(state, actor, target, move, rng) {
  if (!target || target.hp <= 0) return false;
  const effect = String(move.effect ?? "");
  const applyNamed = name => applyAilment(state, target, name === "Paralyze" ? "Stun" : name, move.name);
  if (move.name === "Feint" && actor.feintAvailableTurn === state.turn) return applyAilment(state, target, "Stun", move.name);
  if (move.name === "Envenomate") return applyAilment(state, target, "Envenomate", move.name);
  const eitherChance = effect.match(/(\d+)% chance to either (Paralyze|Burn|Poison|Stun|Freeze|Sleep|Panic) or (Paralyze|Burn|Poison|Stun|Freeze|Sleep|Panic)/i);
  if (eitherChance) {
    if (rng() * 100 >= Number(eitherChance[1])) return false;
    const options = [eitherChance[2], eitherChance[3]];
    const chosen = options[Math.floor(rng() * options.length)];
    return applyNamed(chosen);
  }
  const envenomateChance = effect.match(/(\d+)% chance to Envenomate(?: the target)?/i);
  if (envenomateChance) {
    if (rng() * 100 >= Number(envenomateChance[1])) return false;
    return applyAilment(state, target, "Envenomate", move.name);
  }
  const randomStatusChance = effect.match(/(\d+)% chance to (?:give|inflict) the target a random status ailment/i);
  if (randomStatusChance) {
    if (rng() * 100 >= Number(randomStatusChance[1])) return false;
    const options = ["Poison", "Envenomate", "Burn", "Stun", "Freeze", "Sleep", "Panic"];
    return applyAilment(state, target, options[Math.floor(rng() * options.length)], move.name);
  }
  const splitStatusChance = effect.match(/(\d+)% chance to make the target (Panic) or to Stun/i);
  if (splitStatusChance) {
    if (rng() * 100 >= Number(splitStatusChance[1])) return false;
    return applyAilment(state, target, rng() < 0.5 ? "Panic" : "Stun", move.name);
  }
  const canAilmentMatch = effect.match(/\bcan (?:cause )?(Burn|Poison|Stun|Paralyze|Freeze|Sleep|Panic)\b/i);
  if (canAilmentMatch) {
    if (rng() >= 0.1) return false;
    return applyNamed(canAilmentMatch[1][0].toUpperCase() + canAilmentMatch[1].slice(1).toLowerCase());
  }
  const chanceMatch = effect.match(/(\d+)% chance (?:to|of) (Burn|Poison|Stun|Paralyze|Freeze|Sleep|Panic)(?:ing)?(?: the target| the opponent)?/i);
  if (chanceMatch) {
    if (rng() * 100 >= Number(chanceMatch[1])) return false;
    return applyNamed(chanceMatch[2][0].toUpperCase() + chanceMatch[2].slice(1).toLowerCase());
  }
  if (move.name === "Floral Hex") {
    const outcomes = ["Poison", "Sleep", "Stun", "Leech Seed"];
    const chosen = outcomes[Math.floor(rng() * outcomes.length)];
    if (chosen === "Leech Seed") {
      const actorSide = state.left.team.includes(actor) ? "left" : "right";
      target.leechSeededBy = actorSide;
      state.log.push(target.name + " was seeded and will lose HP each turn!");
      return true;
    }
    return applyAilment(state, target, chosen, move.name);
  }
  const mayMatch = effect.match(/may (burn|poison|freeze|paraly[sz]e|stun|cause panic)/i);
  if (mayMatch) {
    if (rng() >= 0.5) return false;
    const word = mayMatch[1].toLowerCase();
    return applyNamed(word === "cause panic" ? "Panic" : word === "paralyze" || word === "paralyse" ? "Stun" : word[0].toUpperCase() + word.slice(1));
  }
  const directInfliction = effect.match(/\b(?:inflicts?|causes?)\s+(?:the )?(Poison|Paralysis|Stun|Burn|Freeze|Sleep|Panic)\b/i);
  const directVerb = effect.match(/\b(Poisons?|Burns?|Freezes?|Paralyzes?|Paralyses?|Stuns?)\s+(?:the )?(?:target|opponent)\b/i);
  const guaranteed = directInfliction || directVerb || effect.match(/puts? (?:the )?(?:target|opponent) to sleep/i);
  if (guaranteed) {
    const wording = guaranteed[1] ?? guaranteed[0];
    const ailment = /poison/i.test(wording) ? "Poison" : /burn/i.test(wording) ? "Burn" : /freez/i.test(wording) ? "Freeze" : /paraly|stun/i.test(wording) ? "Stun" : /sleep/i.test(wording) ? "Sleep" : /panic/i.test(wording) ? "Panic" : null;
    if (ailment) return applyAilment(state, target, ailment, move.name);
  }
  return false;
}

function triggerThresholdItem(state, member, rng) {
  if (!member || member.hp <= 0) return;
  if (itemActive(member, "Mistral Lotus") && member.hp <= member.maxHp * 0.25) {
    member.hp = Math.min(member.maxHp, member.hp + Math.floor(member.maxHp / 2));
    consumeHeldItem(state, member, "restored half Health at critical HP");
  } else if (itemActive(member, "Fresh Milk") && member.hp <= member.maxHp * 0.5) {
    member.hp = Math.min(member.maxHp, member.hp + Math.floor(member.maxHp * 0.25));
    consumeHeldItem(state, member, "restored Health");
  }
  if (itemActive(member, "Strength Berry") && member.hp <= member.maxHp * 0.25) { applyStatChange(state, member, "Attack", 1, "Strength Berry"); consumeHeldItem(state, member, "raised Attack"); }
  if (itemActive(member, "Heart Berry") && member.hp <= member.maxHp * 0.25) { applyStatChange(state, member, "Magic Attack", 1, "Heart Berry"); consumeHeldItem(state, member, "raised Magic Attack"); }
  if (itemActive(member, "Sugar Cubes") && member.hp <= member.maxHp * 0.25) { applyStatChange(state, member, "Speed", 1, "Sugar Cubes"); consumeHeldItem(state, member, "raised Speed"); }
  if (itemActive(member, "Secret Spice") && member.hp <= member.maxHp * 0.25) {
    const stat = ["Attack","Defense","Magic Attack","Magic Defense","Speed"][Math.floor(rng() * 5)];
    applyStatChange(state, member, stat, 2, "Secret Spice");
    consumeHeldItem(state, member, "randomly raised a stat");
  }
}

function applyEndTurnEffects(state, rng = Math.random) {
  for (const side of ["left", "right"]) {
    const member = state[side].team[state[side].activeIndex];
    if (!member || member.hp <= 0) continue;
    if (member.maintenanceActive) {
      const healing = Math.min(member.maxHp - member.hp, Math.max(1, Math.floor(member.maxHp / 16)));
      member.hp += healing;
      if (healing > 0) state.log.push(member.name + "'s Maintenance restored " + healing + " HP!");
    }
    if (member.earthSusceptibleTurns > 0) member.earthSusceptibleTurns -= 1;
    if (member.status === "Envenomate" && member.passive !== "Arcane Veil") {
      member.envenomateTurns = (member.envenomateTurns ?? 0) + 1;
      const damage = Math.max(1, Math.floor(member.maxHp * member.envenomateTurns / 16));
      member.hp = Math.max(0, member.hp - damage);
      state.log.push(member.name + " took " + damage + " escalating Envenomate damage (turn " + member.envenomateTurns + ")!");
      if (member.hp === 0) {
        state[side].allyFaintedTurn = state.turn;
        state.log.push(member.name + " was knocked out by Envenomate!");
      }
    } else if (member.status === "Poison" && member.passive === "Ill Revital") {
      const healing = Math.min(member.maxHp - member.hp, Math.max(1, Math.floor(member.maxHp / 8)));
      member.hp += healing;
      state.log.push(member.name + "'s Ill Revital restored " + healing + " HP!");
    } else if ((member.status === "Burn" || member.status === "Freeze" || member.status === "Poison") && member.passive !== "Arcane Veil") {
      const damage = Math.max(1, Math.floor(member.maxHp / (member.status === "Burn" || member.status === "Freeze" ? 16 : 8)));
      member.hp = Math.max(0, member.hp - damage);
      state.log.push(member.name + " took " + damage + " " + member.status.toLowerCase() + " damage!");
      if (member.hp === 0) {
        state[side].allyFaintedTurn = state.turn;
        state.log.push(member.name + " was knocked out by " + member.status.toLowerCase() + "!");
      }
    }
    if (state.field?.terrain === "Burning" && !(member.eleon.types ?? []).includes("Fire") && !["Extremophile", "Arcane Veil"].includes(member.passive) && !itemActive(member, "Hiking Rope")) {
      const fieldDamage = Math.max(1, Math.floor(member.maxHp / 16));
      member.hp = Math.max(0, member.hp - fieldDamage);
      state.log.push(member.name + " took " + fieldDamage + " damage from the Burning field!");
    }
    if (state.field?.terrain === "Flooded" && member.passive === "Rehydrate") {
      const healing = Math.min(member.maxHp - member.hp, Math.max(1, Math.floor(member.maxHp / 8)));
      member.hp += healing;
      if (healing > 0) state.log.push(member.name + "'s Rehydrate restored " + healing + " HP!");
    }
    if (member.leechSeededBy && member.hp > 0 && member.passive !== "Arcane Veil") {
      const drain = Math.max(1, Math.floor(member.maxHp / 16));
      member.hp = Math.max(0, member.hp - drain);
      const source = state[member.leechSeededBy].team[state[member.leechSeededBy].activeIndex];
      if (source && source.hp > 0) source.hp = Math.min(source.maxHp, source.hp + drain);
      state.log.push(member.name + " lost " + drain + " HP to Leech Seed!");
    }
    if (state.field?.terrain === "Icy" && member.passive === "Snowmend") {
      const healing = Math.min(member.maxHp - member.hp, Math.max(1, Math.floor(member.maxHp / 16)));
      member.hp += healing;
      if (healing > 0) state.log.push(member.name + "'s Snowmend restored " + healing + " HP!");
    }
    if (itemActive(member, "Tempor Berry") && state.field?.terrain === "Temporal Warp") { applyStatChange(state, member, "Speed", -1, "Tempor Berry"); consumeHeldItem(state, member, "Temporal Warp"); }
    if (itemActive(member, "Spring Water") && member.restTurns > 0) { member.restTurns = 0; consumeHeldItem(state, member, "skipped a rest turn"); }
    if (member.emergencyRestoreItem && !member.heldItem) {
      member.heldItem = member.emergencyRestoreItem;
      member.emergencyRestoreItem = null;
      member.itemConsumed = false;
      state.log.push(member.name + "'s Emergency Rations restored " + member.heldItem + "!");
    }
    if (member.bindTurns > 0) {
      const bindDamage = Math.max(1, Math.floor(member.maxHp / 8));
      member.hp = Math.max(0, member.hp - bindDamage);
      member.bindTurns -= 1;
      state.log.push(member.name + " took " + bindDamage + " binding damage!");
      if (member.bindTurns === 0) state.log.push(member.name + " escaped Vine Bind!");
    }
    if (member.shieldTurns > 0) member.shieldTurns -= 1;
    if (member.magicShieldTurns > 0) member.magicShieldTurns -= 1;
    if (member.thermalShieldTurns > 0) member.thermalShieldTurns -= 1;
    if (member.magicMirrorTurns > 0) member.magicMirrorTurns -= 1;
    if (member.statusProtectedTurns > 0) member.statusProtectedTurns -= 1;
    if (member.guardUpTurns > 0) member.guardUpTurns -= 1;
    if (member.hardShellTurns > 0) member.hardShellTurns -= 1;
    if (member.vanishedTurns > 0) member.vanishedTurns -= 1;
    if (member.tauntTurns > 0) {
      member.tauntTurns -= 1;
      if (member.tauntTurns === 0) state.log.push(member.name + " is no longer taunted.");
    }
    if (member.goadingTurns > 0) {
      member.goadingTurns -= 1;
      if (member.goadingTurns === 0) { member.goadedMove = null; state.log.push(member.name + " is no longer goaded."); }
    }
  }
  for (const side of ["left", "right"]) {
    for (const [index, member] of state[side].team.entries()) {
      if (index === state[side].activeIndex) continue;
      if (member.shieldTurns > 0) member.shieldTurns -= 1;
      if (member.magicShieldTurns > 0) member.magicShieldTurns -= 1;
      if (member.thermalShieldTurns > 0) member.thermalShieldTurns -= 1;
      if (member.statusProtectedTurns > 0) member.statusProtectedTurns -= 1;
      if (member.guardUpTurns > 0) member.guardUpTurns -= 1;
      if (member.hardShellTurns > 0) member.hardShellTurns -= 1;
      if (member.vanishedTurns > 0) member.vanishedTurns -= 1;
      if (member.magicMirrorTurns > 0) member.magicMirrorTurns -= 1;
    }
    if (state[side].stoneWallTurns > 0) state[side].stoneWallTurns -= 1;
    state.hazards[side].windBarrier = false;
    const hope = state[side].hopePending;
    const pendingHeal = Number(typeof hope === "object" ? hope.amount : hope ?? 0);
    const dueTurn = Number(typeof hope === "object" ? hope.dueTurn : state.turn);
    if (pendingHeal > 0 && state.turn >= dueTurn) {
      const ally = state[side].team[state[side].activeIndex];
      if (ally && ally.hp > 0) {
        const healing = Math.min(ally.maxHp - ally.hp, pendingHeal);
        ally.hp += healing;
        state.log.push(ally.name + "'s Hope restored " + healing + " HP!");
      }
      delete state[side].hopePending;
    }
  }
  if (state.deadlockTurns > 0) {
    state.deadlockTurns -= 1;
    if (state.deadlockTurns === 0) state.log.push("Deadlock ended; switching and stat changes are possible again.");
  }
}

function movePriorityValue(move, user) {
  const effect = String(move?.effect ?? "").toLowerCase();
  const declared = effect.match(/priority\s*([+-]\d+)/i);
  // Honor explicit priority brackets, including negative-priority moves.
  const movePriority = declared ? Number(declared[1])
    : move?.name === "Surprise Attack" || /usually goes first|usually moves first/.test(effect)
      ? 1
      : /always goes first|before it can react|explosive speed/.test(effect) ? 2 : 0;
  const passivePriority = user?.passive === "Quick Wit" && move?.category === "status" ? 1 : Number.NEGATIVE_INFINITY;
  const berryPriority = itemActive(user, "Dragon Berry") && user.hp <= user.maxHp * 0.25 ? 2 : Number.NEGATIVE_INFINITY;
  return Math.max(movePriority, passivePriority, berryPriority);
}

function useMove(state, actorSide, move, level, roll, rng) {
  const targetSide = actorSide === "left" ? "right" : "left";
  const actor = state[actorSide].team[state[actorSide].activeIndex];
  const target = state[targetSide].team[state[targetSide].activeIndex];
  if (!actor || !target || actor.hp <= 0 || target.hp <= 0 || !move || (move.pp <= 0 && actor.chargingMove !== move.name)) return;
  if (actor.mustRestTurn === state.turn) {
    actor.mustRestTurn = null;
    state.log.push(actor.name + " must rest after using Reclaim!");
    return;
  }
  if (actor.mustRestTurn != null && actor.mustRestTurn < state.turn) actor.mustRestTurn = null;
  if (target.vanishedTurns > 0) {
    state.log.push(target.name + " vanished and avoided " + move.name + "!");
    return;
  }
  if (target.guardUpTurns > 0) {
    state.log.push(target.name + "'s Guard Up blocked " + move.name + "!");
    return;
  }
  if (state.hazards[targetSide].windBarrier && movePriorityValue(move, actor) > 0 && !(actor.eleon.types ?? []).includes("Air")) {
    state.log.push(target.name + "'s Wind Barrier blocked the priority skill " + move.name + "!");
    return;
  }
  if (state[targetSide].stoneWallTurns > 0 && /all opponents|every opponent|every foe|all foes|all grounded|all Eleons|everyone|all other Eleons|whole field|hits? the opponents/i.test(move.effect ?? "")) {
    state.log.push(target.name + "'s Stone Wall blocked the multi-target skill " + move.name + "!");
    return;
  }
  if (move.name === "Somniloquy" && actor.status !== "Sleep") {
    state.log.push(actor.name + " can only use Somniloquy while asleep!");
    return;
  }
  if (move.name === "Feint" && actor.feintAvailableTurn !== state.turn) {
    state.log.push(actor.name + " can only use Feint on the turn immediately after entering battle!");
    return;
  }
  const protectMoves = ["Guard Up", "Hard Shell", "Stone Wall"];
  if (protectMoves.includes(move.name)) {
    const streak = actor.lastProtectMove === move.name ? Number(actor.protectMoveStreak ?? 0) : 0;
    if (streak >= 2 || (streak === 1 && rng() < 0.5)) {
      actor.lastProtectMove = move.name;
      actor.protectMoveStreak = streak + 1;
      state.log.push(actor.name + "'s " + move.name + " failed after being used repeatedly!");
      return;
    }
    actor.lastProtectMove = move.name;
    actor.protectMoveStreak = streak + 1;
  } else {
    actor.lastProtectMove = null;
    actor.protectMoveStreak = 0;
  }
  if (/cannot be used twice in a row/i.test(move.effect ?? "") && actor.lastMove === move.name) {
    state.log.push(actor.name + " cannot use " + move.name + " twice in a row!");
    return;
  }
  if (move.name === "Blink" && actor.lastMove === "Blink" && rng() < 0.5) {
    state.log.push(actor.name + "'s Blink failed after being used in succession!");
    return;
  }
  const ignoreTargetItem = actor.passive === "Unfiltered" || itemActive(actor, "Safety Gear");
  const targetPassive = itemActive(actor, "Safety Gear") ? "" : String(target.passive ?? "");
  const releasingCharge = actor.chargingMove === move.name;
  const isStartingCharge = !releasingCharge && /charges for (one|two) turns?/i.test(move.effect ?? "");
  if (!releasingCharge) move.pp -= 1;
  if (!releasingCharge && move.pp === 0 && itemActive(actor, "Mana Berry")) { move.pp = Math.min(move.maxPp, 10); consumeHeldItem(state, actor, "restored skill PP"); }
  const soundMove = move.sound === true || /shriek|bellow|resonant|stridulation|eerie aura|hiss|howl|wail|melodic burst|furious roar/i.test(move.name);
  if (!isStartingCharge && targetPassive === "Sound Veil" && soundMove) {
    state.log.push(target.name + "'s Sound Veil nullified the sound skill!");
    return;
  }
  if (actor.sleepyTurns > 0 && Number(actor.sleepySetTurn ?? -1) < state.turn) {
    actor.sleepyTurns = 0;
    actor.sleepySetTurn = null;
    applyAilment(state, actor, "Sleep", "Drowsy Spell");
  }
  if (actor.status === "Stun") {
    actor.status = null;
    state.log.push(actor.name + " is stunned and cannot move!");
    return;
  }
  if (actor.status === "Sleep" && move.name !== "Somniloquy" && !itemActive(actor, "Calm Balm")) {
    actor.statusTurns = Math.max(0, actor.statusTurns - 1);
    state.log.push(actor.name + " is asleep and cannot move!");
    if (actor.statusTurns === 0) { actor.status = null; state.log.push(actor.name + " woke up!"); }
    return;
  }
    const chargeMatch = String(move.effect ?? "").match(/charges for (one|two) turns?/i);
  if (releasingCharge) {
    actor.chargeTurnsRemaining = Math.max(0, Number(actor.chargeTurnsRemaining ?? 0) - 1);
    if (actor.chargeTurnsRemaining > 0) {
      state.log.push(actor.name + " continued charging " + move.name + " (" + actor.chargeTurnsRemaining + " turn" + (actor.chargeTurnsRemaining === 1 ? "" : "s") + " remaining)!");
      return;
    }
    actor.chargingMove = null;
    actor.chargeTurnsRemaining = 0;
    state.log.push(actor.name + " unleashed " + move.name + "!");
  } else if (chargeMatch) {
    actor.chargingMove = move.name;
    actor.chargeTurnsRemaining = chargeMatch[1].toLowerCase() === "two" ? 2 : 1;
    if (["Dark Descent", "Lockbreaker", "Stardust Comet"].includes(move.name)) actor.vanishedTurns = 1;
    state.log.push(actor.name + " began charging " + move.name + "!");
    return;
  }
  const priorMoveUses = Number(actor.moveUseCounts?.[move.name] ?? 0);
  const effectiveType = actor.passive === "Firepower" && move.type === "Basic" ? "Fire" : actor.passive === "Enlighten" && move.type === "Basic" ? "Fairy" : move.type;
  const nextWaterPowerMultiplier = effectiveType === "Water" && actor.nextWaterPowerBoost ? actor.nextWaterPowerBoost : 1;
  if (nextWaterPowerMultiplier > 1) actor.nextWaterPowerBoost = 1;
  const piercesBarriers = move.name === "Devastation" || /cuts through barriers|strikes through protection/i.test(move.effect ?? "");
  const damagingMove = move.category !== "status" && move.power != null;

  const absorbType = ["Hydrate","Hydro Absorber"].includes(targetPassive) ? "Water" : targetPassive === "Flame Absorber" ? "Fire" : targetPassive === "Growth Absorber" ? "Flora" : null;
  if (!isStartingCharge && absorbType && effectiveType === absorbType) {
    const healing = Math.min(target.maxHp - target.hp, Math.max(1, Math.floor(target.maxHp * 0.25)));
    target.hp += healing;
    state.log.push(target.name + "'s " + targetPassive + " absorbed " + absorbType + " and restored " + healing + " HP!");
    return;
  }
  if (!isStartingCharge && targetPassive === "Incendiary" && effectiveType === "Fire") {
    target.incendiaryBoost = 1.5;
    state.log.push(target.name + "'s Incendiary absorbed Fire and boosted its Fire damage!");
    return;
  }
  if (!isStartingCharge && targetPassive === "Superconductor" && effectiveType === "Electric") {
    applyStatChange(state, target, "Magic Attack", 1, "Superconductor");
    state.log.push(target.name + "'s Superconductor absorbed Electric!");
    return;
  }
  if (!isStartingCharge && targetPassive === "Radiant Absorption" && effectiveType === "Fairy") {
    state.log.push(target.name + "'s Radiant Absorption nullified Fairy damage!");
    return;
  }
  if (!isStartingCharge && targetPassive === "Gale Glider" && effectiveType === "Air") {
    applyStatChange(state, target, "Speed", 1, "Gale Glider");
    state.log.push(target.name + "'s Gale Glider absorbed Air!");
    return;
  }
  if (!isStartingCharge && targetPassive === "Detox" && effectiveType === "Toxic") {
    state.log.push(target.name + "'s Detox nullified Toxic damage!");
    return;
  }
  const accuracy = Number(move.accuracy);
  const accuracyMultiplier = stageMultiplier(actor.stages.accuracy ?? 0);
  const focusAccuracy = itemActive(actor, "Focus Scope") ? 10 : 0;
  const effectiveAccuracy = Math.max(30, accuracy + focusAccuracy - (targetPassive === "Captivating" ? 10 : 0));
  const readjusted = actor.passive === "Readjust" && actor.lastMove === move.name && actor.lastMoveMissed;
  const pointBlank = actor.passive === "Point Blank" && move.category === "special";
  const cofoSureHit = itemActive(actor, "Cofo Bean") || actor.sureHit;
  const galeAccuracy = actor.passive === "Gale Storm" && effectiveType === "Air";
  const protectedByGale = (state.field?.terrain === "Gale Storm" && state.field.sourceSide === targetSide || targetPassive === "Mirage") && movePriorityValue(move, actor) > 0;
  const protectedByWindBarrier = state.hazards?.[targetSide]?.windBarrier && movePriorityValue(move, actor) > 0;
  if (protectedByWindBarrier) {
    state.hazards[targetSide].windBarrier = false;
    state.log.push(target.name + "'s Wind Barrier blocked " + move.name + "!");
    return;
  }
  if (protectedByGale) {
    state.log.push(target.name + " was protected from the priority skill by Gale Storm!");
    return;
  }
  const rockySureHit = state.field?.terrain === "Rocky" && effectiveType === "Earth" && (!(target.eleon.types ?? []).includes("Air") || target.earthSusceptibleTurns > 0);
  const neverMisses = /never misses/i.test(move.effect ?? "") || rockySureHit;
  if (!isStartingCharge && accuracy > 0 && !neverMisses && !pointBlank && !galeAccuracy && !cofoSureHit && !readjusted && rng() * 100 >= Math.min(100, effectiveAccuracy * accuracyMultiplier)) {
    actor.lastMove = move.name;
    actor.lastMoveTurn = state.turn;
    actor.lastMoveMissed = true;
    state.log.push(`${actor.name} used ${move.name}, but it missed!`);
    if (/if it misses, the user loses half its maximum HP/i.test(move.effect ?? "") || move.name === "Calamitous Kick") {
      const penalty = Math.max(1, Math.floor(actor.maxHp / 2));
      actor.hp = Math.max(0, actor.hp - penalty);
      state.log.push(actor.name + " lost " + penalty + " HP because the attack missed!");
      if (actor.hp === 0) state[actorSide].allyFaintedTurn = state.turn;
    }
    if (move.name === "Life Force") {
      const cost = Math.max(1, Math.floor(actor.maxHp / 2));
      actor.hp = Math.max(0, actor.hp - cost);
      state.log.push(actor.name + " lost " + cost + " HP from Life Force!");
      if (actor.hp === 0) state[actorSide].allyFaintedTurn = state.turn;
    }
    return;
  }
  if (actor.scarletVowArmed && move.name !== "Scarlet Vow") actor.scarletVowArmed = false;
  actor.lastMove = move.name;
  actor.lastMoveTurn = state.turn;
  actor.lastMoveMissed = false;
  const assistanceBoost = Number(actor.assistanceBoost ?? 1);
  actor.assistanceBoost = 1;
  const incantationBoost = move.name === "Incantation" && state[actorSide].team.some(member => member !== actor && member.incantationUsed);
  if (move.name === "Incantation") actor.incantationUsed = true;
  const vengeanceBoost = move.name === "Vengeance" && state[actorSide].allyFaintedTurn != null && state.turn - state[actorSide].allyFaintedTurn <= 1;
  actor.moveUseCounts ??= {};
  actor.moveUseCounts[move.name] = (actor.moveUseCounts[move.name] ?? 0) + 1;
  if (cofoSureHit) { actor.sureHit = false; if (itemActive(actor, "Cofo Bean")) consumeHeldItem(state, actor, "guaranteed hit"); }
  if (move.category === "status" || move.power == null) {
  state.log.push(`${actor.name} used ${move.name}!`);
    if (targetPassive === "Ill Fortune") applyAilment(state, actor, "Poison", target.name + "'s Ill Fortune");
    if (target.magicMirrorTurns > 0) {
      target.magicMirrorTurns = 0;
      state.log.push(target.name + "'s Magic Mirror reflected the Status move " + move.name + "!");
      if (!applyEntryHazardMove(state, actorSide, move)) {
        applyRecordedEffect(state, target, actor, move);
        const reflectedTaunt = move.effect?.match(/(?:Taunts|Aggravates) the target for (\\d+) turns|(?:Aggravated for) (\\d+) turns/i);
        if (reflectedTaunt) actor.tauntTurns = Number(reflectedTaunt[1] ?? reflectedTaunt[2]) + 1;
      } else {
        state.log.push("Magic Mirror sent " + move.name + " back onto " + actor.name + "'s side!");
      }
      return;
    }
    if (targetPassive === "Magic Rebound") {
      state.log.push(target.name + " reflected the Status skill with Magic Rebound!");
      if (!applyEntryHazardMove(state, actorSide, move)) {
        applyRecordedEffect(state, target, actor, move);
        const reflectedTaunt = move.effect?.match(/(?:Taunts|Aggravates) the target for (\d+) turns|(?:Aggravated for) (\d+) turns/i);
        if (reflectedTaunt) actor.tauntTurns = Number(reflectedTaunt[1] ?? reflectedTaunt[2]) + 1;
      } else {
        state.log.push("Magic Rebound sent " + move.name + " back onto " + actor.name + "'s side!");
      }
      return;
    }
    applyRecordedEffect(state, actor, target, move);
    if (move.name === "Drowsy Spell" && target.hp > 0) {
      target.sleepyTurns = 1;
      target.sleepySetTurn = state.turn;
      state.log.push(target.name + " became Sleepy and will fall asleep next turn unless it switches!");
    }
    applyEntryHazardMove(state, targetSide, move);
    applyHazardRemovalEffects(state, actor, actorSide, move);
    if (move.name === "Vine Bind" && target.hp > 0) {
      target.bindTurns = 3;
      target.bindSource = actorSide;
      state.log.push(target.name + " was trapped by Vine Bind!");
    }
    if (move.name === "Soul Bind" && target.hp > 0) {
      target.soulBoundBy = actorSide;
      state.log.push(target.name + " was bound and cannot switch while " + actor.name + " remains active!");
    }
    
    if (move.name === "Sleight of Hand" && target.heldItem && !actor.heldItem) {
      if (targetPassive === "Emergency Rations" && !target.emergencyRationsUsed) {
        target.emergencyRationsUsed = true;
        state.log.push(target.name + "'s Emergency Rations prevented its item from being stolen!");
      } else {
        actor.heldItem = target.heldItem; target.heldItem = ""; target.itemConsumed = false;
        state.log.push(actor.name + " stole " + actor.heldItem + " from " + target.name + "!");
      }
    }
    if (move.name === "Forcefield") {
    for (const ally of state[actorSide].team) if (ally.hp > 0) ally.shieldTurns = 6;
    state.log.push(actor.name + " raised Forcefield, halving incoming physical damage for 5 turns!");
  }
  if (move.name === "Mystic Shield") {
    for (const ally of state[actorSide].team) if (ally.hp > 0) ally.magicShieldTurns = 6;
    state.log.push(actor.name + " raised Mystic Shield, halving incoming magical damage for 5 turns!");
  }
  if (move.name === "Thermal Shield") {
    actor.thermalShieldTurns = 6;
    state.log.push(actor.name + " raised Thermal Shield, halving incoming Fire and Frost damage for 5 turns!");
  }
  if (move.name === "Wind Barrier") {
    state.hazards[actorSide].windBarrier = true;
    state.log.push(actor.name + " raised a Wind Barrier against opposing priority skills!");
  }
  if (move.name === "Doze Off") {
      actor.status = null;
      applyAilment(state, actor, "Sleep", move.name);
      return;
    }
    if (/drains? 1\/16 of (?:the opposing|opposing) Eleons'? maximum Health each turn/i.test(move.effect ?? "")) {
      if ((target.eleon.types ?? []).includes("Flora")) {
        state.log.push(target.name + " is a Flora type and is immune to Drain Seed!");
      } else {
        target.leechSeededBy = actorSide;
        state.log.push(target.name + " was seeded and will lose HP each turn!");
      }
    }
    const taunt = move.effect?.match(/(?:Taunts|Aggravates) the target for (\d+) turns|(?:Aggravated for) (\d+) turns/i);
    if (move.name === "Goading") {
      if (!target.lastMove || target.lastMoveTurn === state.turn) state.log.push(target.name + " already used a move this turn; Goading failed!");
      else { target.goadedMove = target.lastMove; target.goadingTurns = 3; state.log.push(target.name + " was goaded and must use " + target.goadedMove + " for 3 turns!"); }
    } else if (taunt) { target.tauntTurns = Number(taunt[1] ?? taunt[2]) + 1; state.log.push(target.name + " was taunted!"); }
    applyDescriptionAilment(state, actor, target, move, rng);
    return;
  }
  const special = move.category === "special" || move.category === "magic";
  const usePhysicalDefense = move.name === "Psycho Reversal";
  let attack = stageStat(actor, special ? "magicAttack" : "attack");
  if (special && actor.status === "Freeze") attack *= 0.5;
  const defense = stageStat(target, usePhysicalDefense ? "defense" : special ? "magicDefense" : "defense");
  if (actor.passive === "Floromancy" && special && state.field?.terrain === "Overgrown") attack *= 1.3;
  if (state.field?.terrain === "Overgrown" && effectiveType === "Flora") attack *= 1.25;
  if (state.field?.terrain === "Overgrown" && effectiveType === "Water") attack *= 0.75;
  if (actor.passive === "Thermal Power" && !special && state.field?.terrain === "Burning") attack *= 1.3;
  if (actor.passive === "Gale Storm" && effectiveType === "Air") attack *= 1.5;
  if (actor.passive === "Incendiary" && effectiveType === "Fire") attack *= actor.incendiaryBoost ?? 1;
  if (actor.passive === "Tenacity" && actor.status && !special) attack *= 1.5;
  if (actor.passive === "Firepower" && move.type === "Basic" && move.category !== "status") {
    attack *= 1.3;
    state.log.push(actor.name + "'s Firepower turned the skill into Fire and boosted its damage!");
  }
  const criticalChance = /high critical-hit chance/i.test(move.effect ?? "") ? 0.25 : 1 / 24;
  const critical = actor.passive === "Brutality" && ["Poison","Envenomate"].includes(target.status) || rng() < (move.name === "Swipe" ? 0.5 : criticalChance);
  const ignoresBoosts = move.name === "Psionic Surge" || /ignores the target's (?:(?:Defense|Magic Defense|defensive) )?boosts/i.test(move.effect ?? "");
  const baseDefense = Number(target.stats?.[usePhysicalDefense ? "defense" : special ? "magicDefense" : "defense"] ?? target.eleon.baseStats[usePhysicalDefense ? "defense" : special ? "magicDefense" : "defense"]);
  const effectiveDefense = ignoresBoosts ? baseDefense : defense;
  const moveUseMultiplier = move.name === "Thousand Cuts" ? 2 ** priorMoveUses : 1;
  const terrainPowerMultiplier = move.name === "Nature Pulse" && state.field?.terrain === "Overgrown" ? 2 : 1;
  const toxinPowerMultiplier = move.name === "Lethal Dosage" && ["Poison", "Envenomate"].includes(target.status) ? 2 : 1;
  const effectiveMove = { ...move, type: effectiveType, power: move.power == null ? null : Number(move.power) * moveUseMultiplier * terrainPowerMultiplier * toxinPowerMultiplier * nextWaterPowerMultiplier };
  const effectiveAttacker = actor.passive === "Versatile" ? { ...actor.eleon, types: [effectiveType] } : actor.eleon;
  let effectiveDefenderTypes = actor.passive === "Magnified" && effectiveType === "Fairy" ? target.eleon.types.filter(type => type !== "Flora") : [...target.eleon.types];
  if (effectiveType === "Earth" && target.earthSusceptibleTurns > 0) effectiveDefenderTypes = effectiveDefenderTypes.filter(type => type !== "Air");
  if (actor.passive === "See-through") effectiveDefenderTypes = effectiveDefenderTypes.filter(type => typeEffectiveness(effectiveType, [type]) >= 1);
  if (move.name === "Elemental Fury") effectiveDefenderTypes = [];
  const result = resolveSimpleTurn({
    attacker: { ...effectiveAttacker, baseStats: { ...actor.stats, [special ? "magicAttack" : "attack"]: attack } },
    defender: { ...target.eleon, types: effectiveDefenderTypes, baseStats: { ...target.stats, [usePhysicalDefense ? "defense" : special ? "magicDefense" : "defense"]: critical ? Math.min(effectiveDefense, baseDefense) : effectiveDefense } },
    move: effectiveMove, level, roll: roll ?? (0.85 + rng() * 0.15)
  });
  if (move.name === "Dustdevil" && (target.eleon.types ?? []).includes("Earth") && result.effectiveness > 0 && result.effectiveness < 2) {
    result.damage = Math.floor(result.damage * (2 / result.effectiveness));
    result.effectiveness = 2;
  }
  if (move.name === "Sublimate" && (target.eleon.types ?? []).includes("Water") && result.effectiveness > 0 && result.effectiveness < 2) {
    result.damage = Math.floor(result.damage * (2 / result.effectiveness));
    result.effectiveness = 2;
  }
  if (critical) result.damage = Math.floor(result.damage * 1.5);
  if (incantationBoost) {
    result.damage *= 2;
    state.log.push("Incantation doubled in power after an ally used it!");
  }
  if (move.name === "Shrapnel" && actor.lastDamagedTurn === state.turn) {
    result.damage *= 2;
    state.log.push("Shrapnel doubled in power because its user was hurt this turn!");
  }
  if (vengeanceBoost) {
    result.damage *= 2;
    state.log.push("Vengeance doubled in power because an ally was just defeated!");
  }
  if (assistanceBoost > 1) {
    result.damage = Math.floor(result.damage * assistanceBoost);
    state.log.push(actor.name + "'s assisted skill dealt 50% more damage!");
  }
  if (move.name === "Frostlash" && target.lastDamagedTurn === state.turn) {
    result.damage *= 2;
    state.log.push("Frostlash doubled in power because its target was already hurt this turn!");
  }
  if (move.name === "Stone Splitter" && (target.eleon.types ?? []).includes("Earth")) {
    result.damage *= 2;
    result.effectiveness *= 2;
    state.log.push("Stone Splitter was especially effective against the Earth type!");
  }
  const passive = String(actor.passive ?? "");
  const lowHealthBoost = actor.hp <= actor.maxHp * 0.25 && ((passive === "Grow" && effectiveType === "Flora") || (passive === "Drench" && effectiveType === "Water") || (passive === "Scorch" && effectiveType === "Fire"));
  if (lowHealthBoost) result.damage = Math.floor(result.damage * 1.5);
  const rawPower = actor.passive === "Raw Power";
  const mastery = actor.passive === "Mastery" && (actor.eleon.types ?? []).includes(effectiveType);
  const suppressSecondaryEffects = rawPower || mastery;
  const sharpTeeth = actor.passive === "Sharp Teeth" && /bite|chomp|fang|maw/i.test(move.name);
  const slugger = actor.passive === "Slugger" && /punch|jab/i.test(move.name);
  if (rawPower) result.damage = Math.floor(result.damage * 1.3);
  if (actor.passive === "Amplifier" && soundMove) result.damage = Math.floor(result.damage * 1.3);
  if (mastery) result.damage *= 2;
  if (actor.passive === "Enlighten" && effectiveType === "Fairy") result.damage = Math.floor(result.damage * 1.3);
  if (itemActive(actor, "Power Hammer")) result.damage = Math.floor(result.damage * 1.3);
  if (itemActive(actor, "Boom-horn") && soundMove) result.damage = Math.floor(result.damage * 1.25);
  if (itemActive(actor, "Gym Weight") && /punch|jab/i.test(move.name)) result.damage = Math.floor(result.damage * 1.25);
  if (itemActive(actor, "Shiv of Overkill") && result.effectiveness > 1) result.damage = Math.floor(result.damage * 1.2);
  if (itemActive(actor, "Running Watch") && /kick|roundhouse/i.test(move.name)) result.damage = Math.floor(result.damage * 1.25);
  if (itemActive(actor, "Fourfold Shard") && /hits multiple times|hits 2 to 5 times/i.test(move.effect ?? "")) result.damage = Math.floor(result.damage * 4.5);
  const amulet = heldItemCatalog.items.find(item => item.name === actor.heldItem && item.category === "amulet");
  if (amulet?.type === effectiveType) result.damage = Math.floor(result.damage * 1.2);
  if (actor.passive === "Two Heads") result.damage = Math.floor(result.damage * 1.25);
  if (actor.adrenalineBoost > 1) { result.damage = Math.floor(result.damage * actor.adrenalineBoost); actor.adrenalineBoost = 1; }
  if (sharpTeeth || slugger) result.damage = Math.floor(result.damage * 1.3);
  const slashing = actor.passive === "Slasher" && /slash|cleave|splitter/i.test(move.name);
  const savage = actor.passive === "Savage" && move.category === "physical";
  if (slashing || savage) result.damage = Math.floor(result.damage * 1.3);
  if (actor.passive === "See-through" && result.effectiveness > 0 && result.effectiveness < 1) {
    result.damage = Math.floor(result.damage / result.effectiveness);
    result.effectiveness = 1;
  }
  let terrainMultiplier = state.field?.terrain === "Overgrown" ? (effectiveType === "Flora" ? 1.25 : effectiveType === "Water" ? 0.75 : 1) : state.field?.terrain === "Flooded" ? (effectiveType === "Water" ? 1.25 : effectiveType === "Fire" ? 0.75 : 1) : state.field?.terrain === "Burning" ? (effectiveType === "Fire" ? 1.25 : effectiveType === "Flora" ? 0.75 : 1) : state.field?.terrain === "Icy" && effectiveType === "Frost" ? 1.25 : state.field?.terrain === "Rocky" && effectiveType === "Earth" ? 1.25 : state.field?.terrain === "Enchanted" && effectiveType === "Fairy" ? 1.25 : 1;
  if (itemActive(actor, "Hiking Rope") && terrainMultiplier < 1) terrainMultiplier = 1;
  result.damage = Math.floor(result.damage * terrainMultiplier);
  if (!result.ok) {
    state.log.push(result.reason);
    return;
  }
  if (result.effectiveness === 0) {
    state.log.push(target.name + " is immune to " + effectiveType + " skills!");
    return;
  }
  if (move.name === "Devastation") {
    for (const member of state[targetSide].team) {
      member.shieldTurns = 0;
      member.magicShieldTurns = 0;
      member.thermalShieldTurns = 0;
    }
    state.hazards[targetSide].windBarrier = false;
    state.log.push("Devastation destroyed the opposing protective barriers!");
  }
  const multiHit = /hits multiple times|hits 2 to 5 times|hits twice/i.test(move.effect ?? "");
  const hitCount = multiHit ? (itemActive(actor, "Fourfold Shard") ? 4 + Math.floor(rng() * 2) : /hits twice/i.test(move.effect ?? "") ? 2 : 2 + Math.floor(rng() * 4)) : 1;
  const honorGuard = state[targetSide].team.some(member => member.hp > 0 && member.passive === "Honor Guard");
  let finalDamage = 0;
  let reflectedDamage = 0;
  let landedHits = 0;
  for (let hit = 1; hit <= hitCount && target.hp > 0; hit += 1) {
    let hitDamage = result.damage;
    if (targetPassive === "Celestial Veil" && target.hp === target.maxHp) hitDamage = Math.floor(hitDamage * 0.5);
    if (target.shieldTurns > 0 && !special) hitDamage = Math.floor(hitDamage * 0.5);
    if (target.magicShieldTurns > 0 && special) hitDamage = Math.floor(hitDamage * 0.5);
    // Check the defender's live shield state at the exact point each hit is applied.
    // This covers all Fire/Frost moves regardless of physical/special category.
    if (Number(target.thermalShieldTurns ?? 0) > 0 && ["Fire", "Frost"].includes(effectiveType)) {
      hitDamage = Math.floor(hitDamage * 0.5);
      if (hit === 1) state.log.push(target.name + "'s Thermal Shield halved " + move.name + "'s damage!");
    }
    if (targetPassive === "Chunky" && ["Fire", "Frost"].includes(effectiveType)) hitDamage = Math.floor(hitDamage * 0.5);
    if (result.effectiveness > 1 && targetPassive === "Solid") hitDamage = Math.floor(hitDamage * 0.75);
    if (honorGuard) hitDamage = Math.floor(hitDamage * 0.9);
    if (result.effectiveness > 1 && targetPassive === "Cheerful") hitDamage = Math.floor(hitDamage * 0.75);
    hitDamage = Math.max(1, hitDamage);
    landedHits += 1;
    if (special && target.magicMirrorTurns > 0) {
      reflectedDamage += hitDamage;
      finalDamage += hitDamage;
      if (multiHit) state.log.push("Hit " + hit + " was reflected!");
      continue;
    }
    if (/does not faint the target|leaving it with at least 1 HP/i.test(move.effect ?? "")) hitDamage = Math.min(hitDamage, Math.max(0, target.hp - 1));
    if (target.hardShellTurns > 0 && target.hp - hitDamage <= 0) {
      hitDamage = Math.max(0, target.hp - 1);
      state.log.push(target.name + "'s Hard Shell kept it standing!");
    }
    if (targetPassive === "Shadow Step" && target.shadowStepAvailable && hitDamage > 0) {
      target.shadowStepAvailable = false;
      state.log.push(target.name + "'s Shadow Step evaded the attack!");
      return;
    }
    if (targetPassive === "Last Stand" && target.hp === target.maxHp && hitDamage >= target.hp) {
      target.hp = 1;
      state.log.push(target.name + "'s Last Stand kept it standing at 1 HP!");
    } else target.hp = Math.max(0, target.hp - hitDamage);
    finalDamage += hitDamage;
    target.lastDamagedTurn = state.turn;
    if (move.name === "Spine Shot" && target.hp > 0 && rng() < 0.3) applyAilment(state, target, "Poison", move.name);
    if (target.chargingMove === "Fairy Swarm" && move.category === "physical" && target.hp > 0) applyAilment(state, actor, "Burn", "Fairy Swarm");
    if (multiHit) state.log.push("Hit " + hit + " dealt " + hitDamage + " damage!");
    if (target.hp === 0) break;
  }
  if (reflectedDamage > 0) {
    target.magicMirrorTurns = 0;
    actor.hp = Math.max(0, actor.hp - reflectedDamage);
    state.log.push(target.name + "'s Magic Mirror reflected " + reflectedDamage + " damage back to " + actor.name + "!");
    return;
  }
  if (target.hp === 0 && target.scarletVowArmed) {
    target.scarletVowArmed = false;
    actor.hp = 0;
    state.log.push(actor.name + " was also defeated by " + target.name + "'s Scarlet Vow!");
  }
  if (multiHit) state.log.push("The attack hit " + landedHits + " time" + (landedHits === 1 ? "" : "s") + "!");
  if (move.struggle) {
    const recoil = Math.max(1, Math.floor(finalDamage / 4));
    if (itemActive(actor, "Impact Shell")) {
      state.log.push(actor.name + "'s Impact Shell prevented Struggle recoil!");
    } else {
      actor.hp = Math.max(0, actor.hp - recoil);
      state.log.push(actor.name + " was hurt by Struggle recoil (" + recoil + " HP)!");
    }
  }
  if (target.hp > 0 && targetPassive === "Natures Aura" && !target.naturesAuraActivated && target.hp <= target.maxHp * 0.5) {
    target.naturesAuraActivated = true;
    applyStatChange(state, target, "Attack", 1, "Natures Aura");
    applyStatChange(state, target, "Defense", 1, "Natures Aura");
    applyStatChange(state, target, "Magic Defense", 2, "Natures Aura");
  }
  if (itemActive(actor, "Power Hammer")) {
    const recoil = Math.max(1, Math.floor(actor.maxHp * 0.1));
    actor.hp = Math.max(0, actor.hp - recoil);
    state.log.push(actor.name + " took " + recoil + " recoil from Power Hammer!");
  }
  if (actor.passive === "Life Drainer" && move.category === "physical" && !/heals? the user by half the damage dealt/i.test(move.effect ?? "")) {
    const healing = Math.min(actor.maxHp - actor.hp, Math.max(1, Math.floor(finalDamage * 0.25)));
    const itemBoost = itemActive(actor, "Drain Fang") ? 1.2 : 1;
    const boostedHealing = Math.min(actor.maxHp - actor.hp, Math.floor(healing * itemBoost));
    actor.hp += boostedHealing;
    if (boostedHealing > 0) state.log.push(actor.name + "'s Life Drainer restored " + boostedHealing + " HP!");
  }
  if (/heals? the user by half the damage dealt/i.test(move.effect ?? "")) {
    const healing = Math.min(actor.maxHp - actor.hp, Math.floor(finalDamage / 2));
    actor.hp += healing;
    if (healing > 0) state.log.push(actor.name + " drained " + healing + " HP!");
  }
  state.log.push(`${actor.name} used ${move.name}!${critical ? " A critical hit!" : ""}${lowHealthBoost ? " " + passive + " boosted the attack!" : ""}${savage ? " Savage boosted contact damage!" : ""}${slugger ? " Slugger boosted punching damage!" : ""} ${finalDamage} damage (${(finalDamage / target.maxHp * 100).toFixed(1)}% HP, ${result.effectiveness}× effectiveness).`);
  applyHazardRemovalEffects(state, actor, actorSide, move);
  if (move.name === "Chow Down" || move.name === "Sap Siphon") transferConsumableHeldItem(state, actor, target, move.name, rng);
  if (move.name === "Destruction Beam") {
    const cost = Math.max(1, Math.floor(actor.maxHp / 2));
    actor.hp = Math.max(0, actor.hp - cost);
    state.log.push(actor.name + " lost " + cost + " HP from Destruction Beam!");
  }
  if (move.name === "Detonate") {
    actor.hp = 0;
    state.log.push(actor.name + " was knocked out by Detonate!");
  }
  const recoilText = String(move.effect ?? "").match(/takes (half|33%|10%) (?:of )?(?:the )?damage dealt(?: as recoil)?/i);
  if (recoilText && finalDamage > 0) {
    if (itemActive(actor, "Impact Shell")) {
      state.log.push(actor.name + "'s Impact Shell prevented recoil from " + move.name + "!");
    } else {
      const fraction = /half/i.test(recoilText[1]) ? 0.5 : Number(recoilText[1].replace("%", "")) / 100;
      const recoil = Math.max(1, Math.floor(finalDamage * fraction));
      actor.hp = Math.max(0, actor.hp - recoil);
      state.log.push(actor.name + " took " + recoil + " recoil damage!");
    }
  }
  if (target.hp > 0 && target.chargingMove === "Nature Beam" && result.effectiveness > 1) {
    target.chargingMove = null;
    target.chargeTurnsRemaining = 0;
    applyAilment(state, target, "Stun", "Nature Beam");
    for (const ally of state[targetSide].team) if (ally !== target && ally.hp > 0) applyStatChange(state, ally, "Magic Defense", 2, "Nature Beam");
    state.log.push(target.name + "'s Nature Beam was interrupted by a super-effective hit!");
  }
  if (target.hp > 0 && move.name !== "Spine Shot") applyDescriptionAilment(state, actor, target, move, rng);
  const vagueStatEffect = String(move.effect ?? "").match(/\bcan (lower|raise) (?:(?:the )?(user|target|opponent)'s )?(Attack|Defense|Magic Attack|Magic Defense|Speed|Accuracy)\b/i);
  if (vagueStatEffect && rng() < 0.1) {
    const recipient = /user/i.test(vagueStatEffect[2] ?? "") ? actor : target;
    const direction = vagueStatEffect[1].toLowerCase() === "raise" ? 1 : -1;
    if (vagueStatEffect[3].toLowerCase() === "accuracy") applyAccuracyChange(state, recipient, direction, move.name);
    else applyStatChange(state, recipient, vagueStatEffect[3], direction, move.name);
  }
  if (["Reclaim", "Decimate", "Obliterate"].includes(move.name) && target.hp > 0) {
    actor.mustRestTurn = state.turn + 1;
    state.log.push(actor.name + " must rest next turn after " + move.name + " failed to knock out its target!");
  }
  if (move.name === "Life Force") {
    const cost = Math.max(1, Math.floor(actor.maxHp / 2));
    actor.hp = Math.max(0, actor.hp - cost);
    state.log.push(actor.name + " lost " + cost + " HP from Life Force!");
  }
  if (move.name === "Mystic Force" && target.hp > 0) forceSwitchSide(state, targetSide, move.name);
  if (target.hp > 0 && targetPassive === "Blistering" && move.category === "physical" && rng() < 0.3) {
    applyAilment(state, actor, "Burn", target.name + "'s Blistering");
  }
  if (target.hp > 0 && itemActive(target, "Adree Bean") && result.effectiveness > 1) {
    applyStatChange(state, target, "Attack", 2, "Adree Bean");
    applyStatChange(state, target, "Magic Attack", 2, "Adree Bean");
    consumeHeldItem(state, target, "responded to super-effective damage");
  }
  if (target.hp > 0 && itemActive(target, "Endurance Nut") && !special) { applyStatChange(state, target, "Defense", 1, "Endurance Nut"); consumeHeldItem(state, target, "physical hit"); }
  if (target.hp > 0 && itemActive(target, "Marruca Root") && special) { applyStatChange(state, target, "Magic Defense", 1, "Marruca Root"); consumeHeldItem(state, target, "special hit"); }
  if (target.hp > 0 && itemActive(target, "Bounceshroom")) { consumeHeldItem(state, target, "forced the attacker out"); forceSwitchSide(state, actorSide, "Bounceshroom"); }
  if (target.hp > 0 && itemActive(target, "Flight Pepper")) { consumeHeldItem(state, target, "retreated from the attack"); forceSwitchSide(state, targetSide, "Flight Pepper"); }
  triggerThresholdItem(state, actor, rng);
  triggerThresholdItem(state, target, rng);
  if (actor.hp === 0) state[actorSide].allyFaintedTurn = state.turn;
  if (target.hp > 0 && actor.passive === "Snatcher" && move.category === "physical" && target.heldItem && !actor.heldItem) {
    if (targetPassive === "Emergency Rations" && !target.emergencyRationsUsed) {
      target.emergencyRationsUsed = true;
      state.log.push(target.name + "'s Emergency Rations prevented Snatcher from stealing its item!");
    } else {
      actor.heldItem = target.heldItem; target.heldItem = ""; target.itemConsumed = false;
      state.log.push(actor.name + "'s Snatcher stole " + actor.heldItem + "!");
    }
  }
  if (move.name === "Disarm" && target.heldItem) {
    if (targetPassive === "Emergency Rations" && !target.emergencyRationsUsed) {
      target.emergencyRationsUsed = true;
      state.log.push(target.name + "'s Emergency Rations prevented Disarm!");
    } else {
      const removed = target.heldItem; target.heldItem = ""; target.itemConsumed = false;
      state.log.push(target.name + " lost its " + removed + " to Disarm!");
    }
  }
  if (target.hp > 0 && targetPassive === "Ricochet" && actor.passive !== "Arcane Veil" && /blast|beam|burst|cannon|wave|surge|ball|bolt|laser|shock|spark|vibration/i.test(move.name)) {
    const recoil = Math.max(1, Math.floor(actor.maxHp / 8));
    actor.hp = Math.max(0, actor.hp - recoil);
    state.log.push(actor.name + " lost " + recoil + " HP to " + target.name + "'s Ricochet!");
  }
  if (!suppressSecondaryEffects && target.hp > 0 && move.name === "Hurl") forceSwitchSide(state, targetSide, "Hurl");
  if (!suppressSecondaryEffects && actor.hp > 0 && ["Round Trip","Vanishing Strike","Circuit"].includes(move.name)) requestPivotSwitch(state, actorSide, move.name);
  if (target.hp > 0 && targetPassive === "Abrasive" && actor.passive !== "Arcane Veil" && move.category === "physical") {
    const chip = Math.max(1, Math.floor(actor.maxHp / 8));
    actor.hp = Math.max(0, actor.hp - chip);
    state.log.push(actor.name + " took " + chip + " contact damage from Abrasive!");
  }
  if (target.hp > 0 && targetPassive === "Toxic Skin" && move.category === "physical" && rng() < 0.3) applyAilment(state, actor, "Poison", target.name + "'s Toxic Skin");
  if (target.hp > 0 && targetPassive === "Poisonous" && /bite|chomp|fang|leech|drain/i.test(move.name)) applyAilment(state, actor, "Poison", target.name + "'s Poisonous");
  if (target.hp > 0 && targetPassive === "Shock" && move.category === "physical" && rng() < 0.3) {
    applyAilment(state, actor, "Stun", target.name + "'s Shock");
  }
  if (target.hp > 0 && /drains? 1\/16 of (?:the opposing|opposing) Eleons'? maximum Health each turn/i.test(move.effect ?? "")) {
    target.leechSeededBy = actorSide;
    state.log.push(target.name + " was seeded and will lose HP each turn!");
  }
  if (target.hp > 0 && move.effect && /chance to (?:lower|raise)/i.test(move.effect)) {
    const chance = Number(move.effect.match(/(\d+)% chance/i)?.[1] ?? 0);
    if (chance && rng() * 100 < chance) applyRecordedEffect(state, actor, target, move);
  } else if (target.hp > 0 && move.effect && /(lowers|raises|boosts|increases|reduces) (?:the user's|the target's|an opponent's|its|their)/i.test(move.effect)) {
    if (!rawPower && !mastery) applyRecordedEffect(state, actor, target, move);
  }
  if (target.hp === 0) {
    state[targetSide].allyFaintedTurn = state.turn;
    if (move.name === "Forage Frenzy") applyStatChange(state, actor, "Attack", 3, move.name);
    state.log.push(`${target.name} was knocked out!`);
    if (state.field?.terrain === "Gale Storm" && state.field.sourceSide === targetSide) state.field = { terrain: null, turns: 0 };
    if (actor.passive === "Victory Lap") applyStatChange(state, actor, "Speed", 1, actor.passive);
    if (state.isPvP) {
      // Keep the defeated Eleon in its active slot until its owner chooses
      // a replacement. Auto-switching here makes the wrong sprite appear to faint.
      if (targetSide === "left") state.needsSwitch = alive(state.left.team);
      else state.needsSwitchRight = alive(state.right.team);
    } else if (targetSide === "right") {
      const replacement = nextAlive(state[targetSide].team, state[targetSide].activeIndex);
      if (replacement >= 0) {
        if (targetPassive === "Soft Served") restoreMemberPp(state[targetSide].team[replacement]);
        state[targetSide].activeIndex = replacement;
        state.log.push("The opposing trainer sent out " + state[targetSide].team[replacement].name + "!");
        applyEntryHazards(state, targetSide, state[targetSide].team[replacement]);
        activateEntryPassive(state, state[targetSide].team[replacement]);
      }
    } else {
      state.needsSwitch = alive(state.left.team);
    }
  }
}
function chooseCpuMove(member, target, difficulty = "standard", rng = Math.random) {
  const available = (member?.moves ?? []).filter(move =>
    move.pp > 0 && (!member.goadingTurns || move.name === member.goadedMove) &&
    !(member.tauntTurns > 0 && (move.category === "status" || move.power == null)) &&
    !(move.name === "Detonate" && target?.hp > target.maxHp * 0.35) &&
    !(move.name === "Destruction Beam" && member.hp <= member.maxHp * 0.5)
  );
  if (!available.length) return { name: "Struggle", type: "Basic", category: "physical", power: 50, accuracy: 100, pp: 1, maxPp: 1, effect: "A last-resort attack. The user takes recoil damage.", struggle: true };
  const safeMoves = available.filter(move => !/takes (?:half|33%|10%) (?:of )?(?:the )?damage dealt/i.test(move.effect ?? ""));
  const candidates = safeMoves.length ? safeMoves : available;
  const ranked = candidates.map(move => {
    if (move.category === "status" || move.power == null) {
      const useful = !target?.status && !member?.status ? 18 : 4;
      const healing = /heals? the user|restores? .*HP/i.test(move.effect ?? "") && member.hp < member.maxHp * 0.65;
      const status = /burn|poison|paraly|sleep|freeze|taunt/i.test(move.effect ?? "") && !target?.status;
      return { move, score: useful + (healing ? 45 : 0) + (status ? 28 : 0) + (Number(move.accuracy) || 100) / 100 };
    }
    const special = move.category === "special" || move.category === "magic";
    const offense = Number(member.stats?.[special ? "magicAttack" : "attack"] ?? member.eleon.baseStats[special ? "magicAttack" : "attack"]) || 1;
    const defense = Number(target?.stats?.[special ? "magicDefense" : "defense"] ?? target?.eleon.baseStats[special ? "magicDefense" : "defense"]) || 1;
    const effectiveness = typeEffectiveness(move.type, target?.eleon.types ?? []);
    const stab = (member.eleon.types ?? []).includes(move.type) ? 1.5 : 1;
    const accuracy = move.accuracy == null ? 1 : Math.max(0, Number(move.accuracy)) / 100;
    let score = Number(move.power) * accuracy * effectiveness * stab * offense / Math.max(1, defense);
    if (difficulty === "expert" && effectiveness >= 2 && score >= target.hp) score *= 1.65;
    if (difficulty === "expert" && /usually goes first|usually moves first|always goes first/i.test(move.effect ?? "")) score *= 1.08;
    return { move, score };
  }).sort((a, b) => b.score - a.score);
  if (difficulty === "easy" && ranked.length > 1) return ranked[Math.floor(rng() * Math.min(3, ranked.length))]?.move ?? ranked[0].move;
  return ranked[0]?.move ?? null;
}

function recordTurnActionSnapshot(state, side, logStart, moveName) {
  const snapshot = structuredClone(state);
  delete snapshot.actionSnapshots;
  const actor = state[side]?.team?.[state[side]?.activeIndex];
  state.actionSnapshots.push({ kind: "move", side, actorName: actor?.name || null, moveName: moveName || null, log: state.log.slice(logStart), state: snapshot });
}

export function resolveShowdownTurn(battle, action, level = 50, roll = null, rng = Math.random) {
  if (battle.finished) return battle;
  const next = structuredClone(battle);
  next.actionSnapshots = [];
  next.log.push(`— TURN ${next.turn} —`);
  const player = next.left.team[next.left.activeIndex];
  const requested = action ?? {};
  if (requested.type === "switch") {
    if (next.deadlockTurns > 0 && player.hp > 0) {
      next.log.push("Deadlock prevents switching!");
      return next;
    }
    if (player.bindTurns > 0 || player.soulBoundBy || player.cannotSwitch) {
      next.log.push(player.name + " is trapped and cannot switch out!");
      return next;
    }
    const replacement = next.left.team[Number(requested.index)];
    if (!replacement || replacement.hp <= 0 || Number(requested.index) === next.left.activeIndex) return battle;
    next.left.activeIndex = Number(requested.index);
    if (player.sleepyTurns > 0) { player.sleepyTurns = 0; player.sleepySetTurn = null; }
    player.chargingMove = null;
    player.chargeTurnsRemaining = 0;
    player.maintenanceActive = false;
    const boundOpponent = next.right.team[next.right.activeIndex];
    if (boundOpponent?.soulBoundBy === "left") boundOpponent.soulBoundBy = null;
    if (boundOpponent?.bindSource === "left") {
      boundOpponent.bindTurns = 0;
      boundOpponent.bindSource = null;
      next.log.push(boundOpponent.name + " was released from Vine Bind.");
    }
    applyEntryHazards(next, "left", next.left.team[next.left.activeIndex]);
    activateEntryPassive(next, next.left.team[next.left.activeIndex]);
    if (player.passive === "Recompose") {
      const healing = Math.min(player.maxHp - player.hp, Math.floor(player.maxHp / 3));
      player.hp += healing;
      if (healing > 0) next.log.push(player.name + "'s Recompose restored " + healing + " HP!");
    }
    if (player.passive === "Shed Away") player.status = null;
    next.needsSwitch = false;
    next.log.push(`Come back, ${player.name}! Go, ${replacement.name}!`);
    if (battle.needsSwitch) {
      next.log.push("Choose a move for your new active Eleon.");
      next.turn += 1;
      next.finished = !alive(next.right.team);
      return next;
    }
    const enemy = next.right.team[next.right.activeIndex];
    const enemyMove = enemy.chargingMove ? enemy.moves.find(item => item.name === enemy.chargingMove) : chooseCpuMove(enemy, next.left.team[next.left.activeIndex], next.aiDifficulty, rng);
    if (enemyMove) useMove(next, "right", enemyMove, level, roll, rng);
  } else {
    if (battle.needsSwitch) return battle;
    const availableMoves = player.moves.filter(item => item.pp > 0);
    const hasUsableMove = availableMoves.some(item => !(player.tauntTurns > 0 && (item.category === "status" || item.power == null)));
    let move = requested.type === "struggle" && !hasUsableMove
      ? { name: "Struggle", type: "Basic", category: "physical", power: 50, accuracy: 100, pp: 1, maxPp: 1, effect: "A last-resort attack. The user takes recoil damage.", struggle: true }
      : player.moves.find(item => item.name === requested.move && item.pp > 0);
    if (player.chargingMove) move = player.moves.find(item => item.name === player.chargingMove) ?? move;
    if (!move) return battle;
    const enemy = next.right.team[next.right.activeIndex];
    const enemyMove = enemy.chargingMove ? enemy.moves.find(item => item.name === enemy.chargingMove) : chooseCpuMove(enemy, player, next.aiDifficulty, rng);
    const playerPriority = movePriorityValue(move, player);
    const enemyPriority = movePriorityValue(enemyMove, enemy);
    const playerSpeed = stageStat(player, "speed", next.field);
    const enemySpeed = stageStat(enemy, "speed", next.field);
    const speedTie = playerSpeed === enemySpeed;
    const playerFirst = playerPriority !== enemyPriority
      ? playerPriority > enemyPriority
      : speedTie
        ? rng() < 0.5
        : (next.field?.terrain === "Temporal Warp" ? playerSpeed < enemySpeed : playerSpeed > enemySpeed);
    const actions = playerFirst
      ? [["left", move], ["right", enemyMove]]
      : [["right", enemyMove], ["left", move]];
    for (const [side, chosen] of actions) {
      if (next.finished || next.needsSwitch) break;
      const opposingSide = side === "left" ? "right" : "left";
      const active = next[side].team[next[side].activeIndex];
      const opposing = next[opposingSide].team[next[opposingSide].activeIndex];
      const opposingIndexBefore = next[opposingSide].activeIndex;
      const actionLogStart = next.log.length;
      let moveExecuted = false;
      if (active?.hp > 0 && opposing?.hp > 0 && chosen) {
        if (active.goadingTurns > 0 && chosen.name !== active.goadedMove) next.log.push(active.name + " is goaded; " + chosen.name + " failed! " + active.name + " must use " + active.goadedMove + ".");
        else if (active.tauntTurns > 0 && (chosen.category === "status" || chosen.power == null)) next.log.push(active.name + " is taunted and must use an attacking move!");
        else {
          useMove(next, side, chosen, level, roll, rng);
          moveExecuted = true;
        }
      }
      if (moveExecuted) recordTurnActionSnapshot(next, side, actionLogStart, chosen?.name);
      // A replacement sent out after a knockout does not get to act in the same turn.
      if (side === "left" && next.right.activeIndex !== opposingIndexBefore) break;
    }
  }
  applyEndTurnEffects(next, rng);
  for (const side of ["left", "right"]) {
    const active = next[side].team[next[side].activeIndex];
    if (active?.forceSwitch && alive(next[side].team)) {
      active.forceSwitch = false;
      forceSwitchSide(next, side, "Spike Berry");
    }
    if (active?.passive === "Weasel Out" && active.hp > 0 && active.hp <= active.maxHp * 0.5 && alive(next[side].team)) {
      if (side === "left") {
        next.needsSwitch = true;
        next.log.push(active.name + "'s Weasel Out forced a switch!");
      } else {
        const replacement = nextAlive(next.right.team, next.right.activeIndex);
        if (replacement >= 0) {
          next.right.activeIndex = replacement;
          next.log.push(active.name + "'s Weasel Out sent out " + next.right.team[replacement].name + "!");
          applyEntryHazards(next, "right", next.right.team[replacement]);
          activateEntryPassive(next, next.right.team[replacement]);
        }
      }
    }
  }
  if (next.field?.turns > 0) {
    next.field.turns -= 1;
    if (next.field.turns === 0) { next.log.push("The " + next.field.terrain + " battlefield condition ended."); next.field.terrain = null; }
  }
  for (const side of ["left", "right"]) {
    const active = next[side].team[next[side].activeIndex];
    if (active && active.hp <= 0) {
      if (side === "left" && alive(next.left.team)) {
        next.needsSwitch = true;
      } else if (side === "right") {
        const replacement = next.right.team.findIndex(member => member.hp > 0);
        if (replacement >= 0) {
          next.right.activeIndex = replacement;
          next.log.push("The opposing trainer sent out " + next.right.team[replacement].name + "!");
          applyEntryHazards(next, "right", next.right.team[replacement]);
          activateEntryPassive(next, next.right.team[replacement]);
        }
      }
    }
  }
  if (!alive(next.left.team) || !alive(next.right.team)) {
    next.finished = true;
    next.needsSwitch = false;
    next.log.push(alive(next.left.team) ? "You won the battle!" : "You lost the battle!");
  } else if (!next.needsSwitch) {
    next.turn += 1;
  }
  return next;
}


function pvpSwitch(state, side, index) {
  const sideState = state[side];
  const active = sideState.team[sideState.activeIndex];
  const replacement = sideState.team[Number(index)];
  const logStart = state.log.length;
  const beforeState = structuredClone(state);
  delete beforeState.actionSnapshots;
  if (!replacement || replacement.hp <= 0 || Number(index) === sideState.activeIndex) return false;
  if (state.deadlockTurns > 0 && active?.hp > 0) {
    state.log.push("Deadlock prevents switching!");
    return false;
  }
  if (active?.hp > 0 && (active?.bindTurns > 0 || active?.soulBoundBy || active?.cannotSwitch)) {
    state.log.push(active.name + " is trapped and cannot switch out!");
    return false;
  }
  sideState.activeIndex = Number(index);
  if (active?.sleepyTurns > 0) { active.sleepyTurns = 0; active.sleepySetTurn = null; }
  if (active) { active.chargingMove = null; active.chargeTurnsRemaining = 0; active.maintenanceActive = false; }
  const otherSide = side === "left" ? "right" : "left";
  const boundOpponent = state[otherSide].team[state[otherSide].activeIndex];
  if (boundOpponent?.soulBoundBy === side) boundOpponent.soulBoundBy = null;
  if (boundOpponent?.bindSource === side) {
    boundOpponent.bindTurns = 0;
    boundOpponent.bindSource = null;
    state.log.push(boundOpponent.name + " was released from Vine Bind.");
  }
  applyEntryHazards(state, side, replacement);
  activateEntryPassive(state, replacement);
  if (active?.hp > 0 && active?.passive === "Recompose") {
    const healing = Math.min(active.maxHp - active.hp, Math.floor(active.maxHp / 3));
    active.hp += healing;
    if (healing > 0) state.log.push(active.name + "'s Recompose restored " + healing + " HP!");
  }
  if (active?.hp > 0 && active?.passive === "Shed Away") active.status = null;
  if (side === "left") state.needsSwitch = false;
  else state.needsSwitchRight = false;
  if (state.pivotPending?.side === side) delete state.pivotPending;
  state.log.push("Come back, " + active.name + "! Go, " + replacement.name + "!");
  const snapshot = structuredClone(state);
  delete snapshot.actionSnapshots;
  state.actionSnapshots.push({
    kind: "switch", side, actorName: active?.name || null,
    targetName: replacement.name, beforeState, log: state.log.slice(logStart), state: snapshot
  });
  return true;
}

function pvpSelectedMove(member, action) {
  if (!member || action?.type === "switch") return null;
  const available = member.moves.filter(item => item.pp > 0);
  const hasUsableMove = available.some(item => !(member.tauntTurns > 0 && (item.category === "status" || item.power == null)));
  let selected = action?.type === "struggle" && !hasUsableMove
    ? { name: "Struggle", type: "Basic", category: "physical", power: 50, accuracy: 100, pp: 1, maxPp: 1, effect: "A last-resort attack. The user takes recoil damage.", struggle: true }
    : member.moves.find(item => item.name === action?.move && item.pp > 0);
  if (member.chargingMove) selected = member.moves.find(item => item.name === member.chargingMove) ?? selected;
  return selected ?? null;
}

function applyPvPEndOfTurn(next, rng) {
  applyEndTurnEffects(next, rng);
  for (const side of ["left", "right"]) {
    const active = next[side].team[next[side].activeIndex];
    if (active?.forceSwitch && alive(next[side].team)) {
      active.forceSwitch = false;
      forceSwitchSide(next, side, "Spike Berry");
    }
    if (active?.passive === "Weasel Out" && active.hp > 0 && active.hp <= active.maxHp * 0.5 && alive(next[side].team)) {
      const replacement = nextAlive(next[side].team, next[side].activeIndex);
      if (replacement >= 0) {
        next[side].activeIndex = replacement;
        next.log.push(active.name + "'s Weasel Out sent out " + next[side].team[replacement].name + "!");
        applyEntryHazards(next, side, next[side].team[replacement]);
        activateEntryPassive(next, next[side].team[replacement]);
      }
    }
  }
  if (next.field?.turns > 0) {
    next.field.turns -= 1;
    if (next.field.turns === 0) {
      next.log.push("The " + next.field.terrain + " battlefield condition ended.");
      next.field.terrain = null;
    }
  }
}

export function resolveShowdownPvPTurn(battle, leftAction, rightAction, level = 50, roll = null, rng = Math.random) {
  if (battle.finished) return battle;
  const next = structuredClone(battle);
  next.actionSnapshots = [];
  next.log.push(`— TURN ${next.turn} —`);
  next.isPvP = true;
  const actions = { left: leftAction ?? {}, right: rightAction ?? {} };

  for (const side of ["left", "right"]) {
    const forced = side === "left" ? next.needsSwitch : next.needsSwitchRight;
    if (forced && actions[side].type !== "switch") {
      next.log.push((side === "left" ? "Your" : "The opposing") + " active Eleon must switch before continuing!");
      return next;
    }
  }

  // A forced replacement is its own Battle Lab-style phase. The other
  // player waits; their queued move must not hit the newly sent-out Eleon.
  const forcedAtStart = {
    left: Boolean(next.needsSwitch || next.left.team[next.left.activeIndex]?.hp <= 0),
    right: Boolean(next.needsSwitchRight || next.right.team[next.right.activeIndex]?.hp <= 0)
  };
  if (forcedAtStart.left || forcedAtStart.right) {
    for (const side of ["left", "right"]) {
      if (forcedAtStart[side] && actions[side].type !== "switch") {
        next.log.push((side === "left" ? "Your" : "The opposing") + " active Eleon must switch before continuing!");
        return next;
      }
    }
    for (const side of ["left", "right"]) {
      if (forcedAtStart[side] && !pvpSwitch(next, side, actions[side].index)) {
        throw new Error("That replacement is not legal. Choose a living Eleon on your bench.");
      }
    }
    const deferredPivotAction = next.pendingPivotAction;
    delete next.pendingPivotAction;
    if (deferredPivotAction?.side) {
      const side = deferredPivotAction.side;
      const opposingSide = side === "left" ? "right" : "left";
      const actor = next[side].team[next[side].activeIndex];
      const target = next[opposingSide].team[next[opposingSide].activeIndex];
      const chosen = pvpSelectedMove(actor, deferredPivotAction.action);
      const actionLogStart = next.log.length;
      let moveExecuted = false;
      if (actor?.hp > 0 && target?.hp > 0 && chosen) {
        if (actor.tauntTurns > 0 && (chosen.category === "status" || chosen.power == null)) next.log.push(actor.name + " is taunted and must use an attacking move!");
        else {
          useMove(next, side, chosen, level, roll, rng);
          moveExecuted = true;
        }
      }
      if (moveExecuted) recordTurnActionSnapshot(next, side, actionLogStart, chosen.name);
      applyPvPEndOfTurn(next, rng);
    }
    for (const side of ["left", "right"]) {
      const active = next[side].team[next[side].activeIndex];
      const hasLivingMember = alive(next[side].team);
      if (active?.hp <= 0 && hasLivingMember) {
        if (side === "left") next.needsSwitch = true;
        else next.needsSwitchRight = true;
      }
    }
    if (!alive(next.left.team) || !alive(next.right.team)) {
      next.finished = true;
      next.needsSwitch = false;
      next.needsSwitchRight = false;
      next.log.push(alive(next.left.team) ? "Player 1 won the battle!" : "Player 2 won the battle!");
    } else if (!next.needsSwitch && !next.needsSwitchRight) {
      next.turn += 1;
    }
    return next;
  }

  // Switching during a normal turn happens before either selected move.
  for (const side of ["left", "right"]) {
    if (actions[side].type === "switch" && !pvpSwitch(next, side, actions[side].index)) {
      throw new Error("That switch is not legal. Choose a living Eleon on your bench.");
    }
  }

  const selected = {};
  for (const side of ["left", "right"]) {
    const forced = side === "left" ? next.needsSwitch : next.needsSwitchRight;
    if (!forced) selected[side] = pvpSelectedMove(next[side].team[next[side].activeIndex], actions[side]);
  }
  const left = next.left.team[next.left.activeIndex];
  const right = next.right.team[next.right.activeIndex];
  const leftMove = selected.left;
  const rightMove = selected.right;
  if (leftMove && rightMove) {
    const leftPriority = movePriorityValue(leftMove, left);
    const rightPriority = movePriorityValue(rightMove, right);
    const leftSpeed = stageStat(left, "speed", next.field);
    const rightSpeed = stageStat(right, "speed", next.field);
    const leftFirst = leftPriority !== rightPriority
      ? leftPriority > rightPriority
      : leftSpeed === rightSpeed ? rng() < 0.5
      : (next.field?.terrain === "Temporal Warp" ? leftSpeed < rightSpeed : leftSpeed > rightSpeed);
    const order = leftFirst ? [["left", leftMove], ["right", rightMove]] : [["right", rightMove], ["left", leftMove]];
    for (const [side, chosen] of order) {
      if (next.finished || next.needsSwitch || next.needsSwitchRight) break;
      const opposingSide = side === "left" ? "right" : "left";
      const active = next[side].team[next[side].activeIndex];
      const opposing = next[opposingSide].team[next[opposingSide].activeIndex];
      const opposingIndexBefore = next[opposingSide].activeIndex;
      const actionLogStart = next.log.length;
      let moveExecuted = false;
      if (active?.hp > 0 && opposing?.hp > 0 && chosen) {
        if (active.goadingTurns > 0 && chosen.name !== active.goadedMove) next.log.push(active.name + " is goaded; " + chosen.name + " failed! " + active.name + " must use " + active.goadedMove + ".");
        else if (active.tauntTurns > 0 && (chosen.category === "status" || chosen.power == null)) next.log.push(active.name + " is taunted and must use an attacking move!");
        else {
          useMove(next, side, chosen, level, roll, rng);
          moveExecuted = true;
        }
      }
      if (moveExecuted) recordTurnActionSnapshot(next, side, actionLogStart, chosen?.name);
      // A pivoting move pauses for the user's replacement. Preserve the
      // opponent's submitted move so it can hit the new entrant.
      if (next.pivotPending?.side === side && selected[opposingSide] && next[opposingSide].team[next[opposingSide].activeIndex]?.hp > 0) {
        next.pendingPivotAction = { side: opposingSide, action: structuredClone(actions[opposingSide]) };
      }
      // A knocked-out active Eleon cannot use its already-selected move after being replaced.
      if (next[opposingSide].activeIndex !== opposingIndexBefore) break;
    }
  } else {
    for (const side of ["left", "right"]) {
      const chosen = selected[side];
      const active = next[side].team[next[side].activeIndex];
      const opposingSide = side === "left" ? "right" : "left";
      const opposing = next[opposingSide].team[next[opposingSide].activeIndex];
      const actionLogStart = next.log.length;
      if (active?.hp > 0 && opposing?.hp > 0 && chosen) {
        useMove(next, side, chosen, level, roll, rng);
        recordTurnActionSnapshot(next, side, actionLogStart, chosen.name);
      }
    }
  }

  // A pivot turn is still in progress while the opponent's submitted move is deferred.
  // Finish residual effects and field timers only after that move resolves against the replacement.
  if (!next.pendingPivotAction) applyPvPEndOfTurn(next, rng);
  // In PvP, never choose a replacement automatically. Pause the match
  // and let the player whose active Eleon fainted select their own next team member.
  for (const side of ["left", "right"]) {
    const active = next[side].team[next[side].activeIndex];
    if (active && active.hp <= 0 && alive(next[side].team)) {
      if (side === "left") next.needsSwitch = true;
      else next.needsSwitchRight = true;
    }
  }
  if (!alive(next.left.team) || !alive(next.right.team)) {
    next.finished = true;
    next.needsSwitch = false;
    next.needsSwitchRight = false;
    next.log.push(alive(next.left.team) ? "Player 1 won the battle!" : "Player 2 won the battle!");
  } else if (!next.needsSwitch && !next.needsSwitchRight) {
    next.turn += 1;
  }
  return next;
}

export function getActiveMember(side) {
  return side.team[side.activeIndex] ?? null;
}

/** Returns the sides whose active Eleon went from alive to fainted during a resolved turn. */
export function getKnockedOutActiveSides(before, after) {
  return ["left", "right"].filter(side => {
    const activeIndex = before?.[side]?.activeIndex;
    const previous = before?.[side]?.team?.[activeIndex];
    const current = after?.[side]?.team?.[activeIndex];
    return Boolean(previous && current && previous.hp > 0 && current.hp <= 0);
  });
}
