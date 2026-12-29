"""Fetches real coastlines and borders for a realistic map.

    python tools/mapgen/land.py south-asia

Reads which places make up each territory from the map's settings file, takes their shapes
from Natural Earth (https://www.naturalearthdata.com), and saves them in tools/mapgen/land.
Natural Earth is in the public domain. mapgen.py then draws the map from that small file, so
only this script needs the internet.
"""

import argparse
import json
import urllib.request
from pathlib import Path

import shapefile
from shapely import affinity, coverage_clean, coverage_simplify, get_parts, make_valid, union_all
from shapely.geometry import MultiPolygon, Polygon, shape

import mapfile
from mapfile import MapError

URL = (
    "https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces.zip"
)
DOWNLOAD = Path(__file__).parent / ".cache" / URL.rpartition("/")[2]
LAND = Path(__file__).parent / "land"

# In degrees. Finer than anyone can see on a phone, and coarse enough for a small file.
SNAP = 0.01  # Countries don't always meet exactly, so close gaps up to this wide.
DECIMALS = 3


def codes_of(place):
    """What a place can be called in the settings, from the most precise name to the least.

    IN-RJ is a state, IND:South is a region of a country, and IND is all of it. GUF is
    French Guiana, which Natural Earth keeps with France but also gives a code of its own.
    """
    country = place["adm0_a3"]
    return [place["iso_3166_2"], f"{country}:{place['region']}", place["gu_a3"], country]


def choose(places, territories, leave_out=()):
    """Pairs every place with the territory that names it most precisely, if any does.

    So one territory can have Tibet and another the rest of China. `leave_out` is for places
    that no territory should have, such as islands far from the rest of their country.
    """
    wanted = {code: territory["name"] for territory in territories for code in territory["land"]}
    if len(wanted) < sum(len(territory["land"]) for territory in territories):
        raise MapError("Two territories ask for the same land")
    wanted |= {code: None for code in leave_out}
    chosen, used = [], set()
    for place in places:
        code = next((code for code in codes_of(place) if code in wanted), None)
        if code:
            used.add(code)
            if wanted[code]:
                chosen.append((place, wanted[code]))
    if unknown := sorted(set(wanted) - used):
        raise MapError(f"Natural Earth has nothing called {', '.join(unknown)}")
    return chosen


def merge(shapes, seam, detail):
    """Joins the shapes of each territory. `shapes` is a list of them for every name."""

    def past_the_seam(land):
        # The far east of Russia lies beyond 180 degrees, where longitudes start again. An
        # island moves as a whole, or one on the seam would stretch right round the world.
        parts = get_parts(make_valid(land))
        return [affinity.translate(p, 360 if p.centroid.x < seam else 0) for p in parts]

    joined = [
        # Neighbours are a hair apart at times, so grow them a little to join them up.
        union_all([part.buffer(1e-4) for each in every for part in past_the_seam(each)])
        for every in shapes.values()
    ]
    clean = coverage_clean(joined, snapping_distance=SNAP, gap_width=SNAP)
    simple = coverage_simplify(clean, detail)
    smallest = (detail * 2) ** 2
    merged = {}
    for name, land in zip(shapes, simple, strict=True):
        # Lakes are too small to matter, so fill them. Specks of land go, unless a
        # territory consists of them, as the Maldives do.
        parts = [Polygon(part.exterior) for part in get_parts(land) if part.area > 0]
        parts.sort(key=lambda part: -part.area)
        enough = min(smallest, parts[0].area / 20)
        merged[name] = MultiPolygon([part for part in parts if part.area >= enough])
    return merged


def territories_of(settings):
    return [territory for c in settings["continents"] for territory in c["territories"]]


def to_json(settings, merged):
    """One line per territory: its codes, and the outline of every island in degrees."""
    lines = []
    for territory in territories_of(settings):
        islands = [
            [[round(x, DECIMALS), round(y, DECIMALS)] for x, y in part.exterior.coords[:-1]]
            for part in merged[territory["name"]].geoms
        ]
        saved = json.dumps({"land": territory["land"], "islands": islands}, ensure_ascii=False)
        lines.append(f"{json.dumps(territory['name'], ensure_ascii=False)}: {saved}")
    return "{\n" + ",\n".join(lines) + "\n}\n"


def load(settings, folder=LAND):
    """The land of every territory in degrees, in the order of the settings."""
    file = folder / f"{settings['id']}.json"
    saved = json.loads(file.read_text()) if file.exists() else {}
    wanted = {territory["name"]: territory["land"] for territory in territories_of(settings)}
    if wanted != {name: each["land"] for name, each in saved.items()}:
        raise MapError(f"First run: python tools/mapgen/land.py {settings['id']}")
    return [
        MultiPolygon([Polygon(island) for island in saved[name]["islands"]]) for name in wanted
    ]


def fetch(settings):
    if not DOWNLOAD.exists():
        print(f"Downloading {URL}")
        DOWNLOAD.parent.mkdir(exist_ok=True)
        urllib.request.urlretrieve(URL, DOWNLOAD)
    territories = territories_of(settings)
    view = settings["view"]
    with shapefile.Reader(str(DOWNLOAD)) as reader:
        places = [record.as_dict() | {"index": i} for i, record in enumerate(reader.iterRecords())]
        shapes = {territory["name"]: [] for territory in territories}
        for place, name in choose(places, territories, view.get("leave_out", [])):
            shapes[name].append(shape(reader.shape(place["index"]).__geo_interface__))
    return merge(shapes, view.get("seam", -180), view["detail"])


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("map", help="the id of a realistic map, such as south-asia")
    map_id = parser.parse_args().map
    settings = mapfile.load_settings(map_id)
    if settings["kind"] != "realistic":
        raise MapError(f"{map_id} isn't a realistic map, so it has no real land")
    LAND.mkdir(exist_ok=True)
    (LAND / f"{map_id}.json").write_text(to_json(settings, fetch(settings)))
    print(f"Saved tools/mapgen/land/{map_id}.json")


if __name__ == "__main__":
    try:
        main()
    except MapError as problem:
        raise SystemExit(f"Problem with the map: {problem}") from None
