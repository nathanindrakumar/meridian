"""Smooths the outlines of territories, without pulling neighbours apart."""

import numpy as np
from shapely import get_parts, line_merge, polygonize, union_all
from shapely.geometry import LineString

from mapfile import MapError


def round_corners(points, rounds=2):
    """Chaikin's algorithm: cuts every corner off, and keeps both ends where they are.

    The coast of an island with one territory is a loop, which has no ends to keep.
    """
    if len(points) == 2:
        return points
    is_loop = np.array_equal(points[0], points[-1])
    for _ in range(rounds):
        start, end = points[:-1], points[1:]
        cut = np.stack([0.75 * start + 0.25 * end, 0.25 * start + 0.75 * end], axis=1)
        cut = cut.reshape(-1, 2)
        if is_loop:
            points = np.concatenate([cut, cut[:1]])
        else:
            points = np.concatenate([points[:1], cut[1:-1], points[-1:]])
    return points


def soften(cells, redraw):
    """Redraws every edge of the cells. Shared edges are handled once, so none split.

    `redraw` is a function that takes the points along an edge and returns the new ones,
    with both ends where they were.
    """
    # Cut all the outlines wherever three or more territories (or the sea) meet.
    edges = line_merge(union_all([cell.boundary for cell in cells], grid_size=1e-6))
    softened = [LineString(redraw(np.array(edge.coords))) for edge in get_parts(edges)]

    # Land all the way round a sea turns the sea into a piece as well, so leave that out.
    land = union_all(cells)
    pieces = [
        piece
        for piece in get_parts(polygonize(softened))
        if piece.intersection(land).area > piece.area / 2
    ]
    if len(pieces) != len(cells):
        # The waves that bend borders can be steep enough to push one across another.
        raise MapError("Two borders cross after bending. Try other seeds, or another outline")
    # Pair each piece with the cell it came from: the one it overlaps most.
    matched = [max(pieces, key=lambda piece: piece.intersection(cell).area) for cell in cells]
    if len({id(piece) for piece in matched}) != len(cells):
        raise MapError("The edges moved too far. Try another seed")
    return matched
