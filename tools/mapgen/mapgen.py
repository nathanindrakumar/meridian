"""Draws maps from their settings files in tools/mapgen/maps.

    python tools/mapgen/mapgen.py                  # All of them.
    python tools/mapgen/mapgen.py meridian-world   # Just this one.
"""

import argparse
from itertools import combinations

import numpy as np
from shapely import (
    MultiPoint,
    get_parts,
    line_merge,
    polygonize,
    segmentize,
    union_all,
    voronoi_polygons,
)
from shapely.geometry import LineString, Point, Polygon

import mapfile
from mapfile import MapError

RELAXING_ROUNDS = 40
ATTEMPTS = 40  # How many ways to divide each continent before picking the best.


def split(outline, count, rng):
    """Splits an outline into `count` cells of roughly equal size (Lloyd's algorithm)."""
    left, top, right, bottom = outline.bounds
    seeds = []
    while len(seeds) < count:
        point = Point(rng.uniform(left, right), rng.uniform(top, bottom))
        if outline.contains(point):
            seeds.append(point)

    for _ in range(RELAXING_ROUNDS):
        # A Voronoi cell is everything closer to its seed than to any other. Moving each
        # seed to the middle of its cell, again and again, evens out their sizes.
        cells = voronoi_polygons(MultiPoint(seeds), extend_to=outline, ordered=True)
        cells = [cell.intersection(outline) for cell in get_parts(cells)]
        seeds = [cell.centroid for cell in cells]
    return cells


def clarity(cells):
    """The length of the shortest border. The bigger, the easier it is to see who touches.

    Cells that meet almost at a point are the main problem. A cell in several pieces, such
    as one split by a bay, scores 0.
    """
    if any(cell.geom_type != "Polygon" for cell in cells):
        return 0
    # Cells that touch at a single point count too, with a length of 0.
    touching = [(a, b) for a, b in combinations(cells, 2) if a.distance(b) < mapfile.TINY]
    return min(a.intersection(b).length for a, b in touching)


def split_island(outline, count, rng):
    """Divides an island many times over, and returns the clearest result."""
    if count == 1:
        return [outline]
    cells = max((split(outline, count, rng) for _ in range(ATTEMPTS)), key=clarity)
    # Read like a page: from top to bottom, and left to right within a row.
    return sorted(cells, key=lambda cell: (round(cell.centroid.y / 0.12), cell.centroid.x))


def split_continent(continent, seed, index):
    """Divides every island of a continent. The same seed always gives the same result."""
    # Each continent has random numbers of its own, so changing one leaves the rest.
    rng = np.random.default_rng([seed, index])
    return [
        cell
        for island in mapfile.islands_of(continent)
        for cell in split_island(Polygon(island["outline"]), len(island["territories"]), rng)
    ]


def round_corners(points):
    """Chaikin's algorithm: cuts every corner twice, and keeps both ends where they are.

    The coast of an island with one territory is a loop, which has no ends to keep.
    """
    is_loop = np.array_equal(points[0], points[-1])
    for _ in range(2):
        start, end = points[:-1], points[1:]
        cut = np.stack([0.75 * start + 0.25 * end, 0.25 * start + 0.75 * end], axis=1)
        cut = cut.reshape(-1, 2)
        if is_loop:
            points = np.concatenate([cut, cut[:1]])
        else:
            points = np.concatenate([points[:1], cut[1:-1], points[-1:]])
    return points


def make_wobble(rng):
    """Returns a function that bends straight lines into natural-looking ones.

    How far a point moves depends only on where it is. So two territories that share an
    edge still share it afterwards.
    """
    waves = [
        (rng.normal(size=2) * 2 * np.pi / length, rng.uniform(0, 2 * np.pi), direction * size)
        for length, size in ((0.3, 0.008), (0.13, 0.005), (0.06, 0.0025))
        for direction in np.eye(2)
        for _ in range(2)
    ]

    def wobble(points):
        return points + sum(
            np.sin(points @ wave + phase)[:, None] * push for wave, phase, push in waves
        )

    return wobble


def soften(cells, wobble):
    """Rounds and bends the cells' edges. Shared edges are handled once, so none split."""
    # Cut all the outlines wherever three or more territories (or the sea) meet.
    edges = line_merge(union_all([cell.boundary for cell in cells], grid_size=1e-6))
    softened = []
    for edge in get_parts(edges):
        points = np.array(edge.coords)
        if len(points) > 2:
            points = round_corners(points)
        fine = np.array(segmentize(LineString(points), 0.01).coords)
        softened.append(LineString(wobble(fine)).simplify(0.0015))

    # Land all the way round a sea turns the sea into a piece as well, so leave that out.
    land = union_all(cells)
    pieces = [
        piece
        for piece in get_parts(polygonize(softened))
        if piece.intersection(land).area > piece.area / 2
    ]
    if len(pieces) != len(cells):
        # The waves in make_wobble can be steep enough to push one border across another.
        raise MapError("Two borders cross after bending. Try other seeds, or another outline")
    # Pair each piece with the cell it came from: the one it overlaps most.
    matched = [max(pieces, key=lambda piece: piece.intersection(cell).area) for cell in cells]
    if len({id(piece) for piece in matched}) != len(cells):
        raise MapError("The edges moved too far. Try another seed")
    return matched


def generate(settings):
    seed = settings["seed"]
    cells = []
    for index, continent in enumerate(settings["continents"]):
        cells += split_continent(continent, continent.get("seed", seed), index)
    wobble = make_wobble(np.random.default_rng(seed))
    return mapfile.build(settings, soften(cells, wobble))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("maps", nargs="*", help="ids of the maps to draw (default: all)")
    args = parser.parse_args()
    for map_id in args.maps or mapfile.map_ids():
        try:
            mapfile.save(generate(mapfile.load_settings(map_id)))
        except MapError as problem:
            raise MapError(f"{map_id}: {problem}") from None


if __name__ == "__main__":
    try:
        main()
    except MapError as problem:
        raise SystemExit(f"Problem with the map: {problem}") from None
