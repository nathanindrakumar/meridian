"""What mapgen.py and svg2map.py share: settings, neighbours, checks and output files.

Shapes are shapely polygons in "map units": x runs from 0 to 1 and y from 0 to
1 / aspect_ratio, so that distances mean the same in both directions. The JSON file
stretches y back to 0-1, as docs/PLAN.md asks.
"""

import json
import tomllib
from html import escape
from itertools import combinations, cycle
from pathlib import Path

from shapely import maximum_inscribed_circle
from shapely.geometry import LineString, Point, Polygon

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
MAPS = HERE / "maps"  # One settings file per map, named after its id.

# In map units, where 1 is the width of the map. On a small iPhone that is about 300 px.
SHORTEST_BORDER = 0.03  # Any shorter, and you can't tell whether two territories touch.
SMALLEST_GAP = 0.015  # Any closer, and territories seem to touch when they don't.
SMALLEST_RADIUS = 0.04  # Room for the army badge.
TINY = 1e-6

DECIMALS = 4


class MapError(Exception):
    """Something about the map that needs fixing."""


def map_ids():
    return sorted(file.stem for file in MAPS.glob("*.toml"))


def load_settings(map_id):
    if map_id not in map_ids():
        raise MapError(f"No map is called {map_id}. There are: {', '.join(map_ids())}")
    return tomllib.loads((MAPS / f"{map_id}.toml").read_text())


def islands_of(continent):
    """The separate pieces of a continent, each with an outline and territories.

    Most continents are a single piece, and then the settings leave out `islands`.
    """
    return continent.get("islands", [continent])


def names_in(continent):
    return [name for island in islands_of(continent) for name in island["territories"]]


def territory_ids(settings):
    """All ids in order: t01, t02 and so on, continent by continent."""
    count = sum(len(names_in(c)) for c in settings["continents"])
    return [f"t{number:02}" for number in range(1, count + 1)]


# Building --------------------------------------------------------------------


def build(settings, shapes):
    """Turns one shape per territory, in id order, into the map's JSON structure."""
    aspect = settings["aspect_ratio"]

    def to_json_point(x, y):
        return [round(x, DECIMALS), round(y * aspect, DECIMALS)]

    territories = []
    ids = iter(zip(territory_ids(settings), shapes, strict=True))
    for continent in settings["continents"]:
        for name in names_in(continent):
            territory_id, shape = next(ids)
            # The centre of the largest circle that fits inside. It is the roomiest place
            # for the army badge, and unlike the centroid it is always on land.
            center = maximum_inscribed_circle(shape, tolerance=0.001).coords[0]
            territories.append(
                {
                    "id": territory_id,
                    "name": name,
                    "continent": continent["id"],
                    "polygon": [to_json_point(*p) for p in shape.exterior.coords[:-1]],
                    "labelPoint": to_json_point(*center),
                    "neighbors": [],
                }
            )

    world = {
        "id": settings["id"],
        "name": settings["name"],
        "description": settings["description"],
        "version": settings["version"],
        "aspectRatio": aspect,
        "continents": [
            {
                "id": c["id"],
                "name": c["name"],
                "bonus": c["bonus"],
                "labelPoint": to_json_point(*c["label"]),
            }
            for c in settings["continents"]
        ],
        "territories": territories,
        "seaRoutes": settings["sea_routes"],
    }

    by_id = {t["id"]: t for t in territories}
    links = [(a, b) for a, b, _length in borders(world)] + settings["sea_routes"]
    for a, b in links:
        if a not in by_id or b not in by_id:
            raise MapError(f"The sea route {a} to {b} names an unknown territory")
        by_id[a]["neighbors"].append(b)
        by_id[b]["neighbors"].append(a)
    for territory in territories:
        territory["neighbors"].sort()
    return world


def shapes_of(world):
    """The territories' shapes in map units, by id."""
    aspect = world["aspectRatio"]
    return {
        t["id"]: Polygon([(x, y / aspect) for x, y in t["polygon"]]) for t in world["territories"]
    }


def label_of(world, territory):
    x, y = territory["labelPoint"]
    return Point(x, y / world["aspectRatio"])


def borders(world):
    """Every pair of territories that touch, with the length of the edge they share."""
    found = []
    for (a, shape_a), (b, shape_b) in combinations(shapes_of(world).items(), 2):
        if shape_a.distance(shape_b) < TINY:
            length = shape_a.boundary.intersection(shape_b.boundary).length
            found.append((a, b, length))
    return found


# Checking --------------------------------------------------------------------


