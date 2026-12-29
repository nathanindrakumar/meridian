"""Tests for realistic maps. Run with: python -m pytest tools/mapgen"""

import numpy as np
import pytest
from shapely import coverage_is_valid, union_all
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box

import land
import mapfile
import realmap
from mapfile import MapError


SIZE = mapfile.size_of(0.75)  # Of an ordinary map.


def lands(*shapes):
    return [MultiPolygon([shape]) for shape in shapes]


# Real land -------------------------------------------------------------------


def place(code, region="", country="IND", unit=None):
    return {
        "iso_3166_2": code,
        "region": region,
        "adm0_a3": country,
        "gu_a3": unit or country,
    }


def chosen(places, *territories, **options):
    listed = [{"name": name, "land": codes} for name, codes in territories]
    found = land.choose(places, listed, **options)
    return {each["iso_3166_2"]: name for each, name in found}


def test_the_most_precise_code_decides():
    places = [
        place("IN-RJ", "West"),
        place("IN-GJ", "West"),
        place("IN-KL", "South"),
        place("FR-GF", country="FRA", unit="GUF"),
        place("FR-75", country="FRA"),
        place("ES-M", country="ESP"),
    ]
    assert chosen(
        places,
        ("Rest", ["IND", "FRA"]),
        ("West", ["IND:West", "GUF"]),
        ("Rajasthan", ["IN-RJ"]),
    ) == {
        "IN-RJ": "Rajasthan",
        "IN-GJ": "West",
        "IN-KL": "Rest",
        "FR-GF": "West",
        "FR-75": "Rest",
    }


def test_places_can_be_left_out():
    places = [place("ES-M", country="ESP"), place("ES-GC", country="ESP")]
    assert chosen(places, ("Iberia", ["ESP"]), leave_out=["ES-GC"]) == {"ES-M": "Iberia"}


def test_says_which_codes_are_wrong():
    with pytest.raises(MapError, match="IN-XX"):
        chosen([place("IN-RJ")], ("Rajasthan", ["IN-RJ", "IN-XX"]))
    with pytest.raises(MapError, match="same land"):
        chosen([place("IN-RJ")], ("A", ["IN-RJ"]), ("B", ["IN-RJ"]))


def test_joins_places_and_fills_lakes():
    lake = Polygon(box(0, 0, 4, 4).exterior, [box(1, 1, 2, 2).exterior])
    merged = land.merge({"A": [lake, box(4.005, 0, 8, 4)], "B": [box(8, 0, 12, 4)]}, -180, 0.1)
    assert len(merged["A"].geoms) == 1
    assert merged["A"].area == pytest.approx(32, rel=0.01)
    assert merged["A"].touches(merged["B"])


def test_drops_specks_unless_there_is_nothing_else():
    speck = box(5, 5, 5.1, 5.1)
    merged = land.merge({"Mainland": [box(0, 0, 4, 4), speck]}, -180, 0.1)
    assert len(merged["Mainland"].geoms) == 1
    atolls = land.merge({"Atolls": [speck, box(6, 6, 6.1, 6.1)]}, -180, 0.1)
    assert len(atolls["Atolls"].geoms) == 2


def test_land_past_the_seam_joins_the_far_east():
    merged = land.merge({"Chukotka": [box(170, 60, 180, 70), box(-180, 60, -170, 70)]}, -169, 0.1)
    assert merged["Chukotka"].bounds == pytest.approx((170, 60, 190, 70), abs=0.01)


def test_an_island_on_the_seam_stays_in_one_piece():
    # St Lawrence Island, for example. It mustn't be stretched all the way round the world.
    island = box(-171.5, 63, -168.5, 64)
    merged = land.merge({"Alaska": [box(-168, 60, -141, 70), island]}, -169, 0.1)
    assert [part.bounds for part in merged["Alaska"].geoms] == [
        pytest.approx((-168, 60, -141, 70), abs=0.01),
        pytest.approx((188.5, 63, 191.5, 64), abs=0.01),
    ]


