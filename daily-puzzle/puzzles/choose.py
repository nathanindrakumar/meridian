"""Picks the daily and practice puzzles, and writes all that the page needs to data.json.

    python choose.py candidates.json
"""

import json
import math
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from generate import BOARDS, MAPS, load_board
from rules import Search
from tutorial import lessons

FIRST_DAY, DAYS = date(2026, 12, 25), 28  # After the last day, the page starts again.

# How much work a puzzle should be: the cost of all its steps of reasoning, added up.
WEEK = [11, 15, 20, 26, 33, 43, 60]  # Monday to Sunday.
PRACTICE = [("ireland", 5), ("wales-north", 8), ("ireland", 12), ("irish-sea", 14), ("sunda-borneo", 18),
            ("irrawaddy-mekong", 22), ("midlands-south", 27), ("wales-midlands-north", 33), ("wales-midlands-south", 40),
            ("irrawaddy-mekong-sunda", 50), ("england-wales", 62), ("british-isles", 84)]

# The title of a hint, for each kind of step in reason.py.
HEADS = {"exit": "Only one way out", "way in": "Only one way in", "passes": "Every end is known",
         "sum": "It has to add up", "suppose": "Imagine it without"}

GRID = 1000  # Positions on the map become whole numbers up to this.


def path_of(t, aspect):
    """A territory's outline as an SVG path, with one step from point to point."""
    parts = []
    for outline in [t["polygon"], *t.get("islands", [])]:
        points = [(round(x * GRID), round(y * GRID / aspect)) for x, y in outline]
        steps = [f"{x2 - x1} {y2 - y1}" for (x1, y1), (x2, y2) in zip(points, points[1:]) if (x1, y1) != (x2, y2)]
        parts.append(f"M{points[0][0]} {points[0][1]}l{' '.join(steps)}z")
    return "".join(parts)


def for_page(name, data, chosen, near):
    """What the page needs to know about a board."""
    aspect = data["aspectRatio"]
    ids = [t["id"] for t in chosen]
    return {
        "map": data["id"], "name": name, "ids": ids, "names": [t["name"] for t in chosen], "near": near,
        "at": [[round(t["labelPoint"][0] * GRID), round(t["labelPoint"][1] * GRID / aspect)] for t in chosen],
        "sea": [[ids.index(a), ids.index(b)] for a, b in data["seaRoutes"] if a in ids and b in ids],
    }


def hidden_steps(chosen, near, aspect):
    """Neighbours with another territory's badge in the way, so a line between them misleads."""
    at = [(t["labelPoint"][0], t["labelPoint"][1] / aspect) for t in chosen]
    room = 0.36 * min(math.dist(a, b) for i, a in enumerate(at) for b in at[:i])
    pairs = set()
    for i, others in enumerate(near):
        for j in others:
            (ax, ay), (bx, by) = at[i], at[j]
            length = math.dist(at[i], at[j]) ** 2
            for k, (x, y) in enumerate(at):
                along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length
                spot = (ax + along * (bx - ax), ay + along * (by - ay))
                if k not in (i, j) and 0 < along < 1 and math.dist((x, y), spot) < room:
                    pairs.add((i, j))
    return pairs


def is_clear(p, near, hidden):
    solution = Search(near, p["cost"], p["heads"], limit=1).run()[0]
    routes = [[head[0], *steps] for head, steps in zip(p["heads"], solution)]
    return not any(pair in hidden for r in routes for pair in zip(r, r[1:]))


def choose(found):
    """The daily and the practice puzzles."""
    used = set()

    def take(aim, fits):
        pool = [i for i, p in enumerate(found) if i not in used and fits(p)]
        i = min(pool, key=lambda i: abs(found[i]["effort"] - aim) / aim)
        used.add(i)
        return found[i]

    practice = [take(aim, lambda p: p["board"] == b) for b, aim in PRACTICE]
    daily, recent = [], []
    for d in range(DAYS):
        aim = WEEK[(FIRST_DAY + timedelta(days=d)).weekday()]
        # Never the same board twice in four days, and never one that solves at a glance.
        daily.append(take(aim, lambda p: p["board"] not in recent[-3:] and max(x["cost"] for x in p["log"]) >= 3))
        recent.append(daily[-1]["board"])
    return daily, practice


def slim(p):
    steps = [{"t": HEADS[x["rule"]] if x["links"] else "Rule one out", "w": x["why"][0].upper() + x["why"][1:],
              "l": x["links"], "p": x["places"]} for x in p["log"]]
    return {**{k: p[k] for k in ("board", "cost", "heads", "effort")}, "steps": steps}


def main():
    found = json.loads(Path(sys.argv[1]).read_text())
    data = {b: json.loads((MAPS / f"{spec[0]}.json").read_text()) for b, spec in BOARDS.items()}
    layout = {b: load_board(b) for b in BOARDS}
    hidden = {b: hidden_steps(*layout[b], data[b]["aspectRatio"]) for b in BOARDS}
    for p in found:
        p["effort"] = sum(step["cost"] for step in p["log"])
    # At most two steps that need thinking three moves ahead: those are the hardest to see.
    found = [p for p in found if is_clear(p, layout[p["board"]][1], hidden[p["board"]])
             and sum(x["cost"] == 9 for x in p["log"]) <= 2]
    daily, practice = choose(found)

    boards = {b: for_page(BOARDS[b][1], data[b], *layout[b]) for b in BOARDS if b in {p["board"] for p in daily + practice}}
    tutorial = []
    for i, (name, its_map, chosen, near, cost, heads) in enumerate(lessons()):
        boards[f"lesson-{i + 1}"] = for_page(name, its_map, chosen, near)
        tutorial.append({"board": f"lesson-{i + 1}", "cost": cost, "heads": heads})
    maps = {d["id"]: {t["id"]: path_of(t, d["aspectRatio"]) for t in d["territories"]} for d in data.values()
            if d["id"] in {b["map"] for b in boards.values()}}

    out = Path(__file__).with_name("data.json")
    out.write_text(json.dumps({"firstDay": FIRST_DAY.isoformat(), "maps": maps, "boards": boards, "tutorial": tutorial,
                               "daily": list(map(slim, daily)), "practice": list(map(slim, practice))},
                              separators=(",", ":"), ensure_ascii=False))
    print(len(daily), "daily and", len(practice), "practice puzzles,", out.stat().st_size, "bytes")
    print(dict(Counter(p["board"] for p in daily)))


if __name__ == "__main__":
    main()
