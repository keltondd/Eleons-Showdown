export const EMPTY_TEAM = Array.from({ length: 6 }, (_, index) => ({ slot: index + 1, eleon: null, moves: [] }));

export function normalizeTeamSlots(value) {
  const source = Array.isArray(value) ? value : [];
  const bySlot = new Map();
  source.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const requested = Number(raw.slot);
    const slot = Number.isInteger(requested) && requested >= 1 && requested <= 6 ? requested : index + 1;
    if (slot > 6 || bySlot.has(slot)) return;
    const eleon = raw.eleon && typeof raw.eleon === "object" && !Array.isArray(raw.eleon) ? raw.eleon : null;
    const moves = Array.isArray(raw.moves) ? raw.moves.filter(move => typeof move === "string" && move.trim()).slice(0, 4) : [];
    bySlot.set(slot, { slot, eleon, moves });
  });
  return Array.from({ length: 6 }, (_, index) => bySlot.get(index + 1) ?? { slot: index + 1, eleon: null, moves: [] });
}

export function normalizeSavedTeams(value, legacySlots, legacyName = "My Showdown Team") {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set();
  const teams = source.filter(item => item && typeof item === "object" && !Array.isArray(item)).map((item, index) => {
    let id = typeof item.id === "string" && item.id.trim() ? item.id : `recovered-team-${index + 1}`;
    if (seen.has(id)) id = `${id}-recovered-${index + 1}`;
    seen.add(id);
    return {
      id,
      name: typeof item.name === "string" && item.name.trim() ? item.name : "Untitled Team",
      slots: normalizeTeamSlots(Array.isArray(item.slots) ? item.slots : legacySlots)
    };
  });
  if (teams.length) return teams;
  return [{
    id: "team-1",
    name: typeof legacyName === "string" && legacyName.trim() ? legacyName : "My Showdown Team",
    slots: normalizeTeamSlots(legacySlots)
  }];
}
