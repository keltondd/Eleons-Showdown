export function parseShowdownTeamText(value) {
  const sets = [];
  let current = null;
  for (const raw of String(value ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) {
      if (!line && current) { sets.push(current); current = null; }
      continue;
    }
    if (/^[-*]\s*/.test(line) && current) {
      current.moves.push(line.replace(/^[-*]\s*/, "").trim());
      continue;
    }
    if (/^ability\s*:/i.test(line) && current) {
      current.ability = line.split(":").slice(1).join(":").trim();
      continue;
    }
    if (/^item\s*:/i.test(line) && current) {
      current.item = line.split(":").slice(1).join(":").trim();
      continue;
    }
    if (/^nature\s*:/i.test(line) && current) {
      current.nature = line.split(":").slice(1).join(":").trim();
      continue;
    }
    if (/^ivs\s*:/i.test(line) && current) {
      const ivs = {};
      const statKeys = { hp: "hp", attack: "attack", defense: "defense", magicattack: "magicAttack", magicdefense: "magicDefense", speed: "speed" };
      for (const match of line.split(":").slice(1).join(":").matchAll(/(\d+)\s+(hp|attack|defense|magicAttack|magicDefense|speed)/gi)) ivs[statKeys[match[2].toLowerCase()]] = Number(match[1]);
      current.ivs = ivs;
      continue;
    }
    if (/^training\s*points?\s*:/i.test(line) && current) {
      const trainingPoints = {};
      const statKeys = { hp: "hp", attack: "attack", defense: "defense", magicattack: "magicAttack", magicdefense: "magicDefense", speed: "speed" };
      for (const match of line.split(":").slice(1).join(":").matchAll(/(\d+)\s+(hp|attack|defense|magicAttack|magicDefense|speed)/gi)) trainingPoints[statKeys[match[2].toLowerCase()]] = Number(match[1]);
      current.trainingPoints = trainingPoints;
      continue;
    }
    if (/^(level|tera type|evs)\s*:/i.test(line)) continue;
    if (current) sets.push(current);
    current = { moves: [] };
    const parts = line.split("@");
    current.name = parts[0].trim();
    if (parts[1]) current.item = parts.slice(1).join("@").trim();
  }
  if (current) sets.push(current);
  return sets;
}
