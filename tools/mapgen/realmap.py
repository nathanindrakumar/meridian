"""Draws realistic maps, from the shapes that land.py saved.

Real places are awkward to play on: some are huge, some are tiny, and few regions are shaped
like a phone. So this fits them to the screen, evens out their sizes a little, smooths their
coastlines, and finds room for every badge and name.
"""

import numpy as np
from shapely import (
    MultiPoint,
    affinity,
    contains_xy,
    coverage_clean,
    coverage_simplify,
    get_coordinates,
    get_parts,
    make_valid,
    maximum_inscribed_circle,
    prepare,
    transform,
    union_all,
)
from shapely.geometry import MultiPolygon, Point, Polygon
from shapely.ops import nearest_points

import land
import mapfile
from mapfile import NAME_DOWN, NAME_HEIGHT, name_width
from outlines import round_corners, soften

JOIN = 0.018  # Half the length of a border that join_up() makes.
STRAIT = 0.025  # How wide to make a strait that would be too narrow to see.
NORTH = 63  # In degrees. See mercator().
ROUNDS = 40  # How often even_out() moves the borders a little.
DETAIL = 0.00006  # In square map units. Smaller bumps in a border are smoothed away.
SMALLEST_ISLAND = 0.0002  # In square map units, about 4 px wide on a small iPhone.


def reshape(lands, move):
    """Moves every point of every territory. `move` takes a whole array of points.

    Processors differ in the 16th digit of a sine or a logarithm. Over many steps that
    could grow into a map that looks different on another computer, so round it off.
    """
    return [transform(each, lambda points: np.round(move(points), 6)) for each in lands]


# Fitting the map to the screen --------------------------------------------------


def flatten(center):
    """A projection from the globe to a flat map that keeps the sizes of places right.

    This is Lambert's azimuthal equal-area projection. South is down, as on the screen.
    """
    lon0, lat0 = np.radians(center)

    def project(points):
        lon, lat = np.radians(points.T)
        across = np.cos(lat) * np.cos(lon - lon0)
        scale = np.sqrt(2 / (1 + np.sin(lat0) * np.sin(lat) + np.cos(lat0) * across))
        x = scale * np.cos(lat) * np.sin(lon - lon0)
        y = scale * (np.cos(lat0) * np.sin(lat) - np.sin(lat0) * across)
        return np.stack([x, -y], axis=1)

    return project


def mercator(points):
    """The flat world map that everyone knows, with straight lines of longitude and latitude.

    It keeps the shapes of places right, but stretches the far north a lot. So north of
    NORTH the stretching stops growing, or Greenland would look bigger than Africa.
    """
    lon, lat = np.radians(points.T)
    north = np.radians(NORTH)
    y = np.log(np.tan(np.pi / 4 + np.minimum(lat, north) / 2))
    return np.stack([lon, -y - np.maximum(lat - north, 0) / np.cos(north)], axis=1)


def pin(places):
    """A stretchy sheet that puts some places where the settings say, and the rest between.

    Each place is [longitude, latitude, x, y]. This is a thin-plate spline: the smoothest way
    to bend a flat sheet so that it passes through every pin.
    """
    places = np.array(places, dtype=float)
    pins, targets = places[:, :2], places[:, 2:]

    def bending(points):
        apart = ((points[:, None] - pins[None]) ** 2).sum(axis=2)
        return np.where(apart > 0, apart * np.log(np.maximum(apart, 1e-12)), 0)

    def flat(points):
        return np.column_stack([np.ones(len(points)), points])

    size = len(pins)
    system = np.zeros((size + 3, size + 3))
    system[:size, :size] = bending(pins)
    system[:size, size:] = flat(pins)
    system[size:, :size] = flat(pins).T
    weights = np.linalg.solve(system, np.vstack([targets, np.zeros((3, 2))]))

    def project(points):
        # A plain sum rather than @, which can round the same point differently in another
        # batch. Then outlines wouldn't close, and neighbours would no longer touch.
        parts = np.column_stack([bending(points), flat(points)])
        return (parts[..., None] * weights).sum(axis=1)

    return project


