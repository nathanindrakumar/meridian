"""Tests for the map tools. Run with: python -m pytest tools/mapgen"""

import copy
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from shapely.geometry import Point, Polygon, box

import find_seeds
import mapfile
import mapgen
import svg2map

ROOT = Path(__file__).parents[2]


# A fixture with params runs every test that uses it once for each map.
@pytest.fixture(scope="module", params=mapfile.map_ids())
def settings(request):
    return mapfile.load_settings(request.param)


@pytest.fixture(scope="module")
def world(settings):
    return mapgen.generate(settings)


def small_settings():
    """Two continents of two squares each, side by side: t01 t02 | t03 t04."""
    return {
        "id": "small",
        "name": "Small",
        "description": "Four squares.",
        "kind": "fictional",
        "version": 1,
        "aspect_ratio": 1.0,
        "sea_routes": [],
        "continents": [
            {"id": "a", "name": "A", "bonus": 1, "label": [0.2, 0.9], "territories": ["P", "Q"]},
            {"id": "b", "name": "B", "bonus": 1, "label": [0.8, 0.9], "territories": ["R", "S"]},
        ],
    }


def squares():
    return [box(i / 4, 0.2, (i + 1) / 4, 0.5) for i in range(4)]


# The maps in the game --------------------------------------------------------


def test_the_game_uses_exactly_what_the_generator_draws(settings, world):
    """Fails if the settings were changed without running mapgen.py again."""
    name = settings["id"]
    assert (ROOT / f"src/maps/{name}.json").read_text() == mapfile.to_json(world)
    assert (ROOT / f"docs/maps/{name}.svg").read_text() == mapfile.to_svg(world)


def test_meets_the_design_targets(world):
    mapfile.check(world)
    assert 24 <= len(world["territories"]) <= 42
    assert 4 <= len(world["continents"]) <= 6
    for continent in world["continents"]:
        members = [t for t in world["territories"] if t["continent"] == continent["id"]]
        assert 4 <= len(members) <= 12


def test_an_unknown_map_gives_a_list_of_the_real_ones():
    with pytest.raises(mapfile.MapError, match="atlantis.*meridian-world"):
        mapfile.load_settings("atlantis")


def test_the_preview_converts_back_to_the_same_map(settings, world, tmp_path):
    """So the preview can be the starting point for a hand-drawn version."""
    copy_of_preview = tmp_path / "drawing.svg"
    copy_of_preview.write_text(mapfile.to_svg(world))
    if settings["kind"] == "realistic":
        with pytest.raises(mapfile.MapError, match="realistic"):
            svg2map.convert(copy_of_preview, settings)
        return
    again = svg2map.convert(copy_of_preview, settings)
    mapfile.check(again)
    for before, after in zip(world["territories"], again["territories"], strict=True):
        assert after["id"] == before["id"]
        assert after["name"] == before["name"]
        assert after["neighbors"] == before["neighbors"]
        assert after["labelPoint"] == pytest.approx(before["labelPoint"], abs=0.01)
        # Snapping edges together moves a few points slightly. 1.5% of the area is plenty.
        old, new = Polygon(before["polygon"]), Polygon(after["polygon"])
        assert old.symmetric_difference(new).area < 0.015 * old.area
    assert again["seaRoutes"] == world["seaRoutes"]


# Building a map from shapes --------------------------------------------------


def test_finds_neighbours_from_shared_edges():
    world = mapfile.build(small_settings(), squares())
    assert [t["neighbors"] for t in world["territories"]] == [
        ["t02"],
        ["t01", "t03"],
        ["t02", "t04"],
        ["t03"],
    ]
    assert [t["name"] for t in world["territories"]] == ["P", "Q", "R", "S"]
    mapfile.check(world)


def test_a_sea_route_makes_neighbours():
    settings = small_settings()
    settings["sea_routes"] = [["t03", "t04"]]
    shapes = squares()
    shapes[3] = box(0.8, 0.2, 1, 0.5)
    world = mapfile.build(settings, shapes)
    assert world["territories"][3]["neighbors"] == ["t03"]
    mapfile.check(world)


