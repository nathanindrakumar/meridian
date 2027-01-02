# Meridian: Web-First Strategy Game Build Plan

9 Oct 2026 · @Nathan Indrakumar

## Overview and goals

Meridian is a clean, fast territory-conquest strategy game, played mainly against AI opponents, with pass-and-play for friends sharing one phone. Phase 1 builds it as a web app you play in Safari or from your Home Screen. Phase 2 turns it into an iOS app.

Building for the web first means every Phase 1 milestone can be built, tested and played from your phone in Claude Code cloud sessions. You won’t need a Mac, the Apple Developer Program or TestFlight until Phase 2.

Existing Risk-style apps have cluttered interfaces and dated graphics. The bar is a game that feels as polished and calm as a first-party Apple app.

**Goals for web v1**

- A full game against 1–5 AI opponents at three difficulty levels, with a target length of 20–40 minutes.
- Pass-and-play with any mix of human and AI seats, 2–6 players in total.
- A minimal look: flat map, muted palette, player colours as the only strong colour on screen.
- Fast turns: few taps per action, one-tap blitz combat, AI turns that animate quickly and can be skipped.
- Installable: added to the Home Screen, it opens full-screen and plays offline.
- No accounts, ads, analytics or tracking. Games on one phone need no server. Since December 2026 there is a small one for online games with friends; see “Online games with friends”.

**Out of scope for Phase 1:** matchmaking with strangers, accounts, sound, and a layout designed for desktop or iPad (they get the phone layout, centred).

**Phase 2:** the iOS app, either by wrapping the web app with Capacitor or by rebuilding it natively in SwiftUI. You choose after playing web v1; see “Phase 2: moving to iOS”.

**IP rule:** game mechanics are free to use, but the Risk name and Hasbro's board artwork and map design are not. Use an original name, an original fictional map and original card suits in the code, assets, website and App Store listing.

## Using this plan with Claude Code

All of Phase 1 runs in Claude Code cloud sessions from the Code tab on your phone. Cloud sessions come with Node.js and npm installed, so Claude can build, test and run the web app there. Every pull request gets a preview link you open in Safari.

| Phase | Where the work runs | What you need |
| --- | --- | --- |
| Phase 1 · web app | Cloud sessions in the Claude app; preview links in Safari | A Claude plan with cloud sessions, a GitHub account, a free Cloudflare account |
| Phase 2 · iOS app | A Mac via Remote Control, or GitHub Actions macOS runners | The Apple Developer Program, plus a Mac or macOS CI |