def check(world):
    """Raises a MapError for the first problem found. The game repeats some of these."""
    territories = world["territories"]
    neighbors = {t["id"]: t["neighbors"] for t in territories}
    if len(neighbors) < len(territories):
        raise MapError("A territory id is used twice")

    for a, theirs in neighbors.items():
        for b in theirs:
            if a not in neighbors[b]:
                raise MapError(f"{a} and {b} are neighbours only one way")

    reached, to_visit = set(), [territories[0]["id"]]
    while to_visit:
        current = to_visit.pop()
        if current not in reached:
            reached.add(current)
            to_visit.extend(neighbors[current])
    if len(reached) < len(territories):
        raise MapError(f"Not all connected: {sorted(set(neighbors) - reached)} can't be reached")

    shapes = shapes_of(world)
    labels = {t["id"]: label_of(world, t) for t in territories}
    for territory_id, shape in shapes.items():
        if not shape.is_valid:
            raise MapError(f"{territory_id}'s outline crosses itself")
        label = labels[territory_id]
        if not shape.contains(label):
            raise MapError(f"{territory_id}'s label is outside its outline")
        if shape.exterior.distance(label) < SMALLEST_RADIUS:
            raise MapError(f"{territory_id} is too narrow for its army badge")

    for (a, shape_a), (b, shape_b) in combinations(shapes.items(), 2):
        # Rounding to 4 decimals can make neighbours overlap by a hair.
        if shape_a.intersection(shape_b).area > 1e-4:
            raise MapError(f"{a} and {b} overlap")

    for a, b, length in borders(world):
        if length < SHORTEST_BORDER:
            raise MapError(f"The border from {a} to {b} is too short to see")

    for (a, shape_a), (b, shape_b) in combinations(shapes.items(), 2):
        if b not in neighbors[a] and shape_a.distance(shape_b) < SMALLEST_GAP:
            raise MapError(f"{a} and {b} seem to touch, but they aren't neighbours")

    for a, b in world["seaRoutes"]:
        line = LineString([labels[a], labels[b]])
        for other, shape in shapes.items():
            if other not in (a, b) and line.intersects(shape):
                raise MapError(f"The sea route from {a} to {b} crosses {other}")


# Writing ---------------------------------------------------------------------


def to_json(world):
    """JSON with one line per continent, territory and sea route, so that diffs are short."""
    lines = []
    for key, value in world.items():
        if isinstance(value, list):
            items = ",\n".join("    " + json.dumps(item) for item in value)
            lines.append(f"  {json.dumps(key)}: [\n{items}\n  ]")
        else:
            lines.append(f"  {json.dumps(key)}: {json.dumps(value)}")
    return "{\n" + ",\n".join(lines) + "\n}\n"


# Muted colours, one per continent. The game itself colours territories by owner.
PREVIEW_COLORS = ["#b8cfe0", "#cfe0b8", "#f0dcae", "#e3c1cf", "#d3c5e6", "#eec4a8"]
PREVIEW_WIDTH = 900


def to_svg(world):
    """A preview picture. It can also be edited by hand and given to svg2map.py."""
    width = PREVIEW_WIDTH
    height = round(width / world["aspectRatio"])

    def place(point):
        return f"{point[0] * width:.2f} {point[1] * height:.2f}"

    def text(point, words, size, dy=0, extra=""):
        x, y = point[0] * width, point[1] * height + dy
        return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}"{extra}>{escape(words)}</text>'

    labels = {t["id"]: t["labelPoint"] for t in world["territories"]}
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"'
        ' font-family="system-ui, sans-serif" text-anchor="middle" fill="#121417">',
        f'<rect width="{width}" height="{height}" fill="#f4f2ed"/>',
        '<g stroke="#5c5f63" stroke-width="3" stroke-dasharray="9 9">',
    ]
    for a, b in world["seaRoutes"]:
        (x1, y1), (x2, y2) = (place(labels[t]).split() for t in (a, b))
        out.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"/>')
    out.append("</g>")

    # cycle() starts again at the first colour if there are more continents than colours.
    for continent, color in zip(world["continents"], cycle(PREVIEW_COLORS), strict=False):
        out.append(f'<g id="{continent["id"]}" fill="{color}" stroke="#ffffff" stroke-width="4">')
        for t in world["territories"]:
            if t["continent"] == continent["id"]:
                path = " L".join(place(p) for p in t["polygon"])
                out.append(f'<path id="{t["id"]}" d="M{path} Z"/>')
        out.append("</g>")

    for t in world["territories"]:
        out.append(text(t["labelPoint"], t["name"], 17, dy=2))
        out.append(text(t["labelPoint"], t["id"], 14, dy=20, extra=' fill="#5c5f63"'))
    for c in world["continents"]:
        words = f"{c['name']} +{c['bonus']}"
        out.append(text(c["labelPoint"], words, 24, dy=8, extra=' font-weight="700"'))
    out.append("</svg>")
    return "\n".join(out) + "\n"


def save(world, root=ROOT):
    """Writes the preview, checks the map, and then writes the file the game loads."""

    def write(name, content):
        (root / name).write_text(content)
        print(f"Saved {name}")

    # The preview comes first, because it helps to fix whatever the check finds.
    write(f"docs/maps/{world['id']}.svg", to_svg(world))
    check(world)
    write(f"src/maps/{world['id']}.json", to_json(world))
