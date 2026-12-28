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
    if (/^(level|tera type|evs|ivs)\s*:/i.test(line)) continue;
    if (current) sets.push(current);
    current = { moves: [] };
    const parts = line.split("@");
    current.name = parts[0].trim();
    if (parts[1]) current.item = parts.slice(1).join("@").trim();
  }
  if (current) sets.push(current);
  return sets;
}
