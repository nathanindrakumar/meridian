"""What mapgen.py and svg2map.py share: settings, neighbours, checks and output files.

Shapes are shapely polygons in "map units", in which distances mean the same in both
directions. One unit is as wide as an ordinary map, so x runs from 0 to 1. A map with a
`grid_width` of 450 is half as wide again, and there x runs from 0 to 1.5. The JSON file
stretches both x and y to 0-1, as docs/PLAN.md asks.
"""

import json
import tomllib
from html import escape
from itertools import combinations, cycle
from pathlib import Path

from shapely import maximum_inscribed_circle, union_all
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
MAPS = HERE / "maps"  # One settings file per map, named after its id.

GRID = 300  # How wide the game draws an ordinary map, in the units of its badges and text.

# In map units, where 1 is the width of an ordinary map: about 300 px on a small iPhone.
SHORTEST_BORDER = 0.03  # Any shorter, and you can't tell whether two territories touch.
SMALLEST_GAP = 0.015  # Any closer, and territories seem to touch when they don't.
BADGE = 10 / 300  # The radius of an army badge, as MapView.tsx draws it.
BADGE_UP = 3 / 300  # Its middle is this far above the label point.
BADGE_ROOM = 0.035  # From there to anyone else's land. Any less, and the badge covers it.
NAME_DOWN = 12 / 300  # From the label point down to the middle of the name.
NAME_HEIGHT = 7 / 300
SHORTEST_ROUTE = 8 / 300  # A dash and a gap. If less of a sea route shows, you can miss it.
NARROW_STRAIT = 2.5 / 300  # Land this close seems to touch, so it needs no visible route.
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


def size_of(aspect, grid_width=GRID):
    """The width and height of a map, in map units."""
    width = grid_width / GRID
    return width, width / aspect


def islands_of(continent):
    """The separate pieces of a continent, each with an outline and territories.

    Most continents are a single piece, and then the settings leave out `islands`.
    """
    return continent.get("islands", [continent])


def names_in(continent):
    listed = [each for island in islands_of(continent) for each in island["territories"]]
    # A realistic map also says which land each territory is made of.
    return [each if isinstance(each, str) else each["name"] for each in listed]


def territory_ids(settings):
    """All ids in order: t01, t02 and so on, continent by continent."""
    count = sum(len(names_in(c)) for c in settings["continents"])
    return [f"t{number:02}" for number in range(1, count + 1)]


# Building --------------------------------------------------------------------


def build(settings, shapes, labels=None):
    """Turns one shape per territory, in id order, into the map's JSON structure.

    A shape is a polygon, or a list of them for a territory made of several islands. The
    first island is the one with the label. Labels go in the roomiest spot, unless `labels`
    has a point for each.
    """
    aspect = settings["aspect_ratio"]
    grid_width = settings.get("grid_width", GRID)
    width, height = size_of(aspect, grid_width)
    # Points are between 0 and 1, so on a wider map the same step covers more ground.
    decimals = DECIMALS + (grid_width > GRID)

    def to_json_point(x, y):
        return [round(x / width, decimals), round(y / height, decimals)]

    def outline(polygon):
        return [to_json_point(*point) for point in polygon.exterior.coords[:-1]]

    territories = []
    ids = iter(zip(territory_ids(settings), shapes, strict=True))
    for continent in settings["continents"]:
        for name in names_in(continent):
            territory_id, shape = next(ids)
            home, *islands = shape if isinstance(shape, list) else [shape]
            # The centre of the largest circle that fits inside. It is the roomiest place
            # for the army badge, and unlike the centroid it is always on land.
            center = maximum_inscribed_circle(home, tolerance=0.001).coords[0]
            if labels is not None:
                center = labels[len(territories)]
            territory = {
                "id": territory_id,
                "name": name,
                "continent": continent["id"],
                "polygon": outline(home),
                "labelPoint": to_json_point(*center),
                "neighbors": [],
            }
            if islands:
                territory["islands"] = [outline(island) for island in islands]
            territories.append(territory)

    # Settings can call the ends of a sea route by id or, if that's easier, by name.
    id_of = {t["name"]: t["id"] for t in territories}
    sea_routes = [[id_of.get(end, end) for end in route] for route in settings["sea_routes"]]

    world = {
        "id": settings["id"],
        "name": settings["name"],
        "description": settings["description"],
        "kind": settings["kind"],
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
        "seaRoutes": sea_routes,
    }
    if settings.get("wraps"):
        world["wraps"] = True
    if grid_width != GRID:
        world["gridWidth"] = grid_width

    by_id = {t["id"]: t for t in territories}
    links = [(a, b) for a, b, _length in borders(world)] + sea_routes
    for a, b in links:
        if a not in by_id or b not in by_id:
            raise MapError(f"The sea route {a} to {b} names an unknown territory")
        by_id[a]["neighbors"].append(b)
        by_id[b]["neighbors"].append(a)
    for territory in territories:
        territory["neighbors"].sort()
    return world


def outlines_of(territory):
    """The outline of every piece of a territory, as they are in the map file."""
    return [territory["polygon"], *territory.get("islands", [])]


def size_of_world(world):
    return size_of(world["aspectRatio"], world.get("gridWidth", GRID))