Sources: [cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web.md), [cloud environments](https://code.claude.com/docs/en/cloud-environments.md), [Cloudflare preview URLs](https://developers.cloudflare.com/changelog/2025-07-23-workers-preview-urls).

**One-time setup**

1. In Safari, create a GitHub repo called `meridian` and tick “Add a README” so it has a first commit. Make it public.
2. In the Code tab, connect GitHub and install the Claude GitHub App on `meridian`. The app also enables Auto-fix on pull requests.
3. Use the Default cloud environment. Its Trusted network access already reaches npm, so Phase 1 needs no setup script.
4. Start the first session with the prompt in “CLAUDE.md starter and session prompts”, and paste in this plan exported as Markdown. Claude saves it as `docs/PLAN.md` and starts M0.
5. When the M0 pull request is open, create a free Cloudflare account in Safari and connect the repo under Workers & Pages, with preview builds turned on. Claude’s pull request includes the exact steps. From then on, each branch gets a preview link posted on its pull request.

**Session rhythm**

- One milestone, or one clearly bounded part of one, per session. Start each session by pointing Claude at `docs/PLAN.md` and naming the milestone.
- Claude works on a branch and opens a pull request. CI runs type checks, lint, tests and a build, and Cloudflare posts the preview link.
- For UI changes, Claude attaches iPhone-sized screenshots taken with Playwright, so you can check the look before opening the link.
- Open the preview on your phone, play it, then merge. Merging deploys to the live address.
- Turn on Auto-fix so Claude fixes failing checks itself.
- You are new to TypeScript and React, so every pull request description explains any new concept in Python terms.

## Tech stack and architecture

Phase 1 is a TypeScript single-page app: a pure game core with no UI code, and a thin React layer on top. The core is written so it can be ported type for type to Swift if Phase 2 goes native.

**Stack**

- TypeScript in strict mode everywhere.
- Vite for the dev server and build; React for screens and panels.
- The map is inline SVG: sharp at any zoom, with a tap target and a screen-reader label on every territory.
- Zustand, a small state library, holds the game in one store.
- CSS transitions and the Web Animations API for motion, with no animation library.
- `vite-plugin-pwa` generates the web app manifest and service worker, so the game installs to the Home Screen and runs offline.
- Saves are JSON in `localStorage`.
- Vitest for core tests; Playwright for UI smoke tests and screenshots.
- Hosting on Cloudflare Workers static assets, which is free for a static site. Online games use a Worker and Durable Objects, on the free plan too.
- Python only for the map generator.

![Diagram: Taps and AI bots both act only through the rules engine (architecture · React layer, game core, saves and tools)](images/chart-49a9ab53b95ac189.png)

+ App layer · React in the browser
  + React components · Menus, SVG map, panels, handoff, settings
  + Game store (Zustand) · Sends Actions, plays events, autosaves
+ src/core
  + AI bots · Easy, Normal, Hard pick one legal move
  + Rules engine (highlighted) · applyAction · legalActions
  + GameState · JSON-safe, seeded RNG
  + Map definition · loaded from map JSON
+ Save in localStorage · JSON, written after every action
+ Simulator (npm run sim) · bot-vs-bot games in Node · writes a results CSV
+ tools/mapgen (Python) · writes the map JSON
+ Phase 2 option · Swift port of src/core (dashed) · Checked against the same golden replays
+ React components → Game store (Zustand): taps become Actions
+ Game store (Zustand) → AI bots: AI turns
+ Game store (Zustand) → Rules engine: player Actions
+ AI bots → Rules engine
+ Rules engine → GameState
+ Rules engine → Map definition
+ Game store (Zustand) → Save in localStorage
+ Simulator (npm run sim) → src/core
+ tools/mapgen (Python) → Map definition
+ src/core ⇢ Phase 2 option · Swift port of src/core: Route B only

Player taps and AI bots both produce actions, and only the rules engine turns them into a new `GameState`.

**Core design rules**

- `GameState` is plain, JSON-safe data: no classes, `Map`s, `Set`s or `Date`s. It saves with `JSON.stringify` and maps directly onto Swift `Codable` structs later.
- Every change goes through one pure function: `applyAction(state, action)` returns `{ state, events }` and never changes its input. The UI never edits state directly.
- `legalActions(state)` lists every valid move. The UI uses it to highlight targets; the AI uses it to choose.
- All randomness comes from a seeded mulberry32 generator stored in `GameState`, written with 32-bit integer maths so a Swift port rolls the same dice. `Math.random` is banned in the core.
- `GameEvent` values (dice rolled, territory conquered, player eliminated, cards traded) drive animations and the battle log.
- `src/core` uses no React and no browser APIs. A separate TypeScript config without DOM types, plus an ESLint rule, enforces this.
- Golden replays in `tests/fixtures` record a seed, a list of actions and the expected final state. They guard rule changes now and check a Swift port later.

**Repo layout**

```text
meridian/
├── package.json             # scripts: dev, build, check, test, e2e, sim
├── index.html
├── vite.config.ts           # includes the PWA plugin
├── wrangler.jsonc           # Cloudflare config: the site, and the server for online games
├── src/
│   ├── core/                # map, rules, RNG, AI (no React, no DOM)
│   ├── app/                 # React components, store, styles
│   ├── online/              # online games: messages, hidden cards, rooms (no React, no DOM)
│   ├── server/              # the Cloudflare server for online games
│   └── maps/                # map JSON files
├── sim/                     # Node command-line bot-vs-bot simulator
├── tests/
│   ├── core/                # Vitest unit and invariant tests
│   ├── online/, server/     # rules of a room, and the real server run locally
│   ├── fixtures/            # golden replays
│   └── e2e/                 # Playwright smoke tests and screenshots
├── tools/mapgen/            # Python map generator
├── public/icons/
├── docs/PLAN.md
├── CLAUDE.md
├── .claude/settings.json    # cloud sessions: npm ci and Playwright browsers on start
└── .github/workflows/ci.yml # check and build on every pull request
```

**App layer**

- `useGameStore` holds the current `GameState`, sends actions to the engine, queues events for animation, runs AI turns with a short delay between actions, and autosaves.
- Screens: `MainMenu`, `NewGame`, `ChooseMap`, `Game` (map, top bar, phase bar, action panel), `PassDevice`, `GameOver`, `Settings`, `HowToPlay`. One piece of state picks the screen, so no router is needed.

## Game rules specification

The game uses the classic rules below, with every number held in a `RuleSet` object so it can be tuned without touching engine code. Each turn runs reinforce → attack (optional) → fortify (optional).

**Setup**

- 2–6 seats, each Human or AI (Easy, Normal or Hard), in random turn order.
- Starting armies per player: 35 (3 players), 30 (4), 25 (5), 20 (6). These assume 42 territories; scale them in proportion if the map has a different count.
- Two-player games add a passive Neutral player. Each side, Neutral included, gets 40 armies. The player who goes second gets 3 more, scaled like the rest, to make up for the advantage of going first. Neutral never attacks, reinforces or fortifies.
- Territories are dealt randomly and evenly, with one army each. The remaining armies are auto-placed by default, weighted toward borders. A "Manual setup" option lets players place them in turns.

**Reinforce**

- Base armies = max(3, ⌊territories owned ÷ 3⌋).
- Add the bonus for each continent owned outright (values live in the map file).
- Add any card trade. A player holding 5 or more cards at the start of their turn must trade.
- All armies must be placed before attacking. Placements can be undone until the phase ends. The app offers this only when Undo is on in Settings, because otherwise the phase ends with the last army.

**Cards**

- The deck has one card per territory, split evenly across three original suits (Sun, Moon, Star), plus 2 wild cards.
- A player earns at most one card per turn, and only if they conquered at least one territory that turn.
- A valid set is three of one suit, one of each suit, or any two cards plus a wild.
- Trade values escalate across the whole game: 4, 6, 8, 10, 12, 15, and then every trade is worth 15.
- If a traded card shows a territory the player owns, 2 extra armies go straight onto that territory (once per trade).
- Eliminating a player transfers their cards, but they can't be traded until the start of the player's next turn.
- These two limits stop one turn from sweeping the map. Playtesting showed that a big trade, plus cards captured and traded in the same turn, let one player knock out all the others at once. A game saved under the earlier rules (+5 after 15, and a forced trade on elimination) finishes under them.
- Traded cards reshuffle into the deck when it runs out.

**Attack**

- Attack from a territory with at least 2 armies into an adjacent enemy territory. Players can attack any number of times per turn.
- The attacker rolls up to min(3, armies − 1) dice; the UI defaults to the maximum. The defender always rolls min(2, armies).
- Sort both rolls. Compare the highest pair, then the second pair if both sides rolled at least 2. The higher die wins and ties go to the defender. Each lost comparison removes one army.
- On conquest, the attacker moves in at least as many armies as dice rolled in the final roll, up to armies − 1. The slider defaults to the maximum.
- Blitz repeats rolls until the territory falls or the attacker is down to 1 army.

**Fortify**

- One move per turn between two owned territories joined by a chain of owned territories. A "Classic fortify" setting limits this to adjacent territories.
- Until armies move, the player can go back to attacking. Nothing is revealed between the two phases, so it gives no advantage.
- The source must keep at least 1 army.

**Elimination and victory**

- A player with no territories is eliminated.
- Default win condition: own every territory, Neutral's included.
- A "Quick game" setting ends the game when one player holds 70% of territories, to keep games near the 20–40 minute target.

## Map specification

v1 ships one original fictional map of 36–42 territories in 6 continents, stored as JSON in normalised coordinates and shaped for a portrait phone screen. A 12-territory test map ("Islet", simple rectangles, 3 continents) is used until Milestone 4.

**Design targets**

- Portrait aspect ratio of about 3:4, so the whole map fits on screen. Pinch-zoom goes up to 3×. Earth is the exception: it is about 5:3, because a world map only looks right when it is wide. Its shapes stay close to the real ones, and only the smallest territories are made larger.
- A wide map is best with the phone on its side, which shows all of it. Upright, it starts zoomed in, so that it fills the height, and you drag it sideways. A button switches between that and the whole map.
- Continents of 4–12 territories. Bonuses start at roughly the number of border territories, then get tuned with the simulator.
- Taps must be forgiving: if a tap misses every polygon, select the territory whose label point is nearest, within 30 px.
- Sea routes between non-touching territories are drawn as thin dashed lines.
- On fictional maps, all territory and continent names are invented.

**More maps**

Maps added after v1 follow the same targets, except that they may have 24–42 territories in 4–6 continents. Each one should look different at a glance and play differently.

There are two kinds of map, and Choose a Map has a section for each.

| Fictional map | Territories | What sets it apart |
| --- | --- | --- |
| Meridian | 40 | The standard map: four lands, linked by sea |
| Innermere | 40 | One land around an inland sea, with narrow necks between the continents |
| Lantern Isles | 32 | Every continent is a group of islands |
| Twinshore | 24 | Two coasts across a strait, for a shorter game |

| Realistic map | Territories | What sets it apart |
| --- | --- | --- |
| Earth | 42 | The whole world, as on an ordinary flat map. Two sea routes cross the Pacific, round the edge of the map |
| South East Asia | 36 | A crowded mainland, and long chains of islands |
| South Asia | 32 | One large land, from Afghanistan to Bangladesh, with a few islands |
| British Isles | 36 | Britain and Ireland, with many ways across the Irish Sea |

Realistic maps also follow these rules:

- Shapes come from Natural Earth, which is in the public domain. Territories are groups of real provinces, states or counties. The groups, bonuses and sea routes are chosen for this game and never copied from another game's board. Everyday names such as Alaska and Japan are fine.
- Small places are drawn larger than they are and big ones smaller, so that every territory can be read and tapped on a phone.
- Territories are named after rivers, regions, states and cities. A disputed area is one territory rather than split between those who claim it, as Kashmir is on South Asia.

**JSON format**

Coordinates run 0–1 across the map's width and height.

```json
{
  "id": "meridian-world",
  "name": "Meridian",
  "description": "The original map. Four lands, linked by sea.",
  "kind": "fictional",
  "version": 1,
  "aspectRatio": 0.75,
  "continents": [
    { "id": "north", "name": "Northreach", "bonus": 5 }
  ],
  "territories": [
    {
      "id": "t01",
      "name": "Frostmere",
      "continent": "north",
      "polygon": [[0.12, 0.08], [0.21, 0.07], [0.24, 0.15], [0.13, 0.17]],
      "labelPoint": [0.17, 0.12],
      "neighbors": ["t02", "t05"]
    }
  ],
  "seaRoutes": [["t05", "t19"]]
}
```

`kind` is `fictional` or `realistic`. Three more fields are optional:

- `islands` on a territory: a list of polygons, for any land apart from the main `polygon`. The label is always on the main one.
- `wraps` on a map: `true` if its left edge meets its right one, as on a globe. A sea route then goes round the edge when that is shorter.
- `gridWidth` on a map: how wide the grid is that it gets drawn on, 300 unless it says otherwise. Badges and text have the same size on every grid, so a wide map like Earth, at 600, has room for them.

**Generator (`tools/mapgen`, Python with numpy, scipy and shapely)**

1. Define 3–5 landmass outlines as rough polygons.
2. Scatter seed points, relax them with a few rounds of Lloyd's algorithm on a Voronoi diagram for even territory sizes, and clip the cells to the landmasses.
3. Group cells into 6 continents by region.
4. Simplify and slightly round each polygon, derive neighbours from shared edges, and add sea routes from a small hand-written overrides file.
5. Write the JSON plus an SVG preview, and attach the preview to the pull request for review.

For a realistic map, two other steps replace 1 to 4:

1. `land.py` groups real provinces into territories, as the map's settings say, and saves their shapes. Only this step needs the internet.
2. `realmap.py` fits the shapes to the screen, evens out their sizes, smooths the coasts, and finds room for every badge and name.

A second script, `svg2map.py`, converts a hand-drawn SVG (one path per territory, named by `id`) into the same JSON. You can then refine the shapes of a fictional map later in Figma or Inkscape.

**Validation tests (run in CI)**

- Territory and continent IDs are unique, and every referenced ID exists.
- Adjacency is symmetric, with no territory listed as its own neighbour.
- The whole map is one connected graph.
- Every continent has at least 2 territories and a bonus above 0.
- Every label point sits inside its polygon, and no polygon crosses itself (checked in the Python tool).
- Territories that aren’t neighbours are far enough apart to see it (checked in the Python tool).
- Badges and names leave enough of every sea route in view (checked in the Python tool).

## Visual and interaction design

The look is calm and flat: a warm neutral board where player colours are the only saturated element, armies shown as numbers in circles, and every action reachable with one thumb in portrait. With the phone on its side, the map takes the whole height, and the players and controls sit in a column on the right.

**Palette**

Player colours come from the Okabe-Ito colourblind-safe set. Owned territories use a light tint of the player colour; army badges use the solid colour with white numbers.

| Role | Light mode | Dark mode |
| --- | --- | --- |
| Background (sea) | `#F4F2ED` | `#121417` |
| Unowned land | `#E3E0D8` | `#2A2D31` |
| Territory border | `#FFFFFF` at 1.5 px | `#121417` at 1.5 px |
| Player 1 (blue) | `#0072B2` | `#0072B2` |
| Player 2 (vermillion) | `#D55E00` | `#D55E00` |
| Player 3 (green) | `#009E73` | `#009E73` |
| Player 4 (orange) | `#E69F00` | `#E69F00` |
| Player 5 (purple) | `#CC79A7` | `#CC79A7` |
| Player 6 (sky) | `#56B4E9` | `#56B4E9` |
| Neutral | `#A0A4A8` | `#6B6F74` |

**Type and layout**

- Text uses the system font stack (`-apple-system, system-ui`), which is SF Pro on iPhone.
- Army counts use `ui-rounded` (SF Pro Rounded in Safari), bold, with `font-variant-numeric: tabular-nums` so digits don’t shift.
- Top bar: one chip per player in turn order (colour dot, territory count, card count), current player highlighted, plus a menu button.
- The map fills the middle of the screen.
- Bottom: a phase bar (Reinforce · Attack · Fortify · End turn) above a context panel holding that phase's controls. The next step in the bar is the button that ends the phase. It is up there, away from Blitz and Move in, so that quick taps while attacking can't end the phase.
- On desktop and iPad, the phone layout sits centred, at most 480 px wide.

**Interactions**

- Reinforce: tap your territory to add 1 army. Long-press opens a stepper with +5 and All. Placing the last army starts the attack straight away, unless there are cards to trade, because it is too late for that afterwards. With the "Undo when placing armies" setting on, an Undo button reverts placements, and the attack waits for a tap on Attack. The Cards button pulses when a trade is possible and turns solid when it is mandatory.
- Attack: tap your territory (2+ armies). Valid targets highlight and everything else dims. Tap a target and the panel shows both army counts, the win probability for a blitz, a dice-count picker, and Roll and Blitz buttons. After a conquest, a slider (defaulting to the maximum) sets how many armies move in.
- Fortify: tap the source, and reachable territories highlight. Tap the destination, set the slider and confirm, which ends the turn. Until then, tapping Attack in the phase bar goes back to attacking.
- Tapping the sea clears the selection.
- Territory names stay off the map until they are useful, to keep it uncluttered. They show on the selected territory and, when attacking or fortifying, on everywhere it can go. Continent names and bonuses always show, and the panel names whatever is selected.
- On a wide map, continent names are in one row above the land and one below it. While the map is zoomed in, each name slides along its row, so that it stays on the screen as long as some of its continent does.

**Phone web details**

- `viewport-fit=cover` with `env(safe-area-inset-*)` padding, so panels clear the notch and the Home indicator.
- `touch-action: manipulation` and `user-select: none` on the board, so taps respond instantly and never select text. The map handles its own pinch-zoom.
- `overscroll-behavior: none`, so the page doesn’t bounce or pull to refresh mid-game.
- Standalone display mode, a theme colour matching the background, and an Apple touch icon, so the Home Screen version looks like an app.

**Animation and feedback**

- Dice appear in a small overlay near the target and settle in about 0.4 s; losses flash on both army badges. Blitz shows the badges counting down, then the final tally.
- A conquered territory fades to its new colour over 0.3 s.
- An invalid tap gives a small shake, and shows the territory’s name until the next tap.
- AI turns play at Normal (0.6 s per action), Fast (0.2 s) or Instant speed. Tapping the map skips to the end of the AI turn.
- While the map is zoomed in, it slides (0.3 s) to every AI move that is off the screen, and zooms out a little if a move needs more room. When it is your turn, it goes back to where you had it. Dragging or pinching during an AI turn stops the sliding for the rest of that turn. Manual setup is too quick to follow, so there the map keeps still.
- When the phone’s Reduce Motion setting is on (`prefers-reduced-motion`), movement is replaced by crossfades.
- Safari on iPhone has no vibration API, so Phase 1 has no haptics on iPhone. All calls go through one `haptic()` helper that does nothing there and vibrates on Android. Phase 2 connects it to real haptics.

**Accessibility**

- Each territory is an SVG element with `role="button"` and a label VoiceOver reads as name, owner and army count, for example "Frostmere, Blue, 5 armies".
- Dark mode follows the phone’s setting (`prefers-color-scheme`) unless overridden in Settings.
- Panel text uses `rem` sizes based on `-apple-system-body`, so it follows the iPhone’s text size setting. Map labels stay fixed size.

## AI opponents

All three difficulty levels come from one heuristic bot with tunable weights. It is backed by an exact battle-odds table and tuned with a bot-vs-bot simulator before anyone plays it.

**Battle odds**

- Compute single-roll outcome probabilities for every dice matchup (3v2, 3v1, 2v2, 2v1, 1v2, 1v1) by enumerating all dice faces. Do not hard-code them.
- Use dynamic programming to build a table of blitz win probability and expected surviving armies for attacker and defender counts up to 60 each. Build it once at launch.
- The same table powers the win-probability readout in the attack panel.

**Normal bot (the baseline)**

- Target continent: score each continent as bonus ÷ (territories still to take + enemy armies inside + border territories). Focus on the best score.
- Reinforce: stack armies on borders facing the target continent, and on any border where adjacent enemy armies outnumber yours.
- Attack: blitz when the win probability is at least 0.65. Prefer attacks that advance the target continent or break an opponent's continent bonus. Make one cheap attack (0.8 or better) per turn to earn a card.
- Occupy: move most armies forward if the new territory faces enemies; keep more behind if the source is still a border.
- Fortify: move the largest interior stack (no enemy neighbours) to the most threatened border.
- Cards: trade at 4 cards, or earlier if the armies enable a key attack. Prefer sets that match owned territories.

**Difficulty levels**

| Level | Behaviour |
| --- | --- |
| Easy | Attacks at 0.5 odds or better, spreads reinforcements thinly, no continent planning, and makes a random legal move 20% of the time. |
| Normal | The baseline above. |
| Hard | Normal, plus a one-step lookahead that scores candidate attack sequences by expected position value. It also targets the leading player, plans eliminations to capture cards, and secures its own continent borders before expanding. |

Hard's position value is a weighted sum of reinforcement income, continent progress, border vulnerability, card count and opponent threat. The weights live in an `AIWeights` object so the simulator can tune them.

**Constraints**

- Each decision takes under 50 ms in Safari on your iPhone. If Hard gets slower, its thinking moves into a Web Worker so the screen never freezes.
- Bots see only what a human could: board state and opponents' card counts, never their cards.
- Bot randomness uses the seeded generator in `GameState`, so any game can be replayed exactly.

**Simulator (`npm run sim`)**

```bash
npm run sim -- --games 1000 --players hard,normal,normal,easy \
  --map meridian-world --seed 42 --out results.csv
```

- Runs the same core code in Node, so it works inside cloud sessions.
- Writes one CSV row per game (seats, difficulties, winner, rounds, actions, final territory counts) and prints a summary. You can analyse the CSV in Python or R.
- Starting targets, to revisit after playtesting: Hard beats Normal in at least 60% of one-on-one games, and Normal beats Easy in at least 80%.
- Also check first-player advantage and whether any continent's bonus is out of line with how often holding it leads to a win.

## Pass-and-play, saving, install and settings

Pass-and-play needs only per-seat setup and a handoff screen, because the board is public and only card hands are private. The game saves itself after every action, and installs to the Home Screen for offline play.

**New game**

- The main menu has a one-tap Quick Start (you against 3 Normal AIs) and a New Game screen.
- New Game starts with the map: a small picture and its name. Tapping it opens Choose a Map, which shows a picture of every map, first the fictional ones and then the realistic ones. Quick Start always uses the standard map.
- New Game: 2–6 seats. Each seat is Human or AI, with a difficulty for AI, a name, and a unique colour.
- Rule options, all off by default: Quick game (70% win), Manual setup, Classic fortify.

**Pass-and-play**

- Before each human turn that follows a different human's turn, show a full-screen "Pass to \[name\]" card in that player's colour. Their cards stay hidden until they tap Ready.
- The board stays visible, blurred, behind the handoff card.
- AI turns between humans play out as usual, with the handoff screen after them.
- With only one human seat, there is no handoff screen.

**Saving**

- After every action, write the full `GameState` as JSON to `localStorage`.
- The main menu shows Resume with a short summary: players, round number and last played time.
- v1 keeps one game in progress. Starting a new game asks before replacing it.
- Save data carries a `schemaVersion`. Old versions are migrated or rejected with a clear message, never a crash.
- On first launch, request persistent storage with `navigator.storage.persist()`. WebKit grants it more readily to Home Screen web apps.
- Safari can clear a site’s stored data after 7 days of Safari use without a visit. Home Screen web apps keep their own count, based on their own use, so How to Play recommends adding the game to the Home Screen.

Sources: [WebKit storage policy](https://webkit.org/?p=14403), [Ionic on the 7-day cap](https://ionic.io/blog/is-apple-trying-to-kill-pwas).

**Install and offline**

- The web app manifest sets the name, icons, theme colour and standalone display.
- The service worker caches every file on first load, so the Home Screen app opens and plays in airplane mode.
- When a new version is deployed, the app shows “Update available” and reloads only between turns, never mid-game.

**Settings**

| Setting | Options | Default |
| --- | --- | --- |
| AI speed | Normal, Fast, Instant | Normal |
| Battle odds in attack panel | On, Off | On |
| Undo when placing armies | On, Off | Off |
| Confirm before the next phase | On, Off | Off |
| Appearance | System, Light, Dark | System |

## Online games with friends

Decided in December 2026: friends can play a live game in one sitting, each on their own phone. Games are private. There is no matchmaking, no accounts, no chat, and for now no bots.

**How it plays**

- One player creates a game on the Play Online screen, choosing the map, the rules and how many seats to keep for friends. They share a link, or a code of 6 letters and digits.
- Friends type a name and join. The host starts the game once at least one friend is there, and seats that are still open are left out. With two players, Neutral joins in as usual.
- iPhones open links in Safari and never in a Home Screen app, so the code can also be typed in.
- Each phone shows the others' moves as they happen. Your turn starts once you have seen what came before it.
- If a phone loses its connection, it reconnects by itself and the game waits. After closing the app, the menu offers the way back.
- The game on the phone itself is separate, and is still there afterwards.

**How it works**

- `src/online` holds the messages, the hidden information and the rules of a room, as pure functions. `src/server` is a Cloudflare Worker with one Durable Object per game, which stores the game after every move.
- The server runs the same `applyAction` as the app. A phone only sends an `Action`. The server checks that it comes from the right player, applies it, and sends everybody what changed.
- Each player gets their own view: the others' cards, the deck and the random generator's position never leave the server.
- One 32-bit seed is too short to stay secret: trying all of them against the territories on the opening map finds the right one in seconds. So the server calls `reseed` before every move, with real randomness, which also shuffles the deck again. Games on one phone keep their single seed, and golden replays aren't affected.
- A move says how many moves the phone had seen. The server ignores a second tap that was sent before the first one showed, because that could end a turn by accident. Placing armies is the exception, because people tap quickly there and mean it.
- Raise `PROTOCOL_VERSION` when an older app can no longer talk to the server. It then asks people to update.

**Privacy**

- The server keeps the names that players typed in and the game itself, and deletes both a day after the last move. The app says so in How to Play.
- An App Store release has to take this into account in its privacy label.

**Still to do**

- Let the others go on without somebody who leaves for good, for example by making their land Neutral. For now the game waits for them.
- Let the host free a seat in the lobby, for a friend who joined and can't play after all. For now the host has to create a new game.
- A rematch button that keeps the same friends together.
- Bots, only if there is demand. They were built and taken out again in December 2026 (commit 7789320 has them), because the server has to think for them. Cloudflare's documentation doesn't say clearly how much processing time a Durable Object gets on the free plan. Measure it on a preview link first.

## Testing strategy

The core is written test-first and runs in CI on every pull request; because all randomness is seeded, every test is deterministic. The UI gets automated smoke tests and screenshots, plus a short manual check on your iPhone at each milestone.

**Core unit tests (Vitest)**

- Reinforcement maths: the minimum of 3, continent bonuses, and card trade values through the 8th trade.
- Dice resolution with fixed seeds, including ties and one-die cases.
- Card sets: every valid and invalid combination including wilds, the forced trade at 5 cards, and card transfer on elimination, with the trade waiting for the next turn.
- Conquest minimum move-in, and fortify paths under both connected and classic rules.
- Illegal actions throw specific errors: attacking from 1 army, attacking a non-neighbour, acting out of turn or in the wrong phase.
- `GameState` survives `JSON.stringify` and `JSON.parse` unchanged.
- The battle-odds table matches a 100,000-trial Monte Carlo estimate to within 1 percentage point.

**Invariant and replay tests**

- Play 500 seeded games with random legal actions. After every action, check that each territory has an owner and at least 1 army, the total number of cards is conserved, and the current player is still alive.
- Every game finishes within 1,000 rounds.
- The same seed always produces an identical game.
- Every golden replay in `tests/fixtures` reproduces its recorded final state exactly.

**AI tests**

- Across 200 seeded games per difficulty, every bot action is in `legalActions`.
- A 50-game seeded simulation in CI confirms Hard still beats Easy at least 70% of the time.
- Decision time is benchmarked in CI and confirmed in Safari on your iPhone.

**UI tests (Playwright)**

- Smoke test: start a quick game, place reinforcements, attack, fortify, let the AI play a round, then reload and resume.
- Screenshots of each screen at iPhone SE and iPhone Pro Max sizes, in light and dark mode, in WebKit (Safari’s engine) and Chromium. Claude attaches them to UI pull requests.

**Online games**

- Unit tests cover the messages, the hidden information and the rules of a room.
- `tests/server` runs the real server locally. Two clients play a whole game, and the test checks that neither was ever sent the other's cards. It also sends nonsense and tries to cheat.
- Playwright plays with two phones at once, cuts a connection, and closes and reopens the app.

**Manual check on your iPhone at each milestone**

- Open the preview link in Safari and play a few turns.
- Add it to the Home Screen, then relaunch it in airplane mode.
- Close the app mid-turn, reopen it and resume.
- Try dark mode, Reduce Motion, VoiceOver on the map, and a larger text size.

## Milestones

Phase 1 has nine milestones, all run from your phone, ending with a web v1 that friends can install. Phase 2 adds three more for the iOS app, once you choose a route.

![Diagram: Everything up to web v1 is built from your phone (milestones · Phase 1 from your phone, Phase 2 by route)](images/chart-17eb3b0aba915d5b.png)

*The text below describes the image above and may be incomplete or inexact.*

+ Phase 1 · web app, built from your phone
  + M0 · Repo, CI, hosting · Preview link on every PR
  + M1 · Rules engine · All rules, tested on Islet
  + M2 · Bots and simulator · Easy and Normal, CSV output
  + M3 · Playable web app · Full game in Safari
  + M4 · Real map · 36–42 territories, validated
  + M5 · Visual polish · Design, motion, accessibility
  + M6 · Pass-and-play · Saves, settings, Home Screen
  + M7 · Hard AI, tuning · Hard beats Normal 60%+
  + M8 · Web v1 launch · Friends play from Home Screen
+ Phase 2 · iOS app
  + M9 · Choose the route · After weeks of playing
  + Route A · Wrap with Capacitor
    + Choose if the web app already feels right
    + Same code, plus native haptics
  + Route B · Native SwiftUI rebuild
    + Choose if it should feel more native
    + Swift engine checked by golden replays
  + M10 · TestFlight build · Full game on your iPhone
  + M11 · App Store release · Listing, review, launch
+ Gate: Apple Developer Program, plus a Mac or macOS CI
+ M0 · Repo, CI, hosting → M1 · Rules engine
+ M1 · Rules engine → M2 · Bots and simulator
+ M2 · Bots and simulator → M3 · Playable web app
+ M3 · Playable web app → M4 · Real map
+ M4 · Real map → M5 · Visual polish
+ M5 · Visual polish → M6 · Pass-and-play
+ M6 · Pass-and-play → M7 · Hard AI, tuning
+ M7 · Hard AI, tuning → M8 · Web v1 launch
+ M8 · Web v1 launch → M9 · Choose the route
+ M10 · TestFlight build → M11 · App Store release
+ M10 · TestFlight build ← Route A · Wrap with Capacitor; Route B · Native SwiftUI rebuild
+ M9 · Choose the route → Route A · Wrap with Capacitor; Route B · Native SwiftUI rebuild

The only gate is before Phase 2, and the route you pick there decides how M10 is built.

**Phase 1 · web app (cloud sessions)**

**M0 · Repo, CI and hosting**

- Build: a Vite, React and TypeScript project with Vitest, Playwright, ESLint, Prettier and an `npm run check` script. Add a GitHub Actions workflow, a SessionStart hook that installs dependencies and Playwright browsers in cloud sessions, a Cloudflare config and a placeholder screen. If the Playwright download is blocked, switch the environment to Custom network access, keep the default list and add the host named in the error.
- Done when: CI passes and, once you’ve connected Cloudflare, the live address and a preview link both open on your iPhone.

**M1 · Rules engine**

- Build: the map loader and validator, the Islet test map, `GameState`, actions, events, the seeded RNG, setup, and `applyAction` plus `legalActions` covering every rule in the rules section.
- Done when: every core unit and invariant test passes, and the first golden replays are committed.

**M2 · Odds, bots, simulator**

- Build: the battle-odds table, Easy and Normal bots, and `npm run sim` with CSV output.
- Done when: bots make no illegal moves across 200 seeded games, and Normal beats Easy in at least 80% of 1,000 seeded games on Islet.

**M3 · Playable web app**

- Build: the store, the SVG map for Islet, tap flows for all three phases, AI turns and a simple menu, in plain default styling.
- Done when: you play a full game against 3 Normal AIs to the end on your iPhone, from the preview link.

**M4 · Real map**

- Build: `tools/mapgen` and `svg2map.py`, then generate `meridian-world.json` (36–42 territories, 6 continents) with an SVG preview. Tune continent bonuses with the simulator.
- Done when: map validation passes, you approve the preview, and the map renders and plays in the app.

**M5 · Visual polish**

- Build: the palette, type, layout, animations, phone web details, dark mode, Reduce Motion and VoiceOver from the design section.
- Done when: the Playwright screenshots look right at both sizes and in both modes, and the manual check passes on your iPhone.

**M6 · Pass-and-play, saving, install**

- Build: the New Game screen, handoff screen, autosave and Resume, Settings, the manifest, icons and service worker.
- Done when: a game with 2 humans and 2 AIs plays through with handoffs, closing the app mid-attack and reopening restores the exact state, and the Home Screen app plays in airplane mode.

**M7 · Hard AI and tuning**

- Build: the Hard bot with lookahead and `AIWeights`. Tune the weights and continent bonuses with the simulator, and check first-player advantage.
- Done when: Hard beats Normal in at least 60% of 1,000 one-on-one games, and decisions take under 50 ms in Safari on your iPhone.

**M8 · Web v1 launch**

- Build: the final name, icon set, How to Play screen, a one-line privacy note ("No data is collected") and the live address, on a custom domain if you want one.
- Done when: two friends add it to their Home Screens and finish a game.

**Phase 2 · iOS app**

**M9 · Choose the route**

- Do: play web v1 for a few weeks, then pick Route A or Route B using “Phase 2: moving to iOS”. Join the Apple Developer Program and decide how you’ll build: on a Mac, or with GitHub Actions macOS runners.
- Done when: the route and build setup are written into `docs/PLAN.md`.

**M10 · TestFlight build**

- Build: Route A wraps the app with Capacitor and adds haptics and native storage. Route B ports `src/core` to Swift, passes every golden replay, then builds the SwiftUI screens.
- Done when: a full game plays on your iPhone from TestFlight, with haptics.

**M11 · App Store release**

- Build: the store listing, screenshots, a "Data Not Collected" privacy label, and the review submission.
- Done when: the app is live on the App Store.

## Phase 2: moving to iOS

Choose the route after web v1 has had a few weeks of real play: wrap the web app if it already feels right, rebuild natively if it doesn’t. Both routes need the Apple Developer Program for TestFlight and the App Store, and both need macOS to build.

|  | Route A · Wrap with Capacitor | Route B · Native SwiftUI rebuild |
| --- | --- | --- |
| Choose it if | The web app already feels right and you mainly want haptics and the App Store | Gestures or animation still feel less than native |
| What’s reused | All the web code | The rules, map JSON, AI design and visual spec; the engine is ported to Swift |
| Native extras | Haptics, native storage, status bar, app icon | Everything: SwiftUI gestures, animation, haptics, VoiceOver |
| Work involved | The smaller job: a wrapper and a few plugins | The larger job: a second codebase for the engine and UI |
| Where it’s built | A Mac, or GitHub Actions macOS runners | Mostly a Mac, since SwiftUI previews need Xcode |

**Building without a Mac**

GitHub Actions macOS runners have Xcode, so they can build, test and upload to TestFlight while you steer from your phone. Public repos use them free. Private repos get 2,000 free minutes a month, and macOS minutes count 10 times. Source: [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

**Route A notes**

- Add Capacitor to the existing project. It creates an Xcode project in `ios/` around the built web app.
- Point the `haptic()` helper at the Capacitor Haptics plugin, which offers impact, notification and selection feedback.
- Move saves from `localStorage` to native storage (the Capacitor Preferences or Filesystem plugin) so iOS never clears them.
- App Store guideline 4.2 rejects apps that offer little beyond a repackaged website. A complete offline game with native haptics should pass, but allow time for one resubmission.

Sources: [Capacitor Haptics](https://capacitorjs.com/docs/v7/apis/haptics), [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).

**Route B notes**

- Port `src/core` to a Swift package type by type. `GameState` becomes `Codable` structs, and the mulberry32 generator uses `UInt32` wrapping arithmetic (`&+`, `&*`).
- The port is finished when it reproduces every golden replay exactly.
- Build the SwiftUI app from the design section. The earlier iOS-first version of this plan, in this doc’s version history, covers the app structure in detail.
- Keep the web version live as the free browser edition.

## CLAUDE.md starter and session prompts

Commit this file as `CLAUDE.md` at the repo root in M0; every Claude Code session reads it automatically.

```markdown
# Meridian: notes for Claude

Meridian is an offline Risk-style strategy game. Phase 1 is a web app
(TypeScript, React, Vite) played on iPhone in Safari or from the Home Screen.
Phase 2 moves it to iOS. The full spec is in docs/PLAN.md. Read the relevant
section before starting any task.

## About the developer
- Nathan is new to TypeScript and React, and fluent in Python and R.
- Write clear, well-commented TypeScript.
- In every PR description, explain any TypeScript or React concept used for
  the first time, with a Python comparison where it helps.

## Code rules
- src/core has no React and no browser APIs (window, document, localStorage).
- Every game state change goes through applyAction. Components never mutate GameState.
- GameState is plain JSON-safe data: no classes, Maps, Sets or Dates.
- All randomness uses the seeded RNG in GameState. Never use Math.random in src/core.
- TypeScript strict mode. No `any` outside tests.
- Runtime dependencies are react, react-dom and zustand. Ask before adding others.
- Never use the name "Risk" or any Hasbro material in code, assets or user-facing text.

## Workflow
- Write or update tests first. Run `npm run check` before every commit.
- One milestone, or one part of one, per branch. Open a PR with a summary,
  test results and, for UI changes, Playwright screenshots at iPhone size.
- Golden replays in tests/fixtures must keep passing. If a rule change
  alters them, regenerate them in the same PR and say why.
- If the spec is ambiguous, choose the simplest option consistent with
  docs/PLAN.md and note it in the PR.
```

**Session prompts**

- First session: "Save the plan I'm pasting below as docs/PLAN.md, and the CLAUDE.md from its ‘CLAUDE.md starter’ section at the repo root. Then complete Milestone 0 and open a PR that includes the steps for connecting Cloudflare."
- Start a milestone: "Read CLAUDE.md and docs/PLAN.md. Implement Milestone 1 test-first, run `npm run check`, and open a PR that explains new TypeScript concepts in Python terms."
- After playing a preview: "I played the preview. Notes: \[your notes\]. Fix these on this branch, smallest first, and post new screenshots."
- Learn from a PR: "Walk me through this PR file by file as if I'm a Python developer, in under 300 words."
- Fix CI: "The CI run on this PR failed. Find the cause, fix it, and tell me in two sentences what was wrong."

## Open decisions and backlog

Decided: the repo is public for now, which also keeps macOS builds free in Phase 2. Everything in it is visible to anyone, including `docs/PLAN.md` and `CLAUDE.md`. The decisions below can wait until the milestone named.

- [x] Map theme: Meridian has four landmasses. The archipelago and the supercontinent became maps of their own.
- [x] Final app name: Meridian. The live address is https://meridian.nathan-indrakumar.workers.dev, with no custom domain for now.
- [ ] Check the name again before the App Store listing: several games on Steam and some registered trademarks use the word "Meridian". Needed by M11.
- [ ] Phase 2 route: wrap with Capacitor or rebuild in SwiftUI. Needed at M9.
- [ ] Is a Mac available for Phase 2? If not, the options are a second-hand Mac mini or GitHub Actions macOS runners. Needed at M9.
- [ ] iOS pricing: free, or a single upfront price. The web version stays free, and ads and in-app purchases are ruled out. Needed by M11.

**Backlog after web v1**

- More maps. The map picker, three extra fictional maps and four realistic ones are done.
- A stats screen: wins by difficulty, streaks, longest game.
- Export and import a save as a code, as a backup and to move games between devices.
- Sound effects, off by default.
- A layout designed for iPad and desktop.
- Rule variants: capitals, fog of war, fixed card values.
- A turn-by-turn replay viewer, built on the event log.
- Online play with friends is done; what is left is listed under “Online games with friends”.
