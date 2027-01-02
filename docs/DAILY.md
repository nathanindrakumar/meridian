# Daily puzzle: plan for the real version

2 January 2027. Builds on the prototype in [daily-puzzle](../daily-puzzle/README.md), which
has the rules and what was learned from making it. Like `PLAN.md`, this is the spec: point a
session at it and name the step.

## The plan in short

1. Put the prototype online at `/daily/` and let 6 to 8 people play it for two weeks.
2. If at least half of them still play in the second week, build it properly: the rules in
   TypeScript, a React page at the same address, and a year of puzzles made ahead by the
   Python generator.
3. If not, stop there, having spent one small pull request.

## Decisions

| Question                 | Decision                                                 | Why                                                                                                                              |
| ------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Where does it live?      | `/daily/` on Meridian's site, as a page of its own       | One repo, one deploy, shared maps. The address doesn't contain the name, so the name can wait                                    |
| How many days at a time? | 364, then they repeat                                    | 52 whole weeks, so Sunday's puzzle still falls on a Sunday. Nobody remembers one from a year ago, and running out breaks nothing |
| Who makes the hints?     | Python, ahead of time, as now                            | A year of puzzles with hints is about 75 KB compressed. Solving on the phone would mean keeping two copies of `reason.py` alike  |
| Which maps?              | All eight, if the badges are far enough apart on a phone | The prototype's boards can't fill a year of Sundays (see below)                                                                  |
| Server, accounts?        | None, as in `PLAN.md`                                    | So no averages, no reminders, and the answers can be found by anyone who looks                                                   |
| The name                 | Open until step 5. "Daymarch" until then                 | Only the title, the icon and the shared text use it. Code and storage keys say `daily`                                           |

The address has to be settled before people build up streaks. Progress is stored per
address, so moving to another one later would lose it.

## What I checked

**Meridian's service worker gets in the way.** It answers every address it doesn't know with
Meridian's menu. I built the site with a page at `/daily/` and opened it in Chromium as
someone who already had Meridian: they got the menu, and kept getting it until every Meridian
tab had been closed. `/daily`, without the slash, went on showing the menu even then. One line
in `vite.config.ts` fixes both, but only for people who already have that version:

```ts
workbox: { navigateFallbackDenylist: [/^\/daily/], globPatterns: [...] }
```

So it has to go live before any link is shared.

**The home screen has the same problem.** The build gives every page Meridian's manifest, so
adding the puzzle to the Home Screen would install Meridian. The page needs its own.

**The boards repeat.** In the 28 days there are now, every Wednesday is Ireland and Wales, and
every Thursday is the Midlands and the South. The rule against repeats only looks back three
days.

**There are enough puzzles, except on Sundays.** I ran the generator for 8 seconds on each
board, with the prototype's own filters. I also tried every other group of one to three
continents with 7 to 21 territories. These are puzzles within 10% of the day's difficulty, on
boards whose badges are at least 40 px apart on an iPhone SE:

|                           | Mon  | Tue  | Wed  | Thu | Fri | Sat | Sun |
| ------------------------- | ---- | ---- | ---- | --- | --- | --- | --- |
| Prototype's boards        | 283  | 204  | 178  | 113 | 76  | 39  | 5   |
| Real places, all boards   | 1005 | 566  | 441  | 242 | 146 | 55  | 12  |
| All eight maps            | 1789 | 1290 | 1157 | 612 | 390 | 157 | 29  |
| Boards, on all eight maps | 59   | 64   | 58   | 45  | 36  | 29  | 13  |

A year needs 52 of each. Sunday needs a longer run on the large boards: minutes, not hours.

**Maps change.** Earth was edited three times on 29 December, and one of those edits removed a
sea lane. A puzzle depends on exact borders, so a later edit could quietly break one that is
already published. A test has to catch that.

**Two smaller faults not to copy.** Solving a puzzle just after midnight loses the streak,
because the prototype looks at the date when you finish. And the shared text has no link.

## Steps

Each step is one pull request, tests first, as in `CLAUDE.md`.

### Step 1: put the prototype online

