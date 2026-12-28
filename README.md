# Eleon Showdown

A community-built Eleons team builder and turn-based battle simulator.

## Run locally

```bash
npm install
npm run dev
```

Create a production build and run the test suite:

```bash
npm run build
npm test
```

## Current playable features

- Six-slot team builder with local browser saving, team export, and legal learnset-only move selection.
- Full current community roster snapshot: 139 Eleons with six base stats, types, passive names, and recorded learnsets.
- Searchable Eleon database with sprites, stats, types, and learnset previews.
- Searchable Ability Database with 85 passive descriptions and implementation status.
- Local six-versus-six AI battles using the saved player team.
- Three CPU difficulty settings: Easy, Standard, and Expert.
- A changing six-Eleon CPU roster, with four-move sets selected only from each CPU Eleon's own recorded learnset.
- Turn-based battle engine with PP, accuracy, priority, speed order, stat stages, critical hits, status effects, switching, knockouts, field conditions, and implemented move/passive/item effects.
- Randomized battle arenas and battle logs.
- 320 of 332 community-recorded skills currently transcribed in the move reference.
- Percentage-based damage preview calculator and type chart.
- GitHub Actions tests and production build on pushes and pull requests; deployment to GitHub Pages.

## Accuracy and implementation notes

This is a community-built beta simulator, not an official Eleons product or a claim of perfect reproduction of every in-game rule.

- Eleon stats, learnsets, moves, and ability descriptions are community-recorded reference data and may change. Preserve source links and verify uncertain data in-game.
- Every selectable team move and every AI move is restricted to that Eleon's recorded learnset. The AI does not invent moves for an Eleon.
- Ability entries marked “catalogued only” have a description but are not yet fully implemented in battle resolution.
- The move reference currently contains 320 of 332 community-recorded skills; 12 still need source transcription.
- The configurable damage calculator is a preview and is not certified against every live-game damage modifier.
- Supabase-backed accounts, public player profiles, friend requests, private room codes, room ready checks, and ranked opponent pairing are connected in the early-access online foundation. Full live turn-by-turn battle synchronization, verified result processing, persistent ELO updates, leaderboards, and seasons are not yet enabled.

## Import data

The Database page accepts a JSON array of Eleon objects, or an object with an `eleons` array. Records can include:

- `id`, `number`, `name`
- `types`, `rarity`
- `baseStats` with `hp`, `attack`, `defense`, `magicAttack`, `magicDefense`, and `speed`
- `passive`, `hiddenPassive`
- `learnset`
- `source`, `verified`

Imported data is not automatically official or verified.

## Online backend setup

The deployed client uses the Eleon Showdown Supabase project with a public publishable key. The database schema is protected with Row Level Security. Never add a service-role key to the browser bundle. If deploying a fork, configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as build-time environment variables.

## Hosting

The GitHub Actions workflow builds, tests, and deploys the static client to GitHub Pages. The project site is:

https://keltondd.github.io/Eleons-Showdown/

If Pages is not enabled, choose **Settings → Pages → Build and deployment → Source: GitHub Actions** in the repository.

## Data attribution

The current 139-entry Eleon snapshot is community-recorded beta data from Eleon Wiki and related Eleons community references. The ability descriptions are transcribed from Eleons Atlas. Skill records retain their source URLs in the data files. Eleon creatures and artwork belong to Eleon Co.; sprites are hotlinked from community reference image sources. This project is unaffiliated with the game developers.