def test_a_sea_route_can_use_names():
    settings = small_settings()
    settings["sea_routes"] = [["R", "S"]]
    shapes = squares()
    shapes[3] = box(0.8, 0.2, 1, 0.5)
    assert mapfile.build(settings, shapes)["seaRoutes"] == [["t03", "t04"]]


def test_a_territory_can_have_islands():
    shapes = squares()
    # P gets a second island, which touches S on the other side of the map.
    shapes[0] = [box(0, 0.2, 0.25, 0.5), box(0.8, 0.5, 1, 0.7)]
    world = mapfile.build(small_settings(), shapes)
    first = world["territories"][0]
    assert len(first["islands"]) == 1
    assert first["neighbors"] == ["t02", "t04"]
    assert mapfile.shapes_of(world)["t01"].area == pytest.approx(0.25 * 0.3 + 0.2 * 0.2)
    assert mapfile.to_svg(world).count(" Z M") == 1
    assert "islands" not in world["territories"][1]
    mapfile.check(world)


def test_a_badge_may_hang_over_the_sea_but_not_over_other_land():
    settings = small_settings()
    settings["sea_routes"] = [["t03", "t04"]]
    shapes = squares()
    shapes[3] = box(0.85, 0.2, 0.9, 0.5)  # Narrower than its badge, with sea all round.
    mapfile.check(mapfile.build(settings, shapes))
    shapes[3] = box(0.755, 0.2, 0.805, 0.5)
    with pytest.raises(mapfile.MapError, match="t04.*narrow"):
        mapfile.check(mapfile.build(settings, shapes))


def test_a_sea_route_can_go_round_the_edge():
    settings = small_settings() | {"sea_routes": [["t01", "t04"]]}
    # Straight across, this route would cross t02 and t03.
    with pytest.raises(mapfile.MapError, match="crosses t02"):
        mapfile.check(mapfile.build(settings, squares()))
    world = mapfile.build(settings | {"wraps": True}, squares())
    mapfile.check(world)
    left, right = (Point(x, 0.35) for x in (0.125, 0.875))
    ends = [list(line.coords) for line in mapfile.route_lines(world, left, right)]
    assert ends == [[(0.125, 0.35), (-0.125, 0.35)], [(1.125, 0.35), (0.875, 0.35)]]


def test_a_map_can_have_a_wider_grid():
    settings = small_settings() | {"grid_width": 600, "sea_routes": [["t01", "t04"]], "wraps": True}
    # Twice as wide as an ordinary map, in the same units. So here t01 is 0.5 across.
    world = mapfile.build(settings, [box(i / 2, 0.4, (i + 1) / 2, 1) for i in range(4)])
    mapfile.check(world)
    assert world["gridWidth"] == 600
    assert world["territories"][0]["polygon"] == [[0.25, 0.2], [0.25, 0.5], [0, 0.5], [0, 0.2]]
    assert mapfile.shapes_of(world)["t02"].bounds == (0.5, 0.4, 1, 1)
    left, right = (Point(x, 0.7) for x in (0.25, 1.75))
    ends = [list(line.coords) for line in mapfile.route_lines(world, left, right)]
    assert ends == [[(0.25, 0.7), (-0.25, 0.7)], [(2.25, 0.7), (1.75, 0.7)]]
    assert "gridWidth" not in mapfile.build(small_settings(), squares())


# Each case damages a good map, and names what the error should mention.
@pytest.mark.parametrize(
    ("damage", "message"),
    [
        (lambda t: t[0].update(labelPoint=[0.9, 0.9]), "t01.*label"),
        (
            lambda t: t[0].update(polygon=[[0, 0.2], [0.25, 0.5], [0.25, 0.2], [0, 0.5]]),
            "t01.*crosses itself",
        ),
        (lambda t: t[0].update(polygon=[[0, 0.2], [0.5, 0.2], [0.5, 0.5], [0, 0.5]]), "overlap"),
        (lambda t: t[0].update(neighbors=[]), "one way"),
        (lambda t: t[3].update(neighbors=[]) or t[2].update(neighbors=["t02"]), "connected"),
        (lambda t: t[1].update(id="t01"), "twice"),
    ],
)
def test_check_catches(damage, message):
    world = copy.deepcopy(mapfile.build(small_settings(), squares()))
    damage(world["territories"])
    with pytest.raises(mapfile.MapError, match=message):
        mapfile.check(world)


