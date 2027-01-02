"""Makes candidate puzzles:  python generate.py candidates.json [seconds per board]

Draws random routes that cover a board, gives every territory a number, and keeps the
puzzle if there is only one solution and a person can reason it out. Then choose.py picks
from them. It stops by time, so a faster computer finds more puzzles.
"""

import json
import random
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from reason import Reasoner
from rules import Search

MAPS = Path(__file__).resolve().parents[2] / "src" / "maps"

BOARDS = {  # id: (map, name, continents, numbers of armies)
    "ireland": ("british-isles", "Ireland", ["ireland"], (2,)),
    "wales-north": ("british-isles", "Wales and the North", ["wales", "north"], (2, 3)),
    "borneo-philippines": ("south-east-asia", "Borneo and the Philippines", ["borneo", "philippines"], (2, 3)),
    "irish-sea": ("british-isles", "Ireland and Wales", ["ireland", "wales"], (2, 3)),
    "midlands-south": ("british-isles", "Midlands and the South", ["midlands", "south"], (2, 3)),
    "deccan-south": ("south-asia", "Deccan and the South", ["deccan", "south"], (3,)),
    "sunda-borneo": ("south-east-asia", "Sunda and Borneo", ["sunda", "borneo"], (3, 4)),
    "irrawaddy-mekong": ("south-east-asia", "Irrawaddy and Mekong", ["irrawaddy", "mekong"], (3,)),
    "scotland-north": ("british-isles", "Scotland and the North", ["scotland", "north"], (3, 4)),
    "wales-midlands-north": ("british-isles", "Wales, Midlands and the North", ["wales", "midlands", "north"], (3, 4)),
    "wales-midlands-south": ("british-isles", "Wales, Midlands and the South", ["wales", "midlands", "south"], (3, 4)),
    "irrawaddy-mekong-sunda": ("south-east-asia", "Mainland and Sunda", ["irrawaddy", "mekong", "sunda"], (4, 5)),
    "england-wales": ("british-isles", "England and Wales", ["wales", "north", "midlands", "south"], (4, 5)),
    "british-isles": ("british-isles", "The British Isles", ["scotland", "ireland", "north", "midlands", "wales", "south"], (7, 8)),
}
NUMBERS = (1, 2, 2, 3, 3, 4, 4, 5, 6)


def load_board(board_id):
    """The territories of a board, and the neighbours of each as a list of numbers."""
    map_id, _, continents, _ = BOARDS[board_id]
    data = json.loads((MAPS / f"{map_id}.json").read_text())
    return with_neighbors([t for t in data["territories"] if t["continent"] in continents])


def with_neighbors(chosen):
    index = {t["id"]: i for i, t in enumerate(chosen)}
    return chosen, [[index[n] for n in t["neighbors"] if n in index] for t in chosen]


def draw_routes(near, armies, rng):
    """Random routes that cover the board without meeting, or None if some land is left."""
    routes = [[t] for t in rng.sample(range(len(near)), armies)]
    free = set(range(len(near))) - {r[0] for r in routes}
    while free:
        options = [(r, t) for r in routes for t in near[r[-1]] if t in free]
        if not options:
            return None
        if rng.random() < 0.75:  # Usually go where the land is about to be cut off.
            options = [min(options, key=lambda o: (sum(x in free for x in near[o[1]]), rng.random()))]
        route, t = rng.choice(options)
        route.append(t)
        free.discard(t)
    return routes if min(map(len, routes)) >= 3 else None


def make(job):
    board_id, armies, seconds = job
    rng = random.Random(f"routes-{board_id}-{armies}")
    chosen, near = load_board(board_id)
    names = [t["name"] for t in chosen]
    found, end = [], time.time() + seconds
    while time.time() < end and len(found) < 400:
        routes = draw_routes(near, armies, rng)
        if not routes:
            continue
        for _ in range(6):  # The same routes with other numbers may have only one solution.
            cost = [rng.choice(NUMBERS) for _ in near]
            for r in routes:
                cost[r[0]] = 0
            heads = [(r[0], sum(cost[t] for t in r[1:])) for r in routes]
            search = Search(near, cost, heads, max_nodes=30_000)
            try:
                if len(search.run()) != 1:
                    continue
            except TimeoutError:
                continue
            log = Reasoner(near, cost, heads, names).solve()
            if log:
                found.append({"board": board_id, "cost": cost, "heads": heads, "log": log})
                break
    return found


def main():
    out = Path(sys.argv[1])
    seconds = float(sys.argv[2]) if len(sys.argv) > 2 else 20
    jobs = [(b, k, seconds * (6 if b == "british-isles" else 1)) for b, spec in BOARDS.items() for k in spec[3]]
    with ProcessPoolExecutor() as pool:
        found = [p for ps in pool.map(make, jobs) for p in ps]
    out.write_text(json.dumps(found))
    print(len(found), "puzzles")


if __name__ == "__main__":
    main()