def shapes_of(world):
    """The territories' shapes in map units, by id."""
    width, height = size_of_world(world)

    def shape(territory):
        outlines = outlines_of(territory)
        pieces = [Polygon([(x * width, y * height) for x, y in each]) for each in outlines]
        return pieces[0] if len(pieces) == 1 else MultiPolygon(pieces)

    return {territory["id"]: shape(territory) for territory in world["territories"]}


def route_lines(world, a, b):
    """The line that shows a sea route, between the labels of two territories.

    On a map that wraps, the way round the edge can be shorter. That takes two lines: one
    from each label to a point past the edge.
    """
    (ax, ay), (bx, by) = ((p.x, p.y) for p in (a, b))
    width, _height = size_of_world(world)
    if not world.get("wraps") or abs(ax - bx) <= width / 2:
        return [LineString([(ax, ay), (bx, by)])]
    turn = width if ax < bx else -width
    return [
        LineString([(ax, ay), (bx - turn, by)]),
        LineString([(ax + turn, ay), (bx, by)]),
    ]


def label_of(world, territory):
    x, y = territory["labelPoint"]
    width, height = size_of_world(world)
    return Point(x * width, y * height)


NARROW, WIDE = set("fijlrtI'. "), set("mwMW")


def name_width(name):
    """Roughly how wide a name is on the map. A little generous, as fonts differ."""

    def em(letter):
        if letter in NARROW:
            return 0.36
        if letter in WIDE:
            return 0.92
        return 0.72 if letter.isupper() else 0.6

    return sum(em(letter) for letter in name) * 7.25 / 300


def seen(world, a, b):
    """How much of a sea route shows. Land, badges and names are drawn on top of it."""
    labels = {t["id"]: label_of(world, t) for t in world["territories"]}
    on_top = list(shapes_of(world).values())
    for territory in world["territories"]:
        x, y = labels[territory["id"]].coords[0]
        half, middle = name_width(territory["name"]) / 2, y + NAME_DOWN
        on_top.append(Point(x, y - BADGE_UP).buffer(BADGE))
        on_top.append(box(x - half, middle - NAME_HEIGHT / 2, x + half, middle + NAME_HEIGHT / 2))
    lines = MultiLineString(route_lines(world, labels[a], labels[b]))
    return lines.difference(union_all(on_top)).length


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

    for (a, shape_a), (b, shape_b) in combinations(shapes.items(), 2):
        # Rounding to 4 decimals can make neighbours overlap by a hair.
        if shape_a.intersection(shape_b).area > 1e-4:
            raise MapError(f"{a} and {b} overlap")

    for territory_id, label in labels.items():
        # The badge may hang over the sea, but not over anyone else's land.
        badge = Point(label.x, label.y - BADGE_UP)
        if any(
            other.distance(badge) < BADGE_ROOM
            for other_id, other in shapes.items()
            if other_id != territory_id
        ):
            raise MapError(f"{territory_id} is too narrow for its army badge")

    for a, b, length in borders(world):
        if length < SHORTEST_BORDER:
            raise MapError(f"The border from {a} to {b} is too short to see")

    for (a, shape_a), (b, shape_b) in combinations(shapes.items(), 2):
        if b not in neighbors[a] and shape_a.distance(shape_b) < SMALLEST_GAP:
            raise MapError(f"{a} and {b} seem to touch, but they aren't neighbours")

    for a, b in world["seaRoutes"]:
        for line in route_lines(world, labels[a], labels[b]):
            for other, shape in shapes.items():
                if other not in (a, b) and line.intersects(shape):
                    raise MapError(f"The sea route from {a} to {b} crosses {other}")
        is_narrow = shapes[a].distance(shapes[b]) < NARROW_STRAIT
        if not is_narrow and seen(world, a, b) < SHORTEST_ROUTE:
            raise MapError(f"The sea route from {a} to {b} is hard to see")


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
    width = round(PREVIEW_WIDTH * size_of_world(world)[0])
    height = round(width / world["aspectRatio"])

    def place(point):
        return f"{point[0] * width:.2f} {point[1] * height:.2f}"

    def text(point, words, size, dy=0, extra=""):
        x, y = point[0] * width, point[1] * height + dy
        return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}"{extra}>{escape(words)}</text>'

    labels = {t["id"]: label_of(world, t) for t in world["territories"]}
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"'
        ' font-family="system-ui, sans-serif" text-anchor="middle" fill="#121417">',
        f'<rect width="{width}" height="{height}" fill="#f4f2ed"/>',
        '<g stroke="#5c5f63" stroke-width="3" stroke-dasharray="9 9">',
    ]
    for a, b in world["seaRoutes"]:
        for line in route_lines(world, labels[a], labels[b]):
            (x1, y1), (x2, y2) = (
                [f"{PREVIEW_WIDTH * n:.2f}" for n in end] for end in line.coords
            )
            out.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"/>')
    out.append("</g>")

    # cycle() starts again at the first colour if there are more continents than colours.
    for continent, color in zip(world["continents"], cycle(PREVIEW_COLORS), strict=False):
        out.append(f'<g id="{continent["id"]}" fill="{color}" stroke="#ffffff" stroke-width="4">')
        for t in world["territories"]:
            if t["continent"] == continent["id"]:
                pieces = (" L".join(place(p) for p in piece) for piece in outlines_of(t))
                path = " ".join(f"M{piece} Z" for piece in pieces)
                out.append(f'<path id="{t["id"]}" d="{path}"/>')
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
