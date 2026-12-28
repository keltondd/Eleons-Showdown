/**
 * Competitive progression rules for ELEONS SHOWDOWN.
 * These are deterministic server-ready primitives; persistence and matchmaking
 * must remain server-authoritative before ranked queues go live.
 */
import { expectedScore, updateElo, matchmakingRange } from "./battle.js";

export const QUEUES = Object.freeze(["singles", "doubles"]);
export const DEFAULT_RATING = 1000;
export const PROVISIONAL_MATCHES = 10;
export const SEASON_LENGTH_DAYS = 56;

export function rankForRating(rating) {
  const value = Number(rating);
  if (!Number.isFinite(value)) throw new TypeError("Rating must be finite.");
  if (value >= 2000) return "Grandmaster";
  if (value >= 1800) return "Master";
  if (value >= 1600) return "Diamond";
  if (value >= 1400) return "Platinum";
  if (value >= 1200) return "Gold";
  if (value >= 1000) return "Silver";
  return "Bronze";
}

export function createCompetitiveProfile({ id, username, now = new Date().toISOString() }) {
  if (!id || !username) throw new TypeError("Profile id and username are required.");
  return {
    id: String(id), username: String(username), createdAt: now,
    ratings: Object.fromEntries(QUEUES.map(queue => [queue, {
      rating: DEFAULT_RATING, peak: DEFAULT_RATING, games: 0, wins: 0, losses: 0
    }])),
    season: { number: 1, startedAt: now, wins: 0, losses: 0 }
  };
}

export function recordRankedResult(profile, queue, opponentRating, outcome) {
  if (!QUEUES.includes(queue)) throw new TypeError("Queue must be singles or doubles.");
  if (![0, 0.5, 1].includes(Number(outcome))) throw new TypeError("Outcome must be 0, 0.5, or 1.");
  const current = profile?.ratings?.[queue];
  if (!current) throw new TypeError("Profile is missing queue rating data.");
  const k = current.games < PROVISIONAL_MATCHES ? 48 : 32;
  const rating = updateElo(current.rating, opponentRating, Number(outcome), k);
  const wins = current.wins + (outcome === 1 ? 1 : 0);
  const losses = current.losses + (outcome === 0 ? 1 : 0);
  const next = structuredClone(profile);
  next.ratings[queue] = {
    rating, peak: Math.max(current.peak, rating), games: current.games + 1, wins, losses
  };
  next.season = {
    ...next.season,
    wins: next.season.wins + (outcome === 1 ? 1 : 0),
    losses: next.season.losses + (outcome === 0 ? 1 : 0)
  };
  return next;
}

export function seasonReset(profile, { number, startedAt }) {
  if (!Number.isInteger(number) || number < 1 || !startedAt) {
    throw new TypeError("A positive season number and start date are required.");
  }
  const next = structuredClone(profile);
  for (const queue of QUEUES) {
    const previous = next.ratings[queue];
    // Partial reset: move 50% of the distance above the 1000 baseline.
    const rating = Math.round(DEFAULT_RATING + (previous.rating - DEFAULT_RATING) * 0.5);
    next.ratings[queue] = { ...previous, rating, peak: previous.peak };
  }
  next.season = { number, startedAt, wins: 0, losses: 0 };
  return next;
}

export function findMatchCandidates(player, candidates, queue, waitSeconds = 0) {
  if (!QUEUES.includes(queue)) throw new TypeError("Queue must be singles or doubles.");
  const rating = player?.ratings?.[queue]?.rating;
  if (!Number.isFinite(rating)) throw new TypeError("Player has no rating for this queue.");
  const range = matchmakingRange(waitSeconds);
  return candidates.filter(candidate => candidate.id !== player.id
    && Number.isFinite(candidate?.ratings?.[queue]?.rating)
    && Math.abs(candidate.ratings[queue].rating - rating) <= range);
}

export { expectedScore };