def fit(lands, box):
    """Stretches the whole map to fill a box: its left, top, right and bottom."""
    left, top, right, bottom = union_all(lands).bounds
    scale = np.array([(box[2] - box[0]) / (right - left), (box[3] - box[1]) / (bottom - top)])
    return reshape(lands, lambda points: (points - [left, top]) * scale + box[:2])


def even_out(lands, evenness, sizes):
    """Makes small territories bigger and big ones smaller, while borders keep touching.

    With an evenness of 0 nothing changes, and with 1 they would all end up the same size.
    `sizes` has a number for each: 1.5 makes a territory half as big again as it would be.
    This is the rubber sheet method that Dougenik, Chrisman and Niemeyer published in 1985:
    every territory pushes all points away from its middle, or pulls them closer, until it
    has the size it should have.
    """
    areas = np.array([each.area for each in lands])
    goals = areas ** (1 - evenness) * sizes
    goals *= areas.sum() / goals.sum()
    for _ in range(ROUNDS):
        areas = np.array([each.area for each in lands])
        middles = np.array([each.centroid.coords[0] for each in lands])
        radii = np.sqrt(areas / np.pi)
        push = np.sqrt(goals / np.pi) - radii
        # Small steps, or the sheet folds over itself where a lot has to change.
        error = np.maximum(areas, goals) / np.minimum(areas, goals)
        calm = 1 / (1 + error.mean())

        def move(points, middles=middles, radii=radii, push=push, calm=calm):
            away = points[:, None] - middles[None]
            distance = np.maximum(np.hypot(away[..., 0], away[..., 1]), 1e-9)
            near = distance / radii
            force = push * np.where(near > 1, 1 / near, near**2 * (4 - 3 * near))
            return points + calm * (away / distance[..., None] * force[..., None]).sum(axis=1)

        lands = reshape(lands, move)
    # A narrow inlet can still fold over itself, so tidy that up.
    return coverage_clean([make_valid(each, method="structure") for each in lands])


def keep_shapes(before, after, territories):
    """Puts islands with a `scale` back in their own shape, that many times as large.

    even_out() bends the land as it stretches it. That hardly shows on a continent, but it
    turns Great Britain into a bean.
    """
    lands = list(after)
    for index, territory in enumerate(territories):
        if "scale" in territory:
            island, scale = before[index], territory["scale"]
            (x, y), (old_x, old_y) = (each.centroid.coords[0] for each in (after[index], island))
            moved = affinity.translate(island, x - old_x, y - old_y)
            lands[index] = affinity.scale(moved, scale, scale, origin=(x, y))
    return lands


def adjust(lands, territories):
    """Moves or grows the territories whose settings ask for it, before anything else."""
    lands = list(lands)
    for index, territory in enumerate(territories):
        each = lands[index]
        if "move" in territory:
            each = affinity.translate(each, *territory["move"])
        if "grow" in territory:
            others = union_all([other for i, other in enumerate(lands) if i != index])
            # Leave the straits open, or an island would become part of the mainland.
            bigger = each.buffer(territory["grow"]).difference(others.buffer(STRAIT))
            each = each.union(bigger)
        lands[index] = MultiPolygon([p for p in get_parts(each) if p.geom_type == "Polygon"])
    return lands


def widen(lands, territories):
    """Takes a strip from the neighbours of any territory that is too thin to see.

    The part of West Bengal between Nepal and Bangladesh is only 20 km across, for example.
    """
    coast = union_all(lands)
    for index, territory in enumerate(territories):
        if "widen" in territory:
            wider = lands[index].buffer(territory["widen"]).intersection(coast)
            lands = [each.difference(wider) for each in lands]
            lands[index] = wider
    return coverage_clean(lands)


def move_apart(lands, pairs):
    """Opens up the water between two territories. The first of each pair makes room.

    A pair can also say how wide the strait should be.
    """
    lands = list(lands)
    for a, b, *width in pairs:
        lands[a] = lands[a].difference(lands[b].buffer(*width or [STRAIT]))
    return lands


