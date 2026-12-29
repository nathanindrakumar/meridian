"""Turns a hand-drawn SVG into a map file.

    python tools/mapgen/svg2map.py meridian-world drawing.svg

Each territory is one path whose id is t01, t02 and so on. Everything else in the drawing
is ignored. Names, bonuses and sea routes still come from the map's settings file in
tools/mapgen/maps. An easy way to start is to edit the map's picture in docs/maps, in
Figma or Inkscape. This is only for fictional maps.
"""

import argparse

from shapely import coverage_clean
from shapely.geometry import Polygon
from svgelements import SVG, Path

import mapfile
from mapfile import MapError

CURVE_STEPS = 12  # How many straight pieces replace each curve.
SNAP = 0.005  # Close gaps up to this wide, in map units. That is 1.5 px on a small iPhone.


def outline(path):
    """The points along a path, with curves turned into short straight lines."""
    points = []
    for segment in path:
        if type(segment).__name__ in ("Move", "Close"):
            if segment.end is not None:
                points.append((segment.end.x, segment.end.y))
            continue
        steps = 1 if type(segment).__name__ == "Line" else CURVE_STEPS
        for step in range(1, steps + 1):
            point = segment.point(step / steps)
            points.append((point.x, point.y))
    return points


def read_shapes(file, settings):
    """Reads every territory's outline, in map units and in id order."""
    svg = SVG.parse(str(file))
    box = svg.viewbox
    if box is None:
        raise MapError("The drawing needs a viewBox")
    aspect = settings["aspect_ratio"]
    if abs(box.width / box.height - aspect) > 0.01:
        raise MapError(f"The drawing's width divided by its height should be {aspect}")

    # svgelements has already applied the scale of the page, so measure against that.
    scale = svg.width / mapfile.size_of(aspect, settings.get("grid_width", mapfile.GRID))[0]
    found = {}
    for element in svg.elements():
        if isinstance(element, Path) and element.id:
            points = [(x / scale, y / scale) for x, y in outline(element)]
            if len(points) >= 3:
                found[element.id] = Polygon(points)

    ids = mapfile.territory_ids(settings)
    missing = [territory_id for territory_id in ids if territory_id not in found]
    if missing:
        raise MapError(f"The drawing has no path called {', '.join(missing)}")
    return [found[territory_id] for territory_id in ids]


def convert(file, settings):
    if settings["kind"] == "realistic":
        # Its shapes are real, and settings are enough to move, join or resize them.
        raise MapError(f"{settings['id']} is a realistic map, so change its settings instead")
    shapes = read_shapes(file, settings)
    for territory_id, shape in zip(mapfile.territory_ids(settings), shapes, strict=True):
        if not shape.is_valid:
            raise MapError(f"{territory_id}'s outline crosses itself")
    # Hand-drawn neighbours never line up exactly. This makes them share the same edge.
    cleaned = coverage_clean(shapes, snapping_distance=SNAP, gap_width=SNAP)
    return mapfile.build(settings, cleaned)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("map", help="the id of the map, such as meridian-world")
    parser.add_argument("drawing", help="the SVG file to read")
    args = parser.parse_args()
    mapfile.save(convert(args.drawing, mapfile.load_settings(args.map)))


if __name__ == "__main__":
    try:
        main()
    except MapError as problem:
        raise SystemExit(f"Problem with the map: {problem}") from None
