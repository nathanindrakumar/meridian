"""Tests for the map tools. Run with: python -m pytest tools/mapgen"""

import copy
import json
from pathlib import Path

import pytest
from shapely.geometry import Polygon, box

import mapfile
import mapgen
import svg2map

ROOT = Path(__file__).parents[2]
MAP_FILE = ROOT / "src/maps/meridian-world.json"
PREVIEW_FILE = ROOT / "docs/meridian-world.svg"


@pytest.fixture(scope="module")
def settings():
    return mapfile.load_settings()


@pytest.fixture(scope="module")
def world(settings):
    return mapgen.generate(settings)


def small_settings():
    """Two continents of two squares each, side by side: t01 t02 | t03 t04."""
    return {
        "id": "small",
        "name": "Small",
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


# The map in the game ---------------------------------------------------------


def test_the_game_uses_exactly_what_the_generator_draws(settings, world):
    """Fails if the settings were changed without running mapgen.py again."""
    assert MAP_FILE.read_text() == mapfile.to_json(world)
    assert PREVIEW_FILE.read_text() == mapfile.to_svg(world)


def test_meets_the_design_targets(world):
    mapfile.check(world)
    assert 36 <= len(world["territories"]) <= 42
    assert len(world["continents"]) == 6
    for continent in world["continents"]:
        members = [t for t in world["territories"] if t["continent"] == continent["id"]]
        assert 4 <= len(members) <= 12


def test_the_preview_converts_back_to_the_same_map(settings, world, tmp_path):
    """So the preview can be the starting point for a hand-drawn version."""
    copy_of_preview = tmp_path / "drawing.svg"
    copy_of_preview.write_text(mapfile.to_svg(world))
    again = svg2map.convert(copy_of_preview, settings)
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