def join_up(lands, pairs):
    """Gives pairs of territories a border long enough to see.

    Real ones can meet almost in a point, as Afghanistan and China do. Then nobody could
    tell from the map whether you can attack across it. This puts a small disc of land
    where the two are closest, and gives each of them half. It also keeps the territories
    on either side of that border apart. A pair can also say how large the disc should be.
    """
    for a, b, *size in pairs:
        radius = size[0] if size else JOIN
        (ax, ay), (bx, by) = (point.coords[0] for point in nearest_points(lands[a], lands[b]))
        middle = np.array([(ax + bx) / 2, (ay + by) / 2])
        shared = lands[a].buffer(1e-6).intersection(lands[b].buffer(1e-6))
        if not shared.is_empty:
            middle = np.array(shared.centroid.coords[0])
            if shared.distance(Point(middle)) > radius:
                # The border is in pieces, and this is between them. Go for the longest.
                longest = max(get_parts(shared), key=lambda piece: piece.area)
                middle = np.array(longest.centroid.coords[0])
        disc = Point(middle).buffer(radius)
        # The new border runs straight through the disc, across the line between the
        # parts of the two territories that are near it.
        near = [each.intersection(Point(middle).buffer(3 * radius)) for each in (lands[a], lands[b])]
        ahead = np.subtract(near[1].centroid.coords[0], near[0].centroid.coords[0])
        ahead *= 2 * radius / np.hypot(*ahead)
        side = np.array([-ahead[1], ahead[0]])
        half = Polygon([middle - side, middle + side, middle + side + ahead, middle - side + ahead])
        lands = [each.difference(disc) for each in lands]
        lands[a] = lands[a].union(disc.difference(half))
        lands[b] = lands[b].union(disc.intersection(half))
    return coverage_clean(lands)


def smooth(lands, detail=DETAIL):
    """Simplifies and rounds the coastlines, and drops islands too small to see.

    Returns the islands of every territory, the largest first.
    """
    lands = coverage_simplify(lands, np.sqrt(detail))
    parts, owners = [], []
    for owner, each in enumerate(lands):
        pieces = sorted(get_parts(each), key=lambda piece: -piece.area)
        for index, piece in enumerate(pieces):
            if index == 0 or piece.area > SMALLEST_ISLAND * detail / DETAIL:
                parts.append(Polygon(piece.exterior))
                owners.append(owner)
    # Rounding adds points that hardly show, so take most of them out again.
    rounded = soften(parts, lambda edge: round_corners(edge, 1))
    smoothed = coverage_simplify(rounded, 0.001 * np.sqrt(detail / DETAIL))
    return [
        [part for part, owner in zip(smoothed, owners, strict=True) if owner == index]
        for index in range(len(lands))
    ]


# Finding room for the labels ----------------------------------------------------

# These match MapView.tsx and styles.css, where the map is 300 units wide.
REGION_SIZE = 1.35  # The names of continents are this much bigger, and bolder.
AIR = 1.5 / 300  # The least space to leave between two labels.
TRIES = 30  # How many arrangements of the labels to compare.

ROUTE_SHOWN = 12 / 300  # The labels try to show this much of a sea route: a whole dash.
NEARBY = 0.2  # Longer sea routes show enough, wherever the labels are.
STEP = 0.002  # The size of a square in the picture of the sea.


def overlap(low_a, high_a, low_b, high_b):
    """How far two stretches of a line overlap. Below 0, it is the gap between them."""
    return np.minimum(high_a, high_b) - np.maximum(low_a, low_b)


def crowding(points, width, others, widths):
    """How badly a label at each of `points` would get in the way of the other labels."""
    x, y = points[:, 0:1], points[:, 1:2]
    ox, oy = others[None, :, 0], others[None, :, 1]

    def badge_on_name(bx, by, nx, ny, name):
        across = np.maximum(np.abs(bx - nx) - name / 2, 0)
        down = np.maximum(np.abs(by - mapfile.BADGE_UP - ny - NAME_DOWN) - NAME_HEIGHT / 2, 0)
        return np.maximum(mapfile.BADGE + AIR - np.hypot(across, down), 0)

    badges = np.maximum(2 * mapfile.BADGE + 2 * AIR - np.hypot(x - ox, y - oy), 0)
    across = overlap(x - width / 2, x + width / 2, ox - widths / 2, ox + widths / 2) + 2 * AIR
    down = overlap(y, y + NAME_HEIGHT, oy, oy + NAME_HEIGHT) + AIR
    names = np.minimum(np.maximum(across, 0), np.maximum(down, 0) * 2)
    worst = badges + badge_on_name(x, y, ox, oy, widths) + badge_on_name(ox, oy, x, y, width)
    return (worst + names).sum(axis=1)