- Add the service worker line, and merge that first.
- Then serve the prototype's `index.html` at `/daily/`, and add the link to its shared text.
- Done when: the link opens the puzzle on a phone that already has Meridian, and on one that
  doesn't.

**The test.** Ask 6 to 8 people to try it once, and don't remind them. After two weeks, ask each
for a screenshot of the Puzzles list, which shows the last seven days. Also ask where they got
stuck, and whether Sunday was fun or a chore. There are no analytics, so asking is the only way
to know.

The prototype's puzzles start to repeat on 22 January, so the two weeks have to start by
8 January. Otherwise, make more days first.

**Go on if** at least half of them solved four or more puzzles in the second week.

### Step 2: the rules in TypeScript

- `src/core/puzzle/`, where the lint rules and the type settings of the core already apply.
  It has its own `index.ts`, so neither page loads the other's code.
- Plain data, as in the game: a `Puzzle` (map, continents, numbers, armies, steps) and a
  `PuzzleState` (links, history, hints, seconds).
- One pure function changes it, like `applyAction`: `applyMove(puzzle, state, move)`. Others
  read from it: `chainsOf`, `whyNot` (why two territories can't be linked), `isSolved`,
  `nextHint`.
- Puzzles name territories by id, and not by their place in a list, and take borders and shapes
  from `src/maps`. That replaces the copies in `data.json`.
- Split `parseMap` out of `map.ts`. At the moment, importing one map loads all nine, which is
  about half of Meridian's JavaScript.
- Tests: port `test_puzzles.py`, with a small solver in `tests/`. For every published puzzle,
  there is one solution on today's map, and the hints lead to it. This is the test that catches
  a changed border.
- Done when: all 40 puzzles and 4 lessons in `data.json` pass.

### Step 3: the page

- `src/app/daily/`, with `daily/index.html` as a second entry in `vite.config.ts`.
- Dragging is the hardest part to get right: going back rubs out, and a badge that the finger
  only crossed doesn't count. Keep it out of React, in a pure `pen.ts`, as `taps.ts` is. Before
  porting it, record some drags on the prototype with the links they made, and replay them as
  tests, like the golden replays.
- Reuse Meridian's colours, `pathOf`, `storage.ts` and the Appearance setting.
- Includes today's puzzle, undo, clear, hints, the clock and winning. Progress is saved after
  every link.
- Tests: Playwright solves one puzzle by dragging, one by tapping and one by keyboard, on both
  phone sizes. Screenshots in light and dark mode.
- Done when: you have solved a Monday and a Sunday on your iPhone, and it feels at least as good
  as the prototype.

### Step 4: what brings people back

- The tutorial, the list of past days, practice levels, streaks, and sharing with a link.
- A day counts for the streak if you started it that day.
- Saves have a version number. Progress from the prototype is read once, so that testers keep
  their streaks.
- Done when: a tester opens the new page and finds their old streak.

### Step 5: a year of puzzles, and launch

- Move the Python to `tools/puzzlegen/`, next to `mapgen`, and run its tests in CI.
- Use boards from all eight maps, with badges at least 40 px apart on an iPhone SE. No board
  twice within 14 days.
- Write one file for every four weeks. The page loads only the one it needs, and the service
  worker keeps them all for offline play.
- Adjust the weekday difficulties to what testers said.
- Its own manifest and icon, and its own picture and title for links in Messages.
- A button in Meridian's menu, and a link back.
- Settle the name. A quick web search found no game called Daymarch, but check the App Store
  and trademarks properly.
- Delete `daily-puzzle/`, and add the puzzle to `PLAN.md`.
- Done when: the puzzle plays in airplane mode from the Home Screen, and a shared link opens it
  on a phone that has Meridian.

## Left out on purpose

- **Solving on the phone,** to fit hints to the order you worked in. The fixed order is good
  enough unless testers say that hints feel out of place.
- **The whole of the British Isles as a daily puzzle.** Its badges are only 25 px apart on an
  iPhone SE. It stays as the last practice level.
- **Streaks shared between Safari and the Home Screen.** iPhones keep their storage apart, and
  joining them needs a server.
