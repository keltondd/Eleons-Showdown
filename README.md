# ELEONS SHOWDOWN

A community-built Eleons battle companion and competitive simulator foundation.

## Run locally

```bash
npm install
npm run dev
```

Create a production build with:

```bash
npm run build
npm run preview
```

Run the engine utility test suite:

```bash
npm test
```

## Current features

- Responsive application shell and navigation.
- Local six-slot team builder with browser persistence.
- Team export as JSON.
- JSON roster import and searchable local encyclopedia.
- Configurable percentage damage preview calculator.
- Local practice battle with source-linked starter Eleon sprites, animated attack movement, hit reactions, and an impact burst.
- Source-attributed starter artwork rendered in the team builder, database, matchup selector, and battle arena.
- Competitive mode preview for planned Singles and Doubles ladders.
- Tested battle/competitive primitives: HP and damage percentages, damage ranges, team validation, separate Singles/Doubles ratings, provisional Elo, rank tiers, widening matchmaking search windows, and soft seasonal resets.
- GitHub Actions CI runs the tests and production build on pushes and pull requests.

## Important accuracy and status notes

This is an early client foundation, not a completed online game.

- The calculator is a configurable preview and is not certified against the live Eleons battle engine.
- Battle Lab now runs a local starter-vs-starter practice battle using the documented base damage equation and reference type chart; it is not a full implementation of status effects, passives, held items, stat stages, or multiplayer battle rules.
- The Battle Lab uses generic demonstration damage and is not an authoritative Eleons battle implementation.
- Imported records are marked unverified unless the importer receives `verified: true`.
- Do not use unverified records or preview damage for ranked competitive play.
- The engine utilities are generic building blocks; they do not claim to reproduce official Eleons mechanics.
- Ranked matchmaking, accounts, profiles, ELO persistence, seasonal systems, server-authoritative battles, and WebSocket reconnect handling require a backend and are not implemented in this client.

## Import data

The Database page accepts a JSON array of Eleon objects, or an object with an `eleons` array. A record can contain:

- `id`, `number`, `name`
- `types`, `rarity`
- `baseStats`
- `passive`, `hiddenPassive`
- `learnset`
- `source`, `verified`

Example:

```json
[
  {
    "id": "example",
    "number": 1,
    "name": "Example",
    "types": ["Flora"],
    "rarity": "Unverified",
    "baseStats": null,
    "learnset": [],
    "source": "Add source URL",
    "verified": false
  }
]
```

## Hosting

A GitHub Actions workflow builds, tests, and deploys the static client to GitHub Pages. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions** in the repository if Pages is not already enabled. The expected project URL is `https://keltondd.github.io/Eleons-Showdown/` after the deployment workflow succeeds.

## Roadmap

1. Import and validate source-backed Eleon, move, ability, and type chart datasets.
2. Replace preview calculator with a tested rules engine.
3. Implement authoritative Singles and Doubles turn resolution.
4. Add account, team, match, and rating persistence.
5. Add matchmaking queues, WebSocket battles, reconnects, and anti-cheat.
6. Add separate Singles/Doubles ELO, profiles, leaderboards, and seasons.

## Data attribution

The 131-entry in-game index (`src/data/eleonIndex.json`) uses community-recorded names, types, rarities, passives, and base-stat totals from Eleon Wiki's December 25–27, 2026 beta snapshot. Eleon artwork is hotlinked from Eleon Wiki's image CDN; that site credits the artwork as Eleons game assets via Eleonadventure.com. The original creatures and artwork belong to Eleon Co. The first three starter six-stat spreads and learnsets remain sourced from Eleons Atlas and are retained in `src/data/eleons.json`.

The 131 in-game species index is now present with sprite references. Most species still need their individual six-stat spreads and learnsets transcribed from detail pages; a base-stat total is not a substitute for the six individual stats. Community-recorded stats and move data are not official developer-published values. The complete move catalogue remains outstanding. Before redistributing artwork or importing larger datasets, verify the relevant source's reuse terms and preserve source URLs and verification metadata.