def test_asks_for_new_land_when_the_settings_changed(tmp_path):
    settings = {
        "id": "test",
        "continents": [{"territories": [{"name": "A", "land": ["AA"]}, {"name": "B", "land": ["BB"]}]}],
    }
    with pytest.raises(MapError, match="land.py test"):
        land.load(settings, tmp_path)

    merged = {"B": lands(box(1, 0, 2, 1))[0], "A": lands(box(0, 0, 1, 1))[0]}
    (tmp_path / "test.json").write_text(land.to_json(settings, merged))
    assert [each.bounds[0] for each in land.load(settings, tmp_path)] == [0, 1]

    settings["continents"][0]["territories"][0]["land"].append("CC")
    with pytest.raises(MapError, match="land.py test"):
        land.load(settings, tmp_path)


# Fitting it to a phone -------------------------------------------------------


def test_mercator_keeps_shapes_right_except_in_the_far_north():
    def shape(lon, lat):
        """How much taller than wide a small square looks."""
        half = 0.05 / np.cos(np.radians(lat))
        square = np.array([[lon - half, lat], [lon + half, lat], [lon, lat - 0.05], [lon, lat + 0.05]])
        west, east, south, north = realmap.mercator(square)
        assert north[1] < south[1]  # South is down.
        assert west[1] == east[1]  # Lines of latitude are straight.
        return (south[1] - north[1]) / (east[0] - west[0])

    assert [shape(0, 0), shape(100, -40), shape(-100, 60)] == pytest.approx([1, 1, 1], rel=0.001)
    assert shape(-40, 80) < 0.5


def test_the_projection_keeps_sizes_right():
    project = realmap.flatten([80, 20])
    corners = np.array([[80, 0], [81, 0], [81, 1], [80, 1]], dtype=float)
    equator = Polygon(project(corners)).area
    north = Polygon(project(corners + [0, 60])).area
    # A degree of longitude at 60 degrees north is half as wide as at the equator.
    assert north / equator == pytest.approx(np.cos(np.radians(60.5)), rel=0.001)
    # South is down.
    (_, high), (_, low) = project(np.array([[80.0, 30], [80, 10]]))
    assert high < low


def test_pinned_places_end_up_where_the_pins_are():
    places = [[0, 0, 0.1, 0.9], [10, 0, 0.8, 0.8], [0, 10, 0.2, 0.1], [10, 10, 0.9, 0.3], [5, 5, 0.6, 0.6]]
    project = realmap.pin(places)
    points = np.array(places, dtype=float)
    assert project(points[:, :2]) == pytest.approx(points[:, 2:])
    # One at a time or together, every point ends up in exactly the same place.
    some = np.random.default_rng(1).uniform(0, 10, (500, 2))
    assert (np.vstack([project(point[None]) for point in some]) == project(some)).all()


def test_fits_the_box():
    fitted = realmap.fit(lands(box(5, 5, 6, 6), box(8, 5, 9, 7)), [0.1, 0.2, 0.9, 1.2])
    assert fitted[0].bounds == pytest.approx((0.1, 0.2, 0.3, 0.7))
    assert fitted[1].bounds == pytest.approx((0.7, 0.2, 0.9, 1.2))


def test_evens_out_sizes_without_opening_gaps():
    before = lands(box(0, 0, 0.1, 0.5).segmentize(0.02), box(0.1, 0, 0.9, 0.5).segmentize(0.02))
    after = realmap.even_out(before, 0.5, np.array([1, 1]))
    ratio = after[1].area / after[0].area
    # 8 times as large before, so the square root of that with an evenness of a half.
    assert ratio == pytest.approx(8**0.5, rel=0.15)
    assert sum(each.area for each in after) == pytest.approx(0.45, rel=0.05)
    assert coverage_is_valid(after)
    assert after[0].touches(after[1])

    bigger = realmap.even_out(before, 0.5, np.array([2, 1]))
    assert bigger[0].area > 1.5 * after[0].area


def test_islands_can_move_and_grow_but_not_onto_the_mainland():
    mainland, islet = lands(box(0, 0, 0.5, 0.5), box(0.6, 0.2, 0.61, 0.21))
    moved = realmap.adjust([mainland, islet], [{}, {"move": [-0.05, 0.1]}])
    assert moved[0].equals(mainland)
    assert moved[1].bounds == pytest.approx((0.55, 0.3, 0.56, 0.31))

    grown = realmap.adjust([mainland, islet], [{}, {"grow": 0.2}])
    assert grown[1].area > 100 * islet.area
    assert grown[1].distance(mainland) == pytest.approx(realmap.STRAIT, rel=0.01)


