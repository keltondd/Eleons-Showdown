import starterData from "../data/eleons.json" with { type: "json" };
import heldItemCatalog from "../data/items.json" with { type: "json" };
import { normalizeNatureName } from "../data/natures.js";

const canonicalEleons = new Map(starterData.eleons.map(eleon => [eleon.id, eleon]));
const validItems = new Set(heldItemCatalog.items.map(item => item.name));

export function canonicalizeTeam(team, { min = 1, max = 6 } = {}) {
  if (!Array.isArray(team) || team.length < min || team.length > max) {
    throw new Error("The submitted team size is invalid.");
  }
  return team.map((slot, index) => {
    const supplied = slot?.eleon ?? slot;
    const canonical = canonicalEleons.get(String(supplied?.id ?? ""));
    if (!canonical || !canonical.baseStats || !Array.isArray(canonical.learnset)) {
      throw new Error("Unknown or incomplete Eleon in team slot " + (index + 1) + ".");
    }
    const moveNames = Array.isArray(slot?.moves) ? slot.moves.map(name => String(name)) : [];
    if (moveNames.length > 4 || new Set(moveNames.map(name => name.toLowerCase())).size !== moveNames.length) {
      throw new Error(canonical.name + " has an invalid or duplicate moveset.");
    }
    const legalMoves = new Set(canonical.learnset.map(move => String(move.name).toLowerCase()));
    if (moveNames.some(name => !legalMoves.has(name.toLowerCase()))) {
      throw new Error(canonical.name + " has a move outside its recorded learnset.");
    }
    const requestedAbility = String(slot?.ability ?? supplied?.passive ?? canonical.passive ?? "").trim();
    const requestedAbilityKey = requestedAbility.toLowerCase();
    const speciesAbilities = [canonical.passive, canonical.hiddenPassive].filter(Boolean);
    const canonicalAbility = speciesAbilities.find(name => name.toLowerCase() === requestedAbilityKey) || "";
    if (requestedAbility && !canonicalAbility) {
      throw new Error(requestedAbility + " is not a recorded ability for " + canonical.name + ".");
    }
    const heldItem = String(slot?.heldItem ?? supplied?.heldItem ?? "");
    if (heldItem && !validItems.has(heldItem)) throw new Error(heldItem + " is not a recorded held item.");
    const nature = normalizeNatureName(String(slot?.nature ?? supplied?.nature ?? "Steady"));
    const ivSource = slot?.ivs ?? supplied?.ivs ?? {};
    const ivs = Object.fromEntries(["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"].map(key => {
      const raw = Number(ivSource[key] ?? 31);
      if (!Number.isInteger(raw) || raw < 0 || raw > 31) throw new Error(canonical.name + " has an invalid " + key + " IV (must be 0–31).");
      return [key, raw];
    }));
    const trainingPointSource = slot?.trainingPoints ?? supplied?.trainingPoints ?? {};
    const trainingPoints = Object.fromEntries(["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"].map(key => {
      const raw = Number(trainingPointSource[key] ?? 0);
      if (!Number.isInteger(raw) || raw < 0 || raw > 28) {
        throw new Error(canonical.name + " has an invalid " + key + " training point allocation (must be 0–28).");
      }
      return [key, raw];
    }));
    if (Object.values(trainingPoints).reduce((sum, value) => sum + value, 0) > 60) {
      throw new Error(canonical.name + " exceeds the 60 total training point limit.");
    }
    const eleon = { ...canonical, passive: canonicalAbility || canonical.passive || "", heldItem, nature, ivs, trainingPoints };
    return { eleon, moves: moveNames, heldItem, nature, ivs, trainingPoints };
  });
}