def test_check_catches_a_border_too_short_to_see():
    shapes = squares()
    shapes[3] = box(0.75, 0.495, 1, 0.8)
    with pytest.raises(mapfile.MapError, match="t03.*t04.*short"):
        mapfile.check(mapfile.build(small_settings(), shapes))


def test_check_catches_territories_that_only_meet_at_a_corner():
    shapes = squares()
    shapes[3] = box(0.75, 0.5, 1, 0.8)
    with pytest.raises(mapfile.MapError, match="t03.*t04.*short"):
        mapfile.check(mapfile.build(small_settings(), shapes))


def test_check_catches_territories_that_only_seem_to_touch():
    shapes = [box(0, 0.2, 0.25, 0.4), box(0.25, 0.2, 0.5, 0.5)]
    # t03 lies below both, and there is a thin gap between t02 and t04.
    shapes += [box(0.25, 0.5, 0.75, 0.8), box(0.51, 0.2, 0.75, 0.5)]
    with pytest.raises(mapfile.MapError, match="t02 and t04 seem to touch"):
        mapfile.check(mapfile.build(small_settings(), shapes))


def test_check_catches_a_territory_too_narrow_for_its_badge():
    shapes = squares()
    shapes[3] = box(0.75, 0.2, 0.81, 0.5)
    with pytest.raises(mapfile.MapError, match="t04.*narrow"):
        mapfile.check(mapfile.build(small_settings(), shapes))


def test_check_catches_a_sea_route_drawn_over_other_land():
    settings = small_settings()
    settings["sea_routes"] = [["t01", "t04"]]
    with pytest.raises(mapfile.MapError, match="t01.*t04.*crosses t02"):
        mapfile.check(mapfile.build(settings, squares()))


def test_check_catches_a_sea_route_hidden_by_a_label():
    settings = small_settings()
    settings["sea_routes"] = [["t02", "t03"], ["t03", "t04"]]
    shapes = squares()
    shapes[2] = box(0.52, 0.2, 0.74, 0.5)
    shapes[3] = box(0.78, 0.2, 1, 0.5)
    world = mapfile.build(settings, shapes)
    assert mapfile.seen(world, "t02", "t03") == pytest.approx(0.02, abs=0.001)
    with pytest.raises(mapfile.MapError, match="t02.*t03.*hard to see"):
        mapfile.check(world)

    # A wider strait shows enough of the route, but not when a name lies over it.
    shapes[2] = box(0.54, 0.2, 0.74, 0.5)
    world = mapfile.build(settings, shapes)
    mapfile.check(world)
    middle = [(0.12, 0.35), (0.46, 0.31), (0.58, 0.31 + 2 * mapfile.NAME_DOWN), (0.89, 0.35)]
    world = mapfile.build(settings, shapes, middle)
    world["territories"][1]["name"] = "Wolverhampton"
    with pytest.raises(mapfile.MapError, match="t02.*t03.*hard to see"):
        mapfile.check(world)


def test_a_sea_route_can_hide_in_a_strait_that_hardly_shows():
    settings = small_settings()
    settings["sea_routes"] = [["t02", "t03"], ["t03", "t04"]]
    shapes = squares()
    shapes[3] = box(0.78, 0.2, 1, 0.5)
    for gap, problem in ((0.02, True), (mapfile.NARROW_STRAIT / 2, False)):
        shapes[2] = box(0.5 + gap, 0.2, 0.74, 0.5)
        world = mapfile.build(settings, shapes)
        assert mapfile.seen(world, "t02", "t03") < mapfile.SHORTEST_ROUTE
        if problem:
            with pytest.raises(mapfile.MapError, match="hard to see"):
                mapfile.check(world)
        else:
            mapfile.check(world)