SEA = -1


def owners_of(islands, size):
    """The map in small squares, each with the position of its territory, or SEA.

    Land gets a rim of one square, so that a route can't clip a corner between two of them.
    """
    width, height = size
    squares = np.full((round(height / STEP) + 1, round(width / STEP) + 1), SEA)
    for index, parts in enumerate(islands):
        for part in (part.buffer(STEP) for part in parts):
            left, top, right, bottom = (max(int(edge / STEP), 0) for edge in part.bounds)
            window = squares[top : bottom + 1, left : right + 1]
            rows, columns = np.indices(window.shape)
            prepare(part)
            x, y = (left + columns + 0.5) * STEP, (top + rows + 0.5) * STEP
            window[contains_xy(part, x, y)] = index
    return squares


def hidden(points, width, other, other_width, owners, ends, needed=ROUTE_SHOWN):
    """How badly a sea route would show, for a label at each of `points`.

    The route goes to the label at `other`. It lies under all land, badges and names, and it
    shouldn't seem to pass through a territory that isn't one of its two `ends`. `needed` is
    how much of it should be in view.
    """
    steps = np.arange(0.5, 80) / 80
    x = points[:, 0:1] + (other[0] - points[:, 0:1]) * steps
    y = points[:, 1:2] + (other[1] - points[:, 1:2]) * steps
    rows = np.clip((y / STEP).astype(int), 0, owners.shape[0] - 1)
    columns = np.clip((x / STEP).astype(int), 0, owners.shape[1] - 1)
    under = owners[rows, columns]
    shows = under == SEA
    crosses = ~shows & (under != ends[0]) & (under != ends[1])
    for px, py, name in (points[:, 0:1], points[:, 1:2], width), (*other, other_width):
        shows &= (x - px) ** 2 + (y - py + mapfile.BADGE_UP) ** 2 > mapfile.BADGE**2
        shows &= (np.abs(x - px) > name / 2) | (np.abs(y - py - NAME_DOWN) > NAME_HEIGHT / 2)
    length = np.hypot(points[:, 0] - other[0], points[:, 1] - other[1])
    too_little = np.maximum(needed - shows.mean(axis=1) * length, 0)
    return too_little + crosses.mean(axis=1) * length


