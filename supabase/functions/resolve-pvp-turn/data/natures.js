export const NATURES = [
  { name: "Brooding", up: "magicAttack", down: "speed" },
  { name: "Centered", up: null, down: null },
  { name: "Curious", up: null, down: null },
  { name: "Disciplined", up: null, down: null },
  { name: "Focused", up: "attack", down: "speed" },
  { name: "Gritty", up: "attack", down: "magicAttack" },
  { name: "Headstrong", up: "attack", down: "defense" },
  { name: "Imaginative", up: "magicAttack", down: "attack" },
  { name: "Inspired", up: "speed", down: "defense" },
  { name: "Nestled", up: "defense", down: "attack" },
  { name: "Patient", up: "magicDefense", down: "attack" },
  { name: "Pensive", up: "magicAttack", down: "defense" },
  { name: "Perceptive", up: "magicDefense", down: "defense" },
  { name: "Realist", up: "defense", down: "magicAttack" },
  { name: "Reserved", up: "magicDefense", down: "speed" },
  { name: "Restless", up: "speed", down: "attack" },
  { name: "Risktaker", up: "attack", down: "magicDefense" },
  { name: "Settled", up: null, down: null },
  { name: "Skittish", up: "speed", down: "magicDefense" },
  { name: "Sluggish", up: "defense", down: "speed" },
  { name: "Sprightly", up: "speed", down: "magicAttack" },
  { name: "Stalwart", up: "defense", down: "magicDefense" },
  { name: "Steady", up: null, down: null },
  { name: "Stubborn", up: "magicDefense", down: "magicAttack" },
  { name: "Volatile", up: "magicAttack", down: "magicDefense" }
];
export const NATURE_STAT_LABELS = {
  attack: "Attack", defense: "Defense", magicAttack: "Magic Attack",
  magicDefense: "Magic Defense", speed: "Speed"
};

// Convert legacy Pokémon-style nature names already stored by older team builds
// to the matching in-game Eleons nature (same raised/lowered stat pair).
const LEGACY_NATURES = {
  Adamant: "Gritty", Bashful: "Centered", Bold: "Nestled", Brave: "Focused",
  Calm: "Patient", Careful: "Stubborn", Docile: "Curious", Gentle: "Perceptive",
  Hardy: "Steady", Hasty: "Inspired", Impish: "Realist", Jolly: "Sprightly",
  Lax: "Stalwart", Lonely: "Headstrong", Mild: "Pensive", Modest: "Imaginative",
  Naive: "Skittish", Naughty: "Risktaker", Quiet: "Brooding", Quirky: "Settled",
  Rash: "Volatile", Relaxed: "Sluggish", Sassy: "Reserved", Serious: "Disciplined",
  Timid: "Restless"
};
export function normalizeNatureName(name) {
  if (NATURES.some(entry => entry.name === name)) return name;
  return LEGACY_NATURES[name] || "Steady";
}
export function getNatureMultiplier(natureName, stat) {
  const nature = NATURES.find(entry => entry.name === normalizeNatureName(natureName));
  if (!nature) return 1;
  if (nature.up === stat) return 1.1;
  if (nature.down === stat) return 0.9;
  return 1;
}
export function getNatureDescription(natureName) {
  const nature = NATURES.find(entry => entry.name === normalizeNatureName(natureName));
  if (!nature || !nature.up) return "No stat changes";
  return "+10% " + NATURE_STAT_LABELS[nature.up] + " · −10% " + NATURE_STAT_LABELS[nature.down];
}

export function getNatureShortDescription(natureName) {
  const nature = NATURES.find(entry => entry.name === normalizeNatureName(natureName));
  if (!nature || !nature.up) return "No changes";
  const short = { attack: "Attack", defense: "Defense", magicAttack: "M. Attack", magicDefense: "M. Defense", speed: "Speed" };
  return "+" + short[nature.up] + " −" + short[nature.down];
}