def test_a_map_with_a_problem_still_gets_a_picture_but_not_into_the_game(tmp_path):
    (tmp_path / "docs/maps").mkdir(parents=True)
    (tmp_path / "src/maps").mkdir(parents=True)
    shapes = squares()
    shapes[3] = box(0.8, 0.2, 1, 0.5)  # An island that no sea route leads to.
    with pytest.raises(mapfile.MapError, match="t04"):
        mapfile.save(mapfile.build(small_settings(), shapes), tmp_path)
    assert (tmp_path / "docs/maps/small.svg").exists()
    assert not (tmp_path / "src/maps/small.json").exists()

    mapfile.save(mapfile.build(small_settings(), squares()), tmp_path)
    assert (tmp_path / "src/maps/small.json").exists()


# Drawing land ----------------------------------------------------------------


def draw(*continents):
    """Generates a map from (territory names, outline) pairs, or lists of such islands."""
    settings = small_settings()
    settings["seed"] = 1
    settings["continents"] = []
    for index, islands in enumerate(continents):
        pieces = [{"territories": names, "outline": outline} for names, outline in islands]
        land = pieces[0] if len(pieces) == 1 else {"islands": pieces}
        settings["continents"].append(
            {"id": f"c{index}", "name": f"C{index}", "bonus": 1, "label": [0.5, 0.99], **land}
        )
    return mapgen.generate(settings)


def rectangle(left, top, right, bottom):
    return [[left, top], [right, top], [right, bottom], [left, bottom]]


def test_a_continent_can_be_several_islands():
    world = draw(
        [(["P", "Q"], rectangle(0.05, 0.1, 0.45, 0.4)), (["R"], rectangle(0.6, 0.1, 0.9, 0.4))],
        [(["S", "T"], rectangle(0.1, 0.5, 0.6, 0.8))],
    )
    assert [(t["name"], t["continent"]) for t in world["territories"]] == [
        ("P", "c0"),
        ("Q", "c0"),
        ("R", "c0"),
        ("S", "c1"),
        ("T", "c1"),
    ]
    assert [t["neighbors"] for t in world["territories"]] == [["t02"], ["t01"], [], ["t05"], ["t04"]]


def test_an_island_with_one_territory_is_rounded_all_the_way_round():
    world = draw([(["P"], rectangle(0.2, 0.2, 0.8, 0.8))])
    island = mapfile.shapes_of(world)["t01"]
    corners = [Point(x, y) for x in (0.2, 0.8) for y in (0.2, 0.8)]
    assert min(island.distance(corner) for corner in corners) > 0.03


def test_an_inland_sea_stays_sea():
    # Four strips, each touching the next, around a hole in the middle.
    world = draw(
        [(["P"], rectangle(0.1, 0.1, 0.65, 0.35))],
        [(["Q"], rectangle(0.65, 0.1, 0.9, 0.65))],
        [(["R"], rectangle(0.35, 0.65, 0.9, 0.9))],
        [(["S"], rectangle(0.1, 0.35, 0.35, 0.9))],
    )
    shapes = mapfile.shapes_of(world).values()
    assert len(shapes) == 4
    assert not any(shape.contains(Point(0.5, 0.5)) for shape in shapes)


def test_a_continent_can_have_a_seed_of_its_own():
    settings = small_settings() | {"seed": 1}
    for index, continent in enumerate(settings["continents"]):
        continent["territories"] = [f"{continent['name']}{number}" for number in range(5)]
        continent["outline"] = rectangle(0.05 + index / 2, 0.1, 0.45 + index / 2, 0.7)
    before = mapgen.generate(settings)["territories"]
    settings["continents"][1]["seed"] = 3
    after = mapgen.generate(settings)["territories"]
    assert after[:5] == before[:5]
    assert after[5:] != before[5:]


