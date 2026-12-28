export const NATURES = [
  { name: "Adamant", up: "attack", down: "magicAttack" },
  { name: "Bashful", up: null, down: null },
  { name: "Bold", up: "defense", down: "attack" },
  { name: "Brave", up: "attack", down: "speed" },
  { name: "Calm", up: "magicDefense", down: "attack" },
  { name: "Careful", up: "magicDefense", down: "magicAttack" },
  { name: "Docile", up: null, down: null },
  { name: "Gentle", up: "magicDefense", down: "defense" },
  { name: "Hardy", up: null, down: null },
  { name: "Hasty", up: "speed", down: "defense" },
  { name: "Impish", up: "defense", down: "magicAttack" },
  { name: "Jolly", up: "speed", down: "magicAttack" },
  { name: "Lax", up: "defense", down: "magicDefense" },
  { name: "Lonely", up: "attack", down: "defense" },
  { name: "Mild", up: "magicAttack", down: "defense" },
  { name: "Modest", up: "magicAttack", down: "attack" },
  { name: "Naive", up: "speed", down: "magicDefense" },
  { name: "Naughty", up: "attack", down: "magicDefense" },
  { name: "Quiet", up: "magicAttack", down: "speed" },
  { name: "Quirky", up: null, down: null },
  { name: "Rash", up: "magicAttack", down: "magicDefense" },
  { name: "Relaxed", up: "defense", down: "speed" },
  { name: "Sassy", up: "magicDefense", down: "speed" },
  { name: "Serious", up: null, down: null },
  { name: "Timid", up: "speed", down: "attack" }
];
export const NATURE_STAT_LABELS = {
  attack: "Attack", defense: "Defense", magicAttack: "Magic Attack",
  magicDefense: "Magic Defense", speed: "Speed"
};
export function getNatureMultiplier(natureName, stat) {
  const nature = NATURES.find(entry => entry.name === natureName);
  if (!nature) return 1;
  if (nature.up === stat) return 1.1;
  if (nature.down === stat) return 0.9;
  return 1;
}
export function getNatureDescription(natureName) {
  const nature = NATURES.find(entry => entry.name === natureName);
  if (!nature || !nature.up) return "No stat changes";
  return "+10% " + NATURE_STAT_LABELS[nature.up] + " · −10% " + NATURE_STAT_LABELS[nature.down];
}
