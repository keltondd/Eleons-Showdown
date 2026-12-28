import test from "node:test";
import assert from "node:assert/strict";
import {
  createCompetitiveProfile, rankForRating, recordRankedResult,
  seasonReset, findMatchCandidates
} from "./competitive.js";

test("new profile keeps independent Singles and Doubles ratings", () => {
  const p = createCompetitiveProfile({ id: "p1", username: "Kxsh" });
  assert.equal(p.ratings.singles.rating, 1000);
  assert.equal(p.ratings.doubles.rating, 1000);
  const next = recordRankedResult(p, "singles", 1000, 1);
  assert.equal(next.ratings.singles.rating, 1024);
  assert.equal(next.ratings.doubles.rating, 1000);
  assert.equal(next.ratings.singles.games, 1);
});

test("rank tiers match published rating thresholds", () => {
  assert.equal(rankForRating(999), "Bronze");
  assert.equal(rankForRating(1000), "Silver");
  assert.equal(rankForRating(1200), "Gold");
  assert.equal(rankForRating(1400), "Platinum");
  assert.equal(rankForRating(1600), "Diamond");
  assert.equal(rankForRating(1800), "Master");
  assert.equal(rankForRating(2000), "Grandmaster");
});

test("provisional games use K=48 then standard K=32", () => {
  let p = createCompetitiveProfile({ id: "p1", username: "Player" });
  p = recordRankedResult(p, "singles", 1000, 1);
  assert.equal(p.ratings.singles.rating, 1024);
  p.ratings.singles.games = 10;
  p = recordRankedResult(p, "singles", 1000, 1);
  assert.equal(p.ratings.singles.rating, 1040);
});

test("season reset softens ratings toward baseline without erasing peak", () => {
  let p = createCompetitiveProfile({ id: "p1", username: "Player" });
  p.ratings.singles.rating = 1600;
  p.ratings.singles.peak = 1700;
  const next = seasonReset(p, { number: 2, startedAt: "2027-01-01T00:00:00Z" });
  assert.equal(next.ratings.singles.rating, 1300);
  assert.equal(next.ratings.singles.peak, 1700);
  assert.equal(next.season.number, 2);
  assert.equal(next.season.wins, 0);
});

test("matchmaking widens from 100 rating points and isolates queue", () => {
  const player = createCompetitiveProfile({ id: "p1", username: "Player" });
  const near = createCompetitiveProfile({ id: "p2", username: "Near" });
  const far = createCompetitiveProfile({ id: "p3", username: "Far" });
  near.ratings.singles.rating = 1080;
  far.ratings.singles.rating = 1250;
  assert.deepEqual(findMatchCandidates(player, [near, far], "singles").map(x => x.id), ["p2"]);
  near.ratings.doubles.rating = 2000;
  assert.deepEqual(findMatchCandidates(player, [near], "doubles"), []);
  assert.deepEqual(findMatchCandidates(player, [far], "singles", 45).map(x => x.id), ["p3"]);
});