def place_labels(islands, names, fixed, size, routes=(), rows=()):
    """Picks a spot in every territory, so that badges and names stay clear of each other.

    `fixed` has the names of the continents, which stay where the settings put them. The
    labels also keep off the sea `routes`, which are pairs of positions in `names`, and off
    the `rows`: the heights at which names slide from side to side.
    """
    regions = [name_width(name) * REGION_SIZE for name, _ in fixed]
    widths = np.array([name_width(name) for name in names] + regions)
    width, height = size
    owners = owners_of(islands, size)
    across_from = [[] for _ in names]
    for a, b in routes:
        strait = MultiPolygon(islands[a]).distance(MultiPolygon(islands[b]))
        if strait < NEARBY:
            needed = 0 if strait < mapfile.NARROW_STRAIT else ROUTE_SHOWN
            across_from[a].append((b, needed))
            across_from[b].append((a, needed))
    spots, scores = [], []
    for index, parts in enumerate(islands):
        home = parts[0]
        rest = islands[:index] + islands[index + 1 :]
        others = union_all([part for every in rest for part in every])
        left, top, right, bottom = home.bounds
        across, down = np.arange(left, right, 0.006), np.arange(top, bottom, 0.006)
        grid = MultiPoint(np.stack(np.meshgrid(across, down), axis=-1).reshape(-1, 2))
        middle = maximum_inscribed_circle(home, tolerance=0.001).coords[0]
        inside = grid.intersection(home.buffer(-0.004))
        points = np.vstack([[middle], get_coordinates(inside)])
        # Most of the badge on its own land is good, but none on someone else's matters more.
        badges = MultiPoint(points - [0, mapfile.BADGE_UP]).geoms
        room = np.array([others.distance(badge) for badge in badges])
        depth = np.array([home.exterior.distance(badge) for badge in badges])
        score = 25 * np.maximum(mapfile.BADGE_ROOM + 0.002 - room, 0)
        score += 0.5 * np.maximum(mapfile.BADGE_ROOM - depth, 0)
        # Keep the name on the map too.
        x, y = points.T
        over = np.maximum(widths[index] / 2 + AIR - np.minimum(x, width - x), 0)
        over += np.maximum(mapfile.BADGE + mapfile.BADGE_UP - y, 0)
        over += np.maximum(y + 0.06 - height, 0)
        for row in rows:
            top, bottom = row - NAME_HEIGHT / 2 - AIR, row + NAME_HEIGHT / 2 + AIR
            highest = y - mapfile.BADGE_UP - mapfile.BADGE
            lowest = y + NAME_DOWN + NAME_HEIGHT / 2
            over += np.maximum(np.minimum(lowest - top, bottom - highest), 0)
        spots.append(points)
        scores.append(score + 10 * over)

    # The settings give the middle of a continent's name, but the sums expect a badge above.
    away = [[x, y - NAME_DOWN] for _, (x, y) in fixed]
    rng = np.random.default_rng(1)
    best, least = None, np.inf
    for _ in range(TRIES):
        # Every label in turn moves to the best spot that the others leave it, until none
        # of them wants to move. Another order can end in a better arrangement.
        chosen = np.array([points[0] for points in spots] + away).reshape(-1, 2)
        before = None
        while before is None or not np.array_equal(chosen, before):
            before = chosen.copy()
            total = 0
            for index in rng.permutation(len(spots)):
                rest = np.arange(len(chosen)) != index
                clash = crowding(spots[index], widths[index], chosen[rest], widths[rest])
                for end, needed in across_from[index]:
                    ends = (index, end)
                    label = (chosen[end], widths[end])
                    clash += hidden(spots[index], widths[index], *label, owners, ends, needed)
                cost = np.round(scores[index] + 6 * clash, 9)
                chosen[index] = spots[index][np.argmin(cost)]
                total += cost.min()
        if round(total, 6) < least:
            best, least = chosen, round(total, 6)
    return best[: len(spots)]


# Putting it together ------------------------------------------------------------


def pairs_in(settings, setting, names):
    """The pairs that a setting lists by name, as positions in `names`."""
    pairs = settings.get(setting, [])
    return [(names.index(a), names.index(b), *more) for a, b, *more in pairs]


def generate(settings):
    territories = land.territories_of(settings)
    names = [territory["name"] for territory in territories]
    view = settings["view"]
    if "places" in view:
        project = pin(view["places"])
    else:
        project = flatten(view["center"]) if "center" in view else mercator
    lands = fit(reshape(land.load(settings), project), view["box"])
    lands = adjust(lands, territories)
    sizes = np.array([territory.get("size", 1) for territory in territories])
    lands = keep_shapes(lands, even_out(lands, view["evenness"], sizes), territories)
    lands = fit(lands, view["box"])
    lands = move_apart(widen(lands, territories), pairs_in(view, "apart", names))
    lands = join_up(lands, pairs_in(view, "touch", names))
    islands = smooth(lands, view.get("coast", DETAIL))
    fixed = [(f"{c['name']} +{c['bonus']}", c["label"]) for c in settings["continents"]]
    routes = pairs_in(settings, "sea_routes", names)
    size = mapfile.size_of(settings["aspect_ratio"], settings.get("grid_width", mapfile.GRID))
    rows = ()
    if settings["aspect_ratio"] > 1:
        # On a wide map, the game slides the names of continents along their row. So keep all
        # of the row clear, and not only the spots where the names start.
        fixed, rows = [], sorted({y for _, (_, y) in fixed})
    labels = place_labels(islands, names, fixed, size, routes, rows)
    return mapfile.build(settings, islands, labels)
