# Daily puzzle (working title: Daymarch)

A playable prototype of a daily logic puzzle on Meridian's maps.
**[Play it here](https://meridian.nathan-indrakumar.workers.dev/daily/)**. It is a page of
its own on Meridian's site, and not part of the game: nothing in `src/` uses it, and nothing
in the game links to it.

## The rules

- Every army makes one march through neighbouring territories. Each territory uses up as
  many armies as its number.
- A march never branches, and marches never meet.
- Take the whole map, with every army ending on exactly 0. There is one solution.

## What is here

| File                      | What it does                                                            |
| ------------------------- | ----------------------------------------------------------------------- |
| `build.py`                | Puts the puzzles into the page, and writes `public/daily/index.html`.   |
| `page.html`               | The source of the page: styles, tutorial, game and hints.               |
| `puzzles/rules.py`        | The rules, and a search that finds every solution.                      |
| `puzzles/reason.py`       | Solves a puzzle the way a person would, and explains each step.         |
| `puzzles/generate.py`     | Makes candidates with one solution that can be reasoned out.            |
| `puzzles/choose.py`       | Picks the daily and practice puzzles by difficulty.                     |
| `puzzles/tutorial.py`     | The four boards of the tutorial. Their words are in `page.html`.        |
| `puzzles/data.json`       | All the puzzles, maps and hints that the page uses.                     |
| `puzzles/test_puzzles.py` | Checks that every puzzle has one solution, and that the hints reach it. |

The Python was written on 3.13. It needs no packages, apart from pytest for the tests.

```bash
python daily-puzzle/build.py             # After a change to page.html
python -m pytest daily-puzzle            # Not in CI yet

cd daily-puzzle/puzzles                  # To make new puzzles
python generate.py candidates.json 20    # Seconds for each board
python choose.py candidates.json         # Replaces data.json
```

`generate.py` stops by time, so running it again gives different puzzles. `data.json` has the
ones that the prototype uses.

## What we learned on the way

1. **Armies that can merge make it trivial.** In the first version, 99.6% of possible attacks
   left the puzzle winnable. One march for each army fixed that.
2. **Hard to search is not the same as hard to reason.** The second version was graded by how
   many positions a solver had to look at. That favoured puzzles that could only be guessed:
   21 of 72. Now a puzzle is kept only if `reason.py` can solve it, and graded by the steps.
3. **Reasoning needs somewhere to write.** Links can be drawn between any neighbours, and not
   only from an army, so that "these two must connect" can go on the map.
4. **Hints give a reason, and not only a move.**
5. **The tutorial is played, not read.** Each lesson is a corner of the map whose borders
   teach one thing: dragging, order, sums, and starting from what is certain.

These ideas were tried and dropped: every army attacking in one turn (too shallow), an enemy
that hits back (too fiddly), and different numbers in each region as in Sudoku (real maps
have too few borders, so half the answers had to be given).

## Limits of the prototype

- There are 28 daily puzzles, from 25 December 2026 to 21 January 2027. Then they repeat.
- Progress is kept in the browser's `localStorage`, on that device only.
- The difficulty labels come from the solver. Only Nathan has tested it so far.
- All the answers are in `data.json`, so anyone who looks can find them.

## Building the real version

The plan is in [docs/DAILY.md](../docs/DAILY.md). These were the first suggestions for it:

- Make it a page of its own that links to Meridian, so a shared result opens straight into
  the puzzle.
- Put the rules in TypeScript next to `src/core`, as pure functions on plain data, and reuse
  the map files. Keep the generator in Python, and run it ahead of time.
- Port the tests first. `data.json` makes good fixtures: for every puzzle, the links of its
  steps are the answer.
- Before building, see whether testers come back the next day without being asked.

Still open: the name, where it lives, and how many days of puzzles to make at a time.