def test_an_island_can_keep_its_shape():
    mainland, island = lands(box(0, 0, 0.5, 0.9), box(0.6, 0.2, 0.7, 0.4))
    # As if evening out the sizes had bent the island and moved it.
    bent = lands(Polygon([(0.7, 0.3), (0.9, 0.3), (0.9, 0.5), (0.8, 0.45), (0.7, 0.5)]))[0]
    after = realmap.keep_shapes([mainland, island], [mainland, bent], [{}, {"scale": 1.5}])
    assert after[0].equals(mainland)
    left, top, right, bottom = after[1].bounds
    assert (right - left, bottom - top) == pytest.approx((0.15, 0.3))
    assert after[1].centroid.distance(bent.centroid) < 1e-9
    # Only for the ones that ask for it.
    assert realmap.keep_shapes([mainland, island], [mainland, bent], [{}, {}])[1].equals(bent)


def test_two_islands_that_grow_stay_apart():
    grown = realmap.adjust(
        lands(box(0.4, 0.4, 0.41, 0.41), box(0.45, 0.4, 0.46, 0.41)), [{"grow": 0.1}, {"grow": 0.1}]
    )
    assert not grown[0].intersects(grown[1])


def quarters():
    """Four squares that all meet in one point."""
    return lands(
        box(0.1, 0.1, 0.5, 0.5), box(0.5, 0.1, 0.9, 0.5), box(0.1, 0.5, 0.5, 0.9), box(0.5, 0.5, 0.9, 0.9)
    )


def test_neighbours_that_only_meet_in_a_point_get_a_real_border():
    top_left, top_right, bottom_left, bottom_right = realmap.join_up(quarters(), [(0, 3)])
    border = top_left.intersection(bottom_right).length
    assert border >= mapfile.SHORTEST_BORDER
    assert top_right.distance(bottom_left) >= mapfile.SMALLEST_GAP
    assert coverage_is_valid([top_left, top_right, bottom_left, bottom_right])


def test_a_border_in_two_pieces_gets_wider_at_one_of_them():
    # The middle of these two borders is out at sea, as with Denmark and Lithuania.
    bay = box(0.2, 0.3, 0.8, 0.5)
    before = lands(box(0.1, 0.1, 0.9, 0.5).difference(bay), box(0.1, 0.5, 0.9, 0.9))
    after = realmap.join_up(before, [(0, 1)])
    assert union_all(after).area == pytest.approx(union_all(before).area)


def test_a_thin_territory_can_be_widened_at_the_expense_of_its_neighbours():
    thin = lands(box(0, 0, 0.4, 0.5), box(0.4, 0, 0.41, 0.5), box(0.41, 0, 0.8, 0.5))
    after = realmap.widen(thin, [{}, {"widen": 0.02}, {}])
    assert after[1].bounds == pytest.approx((0.38, 0, 0.43, 0.5))
    assert sum(each.area for each in after) == pytest.approx(0.4)


def test_opens_a_strait_that_would_be_too_narrow_to_see():
    before = lands(box(0, 0, 0.4, 0.5), box(0.405, 0, 0.8, 0.5))
    after = realmap.move_apart(before, [(1, 0)])
    assert after[0].equals(before[0])
    assert after[1].distance(after[0]) == pytest.approx(realmap.STRAIT)

    # The settings can ask for a wider one.
    pairs = realmap.pairs_in({"apart": [["B", "A", 0.06]]}, "apart", ["A", "B"])
    after = realmap.move_apart(before, pairs)
    assert after[1].distance(after[0]) == pytest.approx(0.06)


def test_smoothing_keeps_shared_borders_shared_and_drops_specks():
    left = MultiPolygon([box(0.1, 0.1, 0.5, 0.9), box(0.02, 0.02, 0.03, 0.03), box(0.6, 0.02, 0.7, 0.08)])
    islands = realmap.smooth([left, box(0.5, 0.1, 0.9, 0.9)])
    assert [len(parts) for parts in islands] == [2, 1]
    assert islands[0][0].area > islands[0][1].area
    assert islands[0][0].intersection(islands[1][0]).length > 0.6


# Labels ----------------------------------------------------------------------