def test_finds_seeds_that_make_a_clear_map(monkeypatch):
    # Few enough to be quick. The rectangles share a border, so the second has to fit.
    monkeypatch.setattr(find_seeds, "SEEDS", range(1, 6))
    settings = small_settings() | {"seed": 1}
    for index, continent in enumerate(settings["continents"]):
        continent["territories"] = [f"{continent['name']}{number}" for number in range(4)]
        continent["outline"] = rectangle(0.1 + index * 0.4, 0.1, 0.5 + index * 0.4, 0.8)
    with ThreadPoolExecutor() as pool:
        found = list(find_seeds.find(settings, pool))
    assert [continent for continent, _seed, _score in found] == ["a", "b"]
    for continent, (_id, seed, score) in zip(settings["continents"], found, strict=True):
        assert score >= 1
        continent["seed"] = seed
    mapfile.check(mapgen.generate(settings))


def test_realistic_maps_have_no_seeds():
    with pytest.raises(mapfile.MapError, match="no seeds"):
        list(find_seeds.find(small_settings() | {"kind": "realistic"}, None))


def test_the_preview_shows_every_continent_however_many_there_are():
    world = mapfile.build(small_settings(), squares())
    world["continents"] = [
        {**world["continents"][0], "id": f"c{number}"} for number in range(9)
    ]
    for territory in world["territories"]:
        territory["continent"] = "c8"
    assert mapfile.to_svg(world).count("<path") == 4


# Hand-drawn maps -------------------------------------------------------------


def drawing(tmp_path, body, view_box="0 0 400 400"):
    path = tmp_path / "drawing.svg"
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}">{body}</svg>')
    return path


def test_reads_shapes_from_a_drawing_program(tmp_path):
    """Curves, moved groups and small gaps are all normal in Figma and Inkscape."""
    body = """
      <path id="t01" d="M0 80 H100 V200 H0 Z"/>
      <g transform="translate(100 0)"><path id="t02" d="M1 80 h99 v120 h-99 z"/></g>
      <path id="t03" d="M200 80 L300 80 L300 200 L200 200 Z"/>
      <path id="t04" d="M300 80 H380 C400 80 400 200 380 200 H300 Z"/>
      <path id="decoration" d="M0 0 H10 V10 Z"/>
    """
    world = svg2map.convert(drawing(tmp_path, body), small_settings())
    assert [t["neighbors"] for t in world["territories"]] == [
        ["t02"],
        ["t01", "t03"],
        ["t02", "t04"],
        ["t03"],
    ]
    # The 1-unit gap between t01 and t02 is closed, so that they share an exact edge.
    first, second = (Polygon(t["polygon"]) for t in world["territories"][:2])
    assert first.boundary.intersection(second.boundary).length == pytest.approx(0.3, abs=0.01)


def test_reads_a_drawing_of_a_map_with_a_wider_grid(tmp_path):
    squares = "".join(f'<path id="t0{i + 1}" d="M{i * 100} 80 h100 v120 h-100 z"/>' for i in range(4))
    settings = small_settings() | {"grid_width": 600}
    shapes = svg2map.read_shapes(drawing(tmp_path, squares), settings)
    assert shapes[1].bounds == pytest.approx((0.5, 0.4, 1, 1))


def test_says_which_territories_are_missing_from_a_drawing(tmp_path):
    path = drawing(tmp_path, '<path id="t01" d="M0 80 H100 V200 H0 Z"/>')
    with pytest.raises(mapfile.MapError, match="t02, t03, t04"):
        svg2map.convert(path, small_settings())


def test_says_when_a_drawing_has_the_wrong_shape(tmp_path):
    path = drawing(tmp_path, "", view_box="0 0 400 100")
    with pytest.raises(mapfile.MapError, match="1.0"):
        svg2map.convert(path, small_settings())


def test_json_has_one_line_per_territory():
    text = mapfile.to_json(mapfile.build(small_settings(), squares()))
    assert json.loads(text)["territories"][0]["id"] == "t01"
    assert sum('"polygon"' in line for line in text.splitlines()) == 4
