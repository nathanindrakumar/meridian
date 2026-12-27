# Meridian

An offline strategy game of territory and conquest, played in the browser on iPhone.
In development: see [docs/PLAN.md](docs/PLAN.md) for the full plan.

## Commands

| Command                 | What it does                                               |
| ----------------------- | ---------------------------------------------------------- |
| `npm install`           | Installs the packages. Needs Node 22.                      |
| `npm run dev`           | Runs the app locally and reloads it as you edit.           |
| `npm run check`         | Type check, lint, formatting and unit tests.               |
| `npm run build`         | Builds the live site into `dist/`.                         |
| `npm run e2e`           | Opens the built app in iPhone-sized browsers and tests it. |
| `npm run format`        | Fixes formatting.                                          |
| `npm run golden:update` | Records the golden replays again after a rule change.      |
| `npm run sim`           | Plays bots against each other. See below.                  |

## Simulator

```bash
npm run sim -- --games 1000 --players normal,easy,easy --map islet --seed 42 --out results.csv
```

Prints how often each difficulty and each place in the turn order wins. With `--out` it
also writes a CSV with one row per game. The `seed` column recreates a single game, and
the same options always give the same results.