def test_a_map_can_have_a_finer_coast():
    bumps = [(x / 100, 0.1 + 0.004 * (x % 2)) for x in range(10, 91)]
    islet = box(0.95, 0.1, 0.96, 0.11)
    mainland = MultiPolygon([Polygon([*bumps, (0.9, 0.9), (0.1, 0.9)]), islet])
    [usual], [fine] = (realmap.smooth([mainland], d) for d in (realmap.DETAIL, realmap.DETAIL / 10))
    assert len(usual) == 1 and len(fine) == 2
    assert len(fine[0].exterior.coords) > 2 * len(usual[0].exterior.coords)


def test_labels_keep_clear_of_each_other():
    # Both would prefer the middle, where their badges and names would overlap.
    strips = [[box(0.3, 0.3, 0.7, 0.36)], [box(0.3, 0.36, 0.7, 0.42)]]
    labels = realmap.place_labels(strips, ["Northern Isles", "Southern Isles"], [], SIZE)
    for parts, label in zip(strips, labels, strict=True):
        assert parts[0].contains(Point(label))
    apart = np.hypot(*(labels[0] - labels[1]))
    assert apart > 2 * mapfile.BADGE
    width = mapfile.name_width("Northern Isles")
    assert abs(labels[0][0] - labels[1][0]) > width / 2 + mapfile.BADGE


def test_labels_leave_sea_routes_in_view():
    # In the middle, the name of the first would cover most of the strait below it.
    islands = [[box(0.3, 0.3, 0.7, 0.39)], [box(0.3, 0.415, 0.7, 0.53)]]
    names = ["Palembang", "Jakarta"]

    def hidden(labels):
        owners = realmap.owners_of(islands, SIZE)
        first, second = (mapfile.name_width(name) for name in names)
        return realmap.hidden(labels[:1], first, labels[1], second, owners, (0, 1))[0]

    assert hidden(realmap.place_labels(islands, names, [], SIZE)) > 0.01
    assert hidden(realmap.place_labels(islands, names, [], SIZE, [(0, 1)])) == 0


def test_labels_ignore_a_strait_that_is_too_narrow_for_a_route():
    # These all but touch, so there is no need to show that you can cross.
    islands = [[box(0.3, 0.3, 0.7, 0.39)], [box(0.3, 0.395, 0.7, 0.53)]]
    names = ["Palembang", "Jakarta"]
    without = realmap.place_labels(islands, names, [], SIZE)
    assert np.array_equal(realmap.place_labels(islands, names, [], SIZE, [(0, 1)]), without)


def test_labels_keep_sea_routes_off_other_land():
    # From the middle of the first to the last, the route would cross the island between.
    islands = [
        [box(0.2, 0.3, 0.34, 0.7)],
        [box(0.38, 0.3, 0.45, 0.5)],
        [box(0.49, 0.3, 0.63, 0.7)],
    ]
    names = ["A", "B", "C"]

    def crosses(labels):
        return LineString([labels[0], labels[2]]).intersects(islands[1][0])

    assert crosses(realmap.place_labels(islands, names, [], SIZE))
    assert not crosses(realmap.place_labels(islands, names, [], SIZE, [(0, 2)]))


def test_labels_keep_clear_of_a_row_where_names_slide():
    land = [[box(0.1, 0.2, 0.5, 0.6)], [box(0.5, 0.2, 0.9, 0.6)]]
    # A badge reaches from 13 above its label to 10 below the middle, and a name to 16 below.
    for row in (0.3, 0.4, 0.5):
        for _, y in realmap.place_labels(land, ["Sahara", "Nile"], [], SIZE, rows=[row]):
            assert y + 16 / 300 < row - 4 / 300 or y - 13 / 300 > row + 4 / 300


def test_names_stay_on_the_map():
    coast, inland = [box(0, 0.3, 0.12, 0.5)], [box(0.12, 0.3, 0.4, 0.5)]
    labels = realmap.place_labels([coast, inland], ["Balochistan", "Sindh"], [], SIZE)
    # The middle of the land would be at 0.06, where the name runs off the left.
    assert labels[0][0] >= mapfile.name_width("Balochistan") / 2 > 0.06


def test_wide_letters_make_wide_names():
    assert mapfile.name_width("Mmmm") > mapfile.name_width("Ooooo") > mapfile.name_width("Iiiii")
