/**
 * ELEONS SHOWDOWN battle primitives.
 *
 * These helpers intentionally do not encode unverified Eleons rules.
 * Supply a source-verified damage formula/type chart before enabling ranked play.
 */

export const TEAM_SIZE = 6;
export const MOVES_PER_ELEON = 4;

export function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

export function hpPercent(currentHp, maxHp) {
  const maximum = Number(maxHp);
  if (!Number.isFinite(maximum) || maximum <= 0) return 0;
  return clamp((Number(currentHp) / maximum) * 100, 0, 100);
}

export function damageAsPercent(damage, maxHp) {
  const maximum = Number(maxHp);
  if (!Number.isFinite(maximum) || maximum <= 0) return 0;
  return Math.max(0, Number(damage) || 0) / maximum * 100;
}

export function hitsToKnockOut(currentHp, damagePerHit) {
  const hp = Number(currentHp);
  const damage = Number(damagePerHit);
  if (!Number.isFinite(hp) || hp <= 0) return 0;
  if (!Number.isFinite(damage) || damage <= 0) return null;
  return Math.ceil(hp / damage);
}

export function calculateDamageRange({ baseDamage, modifier = 1, minRoll = 0.85, maxRoll = 1 }) {
  const base = Number(baseDamage);
  const multiplier = Number(modifier);
  const low = Number(minRoll);
  const high = Number(maxRoll);
  if (![base, multiplier, low, high].every(Number.isFinite) || base < 0 || multiplier < 0 || low < 0 || high < low) {
    throw new TypeError("Invalid damage range inputs.");
  }
  return {
    min: Math.floor(base * multiplier * low),
    max: Math.floor(base * multiplier * high)
  };
}

export function validateTeam(team) {
  const errors = [];
  if (!Array.isArray(team)) return { valid: false, errors: ["Team must be an array."] };
  if (team.length !== TEAM_SIZE) errors.push(`A team must contain exactly ${TEAM_SIZE} slots.`);
  const used = new Set();
  team.forEach((member, index) => {
    if (!member) return;
    const id = String(member.id ?? member.name ?? "");
    if (!id) errors.push(`Slot ${index + 1} has no Eleon identity.`);
    if (used.has(id)) errors.push(`Duplicate Eleon in slot ${index + 1}.`);
    used.add(id);
    if (Array.isArray(member.moves) && member.moves.length > MOVES_PER_ELEON) {
      errors.push(`Slot ${index + 1} has more than ${MOVES_PER_ELEON} moves.`);
    }
  });
  if (team.filter(Boolean).length !== TEAM_SIZE) errors.push("All six team slots must be filled.");
  return { valid: errors.length === 0, errors };
}

/**
 * Standard Elo update. Ratings are independent per queue; callers must store
 * Singles and Doubles under separate rating keys.
 */
export function expectedScore(rating, opponentRating) {
  return 1 / (1 + 10 ** ((Number(opponentRating) - Number(rating)) / 400));
}

export function updateElo(rating, opponentRating, score, kFactor = 32) {
  const values = [rating, opponentRating, score, kFactor].map(Number);
  if (!values.every(Number.isFinite) || values[2] < 0 || values[2] > 1 || values[3] <= 0) {
    throw new TypeError("Invalid Elo inputs.");
  }
  return Math.round(values[0] + values[3] * (values[2] - expectedScore(values[0], values[1])));
}

/** Widen a matchmaking window gradually, capped to avoid unbounded searches. */
export function matchmakingRange(waitSeconds, initial = 100, step = 50, interval = 15, maximum = 600) {
  const wait = Math.max(0, Number(waitSeconds) || 0);
  if (initial < 0 || step < 0 || interval <= 0 || maximum < initial) {
    throw new TypeError("Invalid matchmaking range settings.");
  }
  return Math.min(maximum, initial + Math.floor(wait / interval) * step);
}
