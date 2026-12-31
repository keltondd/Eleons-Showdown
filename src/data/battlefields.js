export const BATTLEFIELDS = [
  { id: "verdant", name: "Verdant Wilds", detail: "Ancient forest · drifting spores" },
  { id: "volcanic", name: "Ashen Caldera", detail: "Volcanic basin · falling embers" },
  { id: "glacial", name: "Frostfall Expanse", detail: "Frozen plain · icy haze" },
  { id: "ruins", name: "Forgotten Ruins", detail: "Overgrown temple · broken pillars" },
  { id: "crystal", name: "Prism Cavern", detail: "Crystal grotto · refracted light" },
  { id: "coastal", name: "Tidal Reach", detail: "Coastal shelf · rolling mist" },
  { id: "sky", name: "Stormspire Summit", detail: "Skybound arena · distant lightning" },
  { id: "abyss", name: "Abyssal Hollow", detail: "Shadowed wasteland · eerie glow" },
  { id: "moonlit", name: "Moonlit Sanctuary", detail: "Quiet shrine · silver moonlight" },
  { id: "neon", name: "Neon District", detail: "Midnight city · glowing skyline" },
  { id: "dunes", name: "Sunscar Dunes", detail: "Golden desert · drifting sand" },
  { id: "sakura", name: "Sakura Crossing", detail: "Blossom garden · falling petals" },
  { id: "obsidian", name: "Obsidian Forge", detail: "Dark volcanic glass · molten seams" },
  { id: "aurora", name: "Aurora Fields", detail: "Northern lights · frozen horizon" },
  { id: "meadow", name: "Wildflower Meadow", detail: "Open grassland · warm sunlight" },
  { id: "clockwork", name: "Clockwork Hall", detail: "Ancient mechanism · brass details" }
];

export function nextBattlefield(currentId, random = Math.random) {
  const choices = BATTLEFIELDS.filter(arena => arena.id !== currentId);
  return choices[Math.floor(random() * choices.length)] ?? BATTLEFIELDS[0];
}

// Both players derive the same online arena from the shared room/match ID.
export function getOnlineBattlefield(matchId, isRanked = false) {
  const key = String(matchId || (isRanked ? "ranked-default" : "friendly-default"));
  let hash = isRanked ? 2166136261 : 5381;
  for (let index = 0; index < key.length; index += 1) {
    hash = isRanked
      ? Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0
      : ((hash << 5) + hash + key.charCodeAt(index)) >>> 0;
  }
  return BATTLEFIELDS[hash % BATTLEFIELDS.length];
}
