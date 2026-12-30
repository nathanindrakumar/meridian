# Meridian

A strategy game of territory and conquest, played in the browser on iPhone.
**[Play it here](https://meridian.nathan-indrakumar.workers.dev)**: offline against bots or
with friends on one phone, or online with friends on their own phones. No accounts, ads or
tracking.

[docs/PLAN.md](docs/PLAN.md) has the full plan, including the iOS app that comes next.

## Commands

| Command                 | What it does                                               |
| ----------------------- | ---------------------------------------------------------- |
| `npm install`           | Installs the packages. Needs Node 22.                      |
| `npm run dev`           | Runs the app locally and reloads it as you edit.           |
| `npm run dev:server`    | Runs the server for online games locally. See below.       |
| `npm run check`         | Type check, lint, formatting and unit tests.               |
| `npm run build`         | Builds the live site into `dist/`.                         |
| `npm run e2e`           | Opens the built app in iPhone-sized browsers and tests it. |
| `npm run format`        | Fixes formatting.                                          |
| `npm run golden:update` | Records the golden replays again after a rule change.      |
| `npm run sim`           | Plays bots against each other. See below.                  |
| `npm run tune`          | Looks for better settings for the Hard bot. See below.     |

## Playing offline

On an iPhone, open the site in Safari, tap Share, then **Add to Home Screen**. After the
first visit the whole app is stored on the phone, so it also opens in airplane mode. The
game in progress is saved after every move, and stays on that phone only.

Offline play works in a build (`npm run build`, then `npm run preview`) but not in
`npm run dev`. All the icons are drawn from
[one SVG](tools/icons/icon.svg) by `node tools/icons/render.mjs`.

## Playing online

One player taps **Play online**, creates a game and sends friends the link or the code.
Games are private, and there are no accounts. The server keeps a game, with the names that
were typed in, until a day after its last move.

The server is a [Cloudflare Worker](src/server/index.ts) with one
[Durable Object](src/server/GameRoom.ts) per game. It is deployed together with the site,
and every preview link gets a separate one. To try it on your own computer:

```bash
npm run build        # The server also needs the built site.
npm run dev:server   # Leave this running, and open http://localhost:8787
```

To see changes to the app as you make them, also run `npm run dev` in a second terminal and
open its address instead. It passes everything online on to the server.

## Simulator

```bash
npm run sim -- --games 1000 --players hard,normal,easy --seed 42 --out results.csv
```

Prints how often each difficulty and each place in the turn order wins. With `--out` it
also writes a CSV with one row per game. The `seed` column recreates a single game, and
the same options always give the same results.

It also shows how well balanced the continents are: how often each one is held, and how
often its first owner goes on to win. Add `--map innermere` to play on another map, or
`--map islet` for quick games on the small test map.

### Tuning the Hard bot

Hard gives every position it can imagine a score, and picks the move that leads to the best
one. The score adds up things like income, weak borders and cards. How much each of them
counts is set by `HARD_WEIGHTS` in [value.ts](src/core/ai/value.ts).

```bash
npm run tune -- --games 100 --weight income,cards
```

Changes one weight at a time and plays the changed bot against the current one, with two
and with four players. Above 50% means that the change made it stronger. Each weight takes
several minutes. Leave out `--weight` to try them all.

## The maps

Fictional maps:

| Meridian                                  | Innermere                             | Lantern Isles                                 | Twinshore                             |
| ----------------------------------------- | ------------------------------------- | --------------------------------------------- | ------------------------------------- |
| ![Meridian](docs/maps/meridian-world.svg) | ![Innermere](docs/maps/innermere.svg) | ![Lantern Isles](docs/maps/lantern-isles.svg) | ![Twinshore](docs/maps/twinshore.svg) |

Realistic maps:

| Earth                         | South East Asia                                   | South Asia                              | British Isles                                 |
| ----------------------------- | ------------------------------------------------- | --------------------------------------- | --------------------------------------------- |
| ![Earth](docs/maps/earth.svg) | ![South East Asia](docs/maps/south-east-asia.svg) | ![South Asia](docs/maps/south-asia.svg) | ![British Isles](docs/maps/british-isles.svg) |

The realistic maps are made with [Natural Earth](https://www.naturalearthdata.com), free
map data in the public domain.

A Python tool draws each map from its settings file in
[tools/mapgen/maps](tools/mapgen/maps), which holds the names, bonuses, sea routes, and
either outlines or lists of real places. To change a map, edit that file and run:

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r tools/mapgen/requirements.txt
python tools/mapgen/mapgen.py innermere   # Writes the game's map file and the picture above.
python -m pytest tools/mapgen             # Checks the result.
```

### Making a new fictional map

1. Copy a settings file, and give the copy the map's new id as its name. Change the id,
   names and outlines inside, and leave `sea_routes` empty.
2. Run `python tools/mapgen/find_seeds.py your-map`. It looks for the clearest way to divide
   each continent, and prints a `seed` for each one to put in the file.
3. Run `mapgen.py your-map`. It draws the picture in `docs/maps`, and says if anything can't
   be reached or would be hard to see. Use the ids in the picture to add the sea routes, and
   run it again.
4. Add the map to `MAPS` in [map.ts](src/core/map.ts). It then appears in the game.
5. Compare the continents with `npm run sim -- --map your-map`, and adjust their bonuses.

You can also draw a fictional map by hand. Open its picture from `docs/maps` in Figma or
Inkscape, move the shapes around while keeping their ids (`t01`, `t02` and so on), and
export it as an SVG:

```bash
python tools/mapgen/svg2map.py innermere drawing.svg
```

### Making a new realistic map

1. Copy the settings file of a realistic map, such as
   [south-asia.toml](tools/mapgen/maps/south-asia.toml), and change what is inside. `land`
   lists the places that make up a territory: `"IN-RJ"` is a state, `"IND:South"` a region
   of a country, and `"IND"` all the rest of India. Leave `sea_routes`, `touch` and `apart`
   empty for now.
2. Run `python tools/mapgen/land.py your-map`. It downloads the real shapes and saves the
   ones that the map needs. Do this again whenever you change a `land` list.
3. Run `mapgen.py your-map`. It draws the picture in `docs/maps`, and says if anything can't
   be reached or would be hard to see. These settings help to fix that:

   | Setting            | What it does                                                                   |
   | ------------------ | ------------------------------------------------------------------------------ |
   | `size = 1.3`       | Makes a territory 30% larger than it would be                                  |
   | `scale = 1.3`      | Makes an island 30% wider and taller, and keeps its real shape                 |
   | `grow = 0.01`      | Puts a rim of extra land around small islands, and joins them up               |
   | `move = [0.02, 0]` | Moves an island, here a little to the right                                    |
   | `widen = 0.005`    | Takes a strip from the neighbours of a very thin territory                     |
   | `touch`            | Pairs that need a longer border, because they almost meet in a point           |
   | `apart`            | Pairs that need a wider strait between them                                    |
   | `evenness`         | 0 keeps the real sizes, and 1 makes every territory equally large              |
   | `coast`            | How much detail to leave out of the coast. Smaller numbers keep more           |
   | `center`           | The middle of the map, in degrees. Without it, you get a flat map of the world |
   | `grid_width = 600` | Gives a wide map more room, by drawing its badges and names smaller            |

   A number after the names in `touch` or `apart` says how large the border or the strait
   should be. Change shapes as little as you can: people notice when a country looks wrong.

4. Then follow steps 4 and 5 above.
