"""Looks for seeds that divide a map clearly, and prints them.

    python tools/mapgen/find_seeds.py innermere

Copy each seed into its continent in the map's settings file. Do this before choosing the
sea routes, because other seeds give the territories other places.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial

import numpy as np
from shapely import maximum_inscribed_circle

import mapfile
import mapgen
from mapfile import MapError

SEEDS = range(1, 41)


def quality(before, added, wobble):
    """How easy it is to read the land that was added, next to what was there before.

    Below 1, a border, a gap or a territory is too small for check() in mapfile.py.
    """
    try:
        shapes = mapgen.bend(before + added, wobble)
    except MapError:
        return 0
    scores = []
    for index, shape in enumerate(shapes[len(before) :], start=len(before)):
        room = maximum_inscribed_circle(shape, tolerance=0.001).length
        scores.append(room / mapfile.BADGE_ROOM)
        for other in shapes[:index]:
            gap = shape.distance(other)
            if gap < mapfile.TINY:
                border = shape.boundary.intersection(other.boundary).length
                scores.append(border / mapfile.SHORTEST_BORDER)
            else:
                scores.append(gap / mapfile.SMALLEST_GAP)
    return min(scores)


def attempt(settings, index, before, seed):
    """Divides one continent. Returns the quality, the seed and the new territories."""
    added = mapgen.split_continent(settings["continents"][index], seed, index)
    wobble = mapgen.make_wobble(np.random.default_rng(settings["seed"]))
    return quality(before, added, wobble), seed, added


def find(settings, pool):
    """Yields each continent's id, its best seed and the quality."""
    if settings["kind"] == "realistic":
        raise MapError(f"{settings['id']} is a realistic map, so it has no seeds")
    chosen = []
    for index, continent in enumerate(settings["continents"]):
        # Each continent has to fit the ones before it, because their borders meet.
        attempts = pool.map(partial(attempt, settings, index, chosen), SEEDS)
        score, seed, added = max(attempts, key=lambda each: each[0])
        chosen = chosen + added
        yield continent["id"], seed, score


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("map", help="the id of the map, such as meridian-world")
    settings = mapfile.load_settings(parser.parse_args().map)
    with ProcessPoolExecutor() as pool:
        for continent, seed, score in find(settings, pool):
            warning = "" if score >= 1 else "  # Too small somewhere. Change the outline."
            print(f"{continent}: seed = {seed} (quality {score:.2f}){warning}")


if __name__ == "__main__":
    try:
        main()
    except MapError as problem:
        raise SystemExit(f"Problem with the map: {problem}") from None
