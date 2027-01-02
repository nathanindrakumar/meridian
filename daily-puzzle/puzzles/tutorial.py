"""The four lessons of the tutorial. Each uses a corner of the map whose borders teach one
thing, and the page (page.html) has the words that go with each."""

import json

from generate import MAPS, with_neighbors
from rules import Search

# What each territory takes, and where the armies start. The order of the armies sets
# their colours.
LESSONS = [
    # Dragging. The south coast is a single line, so there is nothing to get wrong.
    {"name": "The south coast", "armies": {"Cornwall": 6}, "takes": {"Devon": 2, "Wessex": 1, "Hampshire": 3}},
    # Order. Going to Powys first strands either Pembroke or Snowdonia.
    {"name": "Wales", "armies": {"Glamorgan": 9}, "takes": {"Pembroke": 4, "Powys": 3, "Snowdonia": 2}},
    # Sums. Blue can afford Yorkshire, but would have 1 left over.
    {"name": "The North", "armies": {"Northumbria": 5, "Lancashire": 4},
     "takes": {"Cumbria": 2, "Isle of Man": 3, "Yorkshire": 4}},
    # Certainty. Hebrides has only one way in, and that stretch takes exactly what Blue has.
    {"name": "Scotland", "armies": {"Argyll": 8, "Northern Isles": 9},
     "takes": {"Hebrides": 3, "Highlands": 5, "Grampian": 4, "Tayside": 3, "Lowlands": 2}},
]


def lessons():
    """Each lesson as (name, map, territories, neighbours, costs, heads)."""
    data = json.loads((MAPS / "british-isles.json").read_text())
    for lesson in LESSONS:
        armies, takes = lesson["armies"], lesson["takes"]
        chosen, near = with_neighbors([t for t in data["territories"] if t["name"] in armies or t["name"] in takes])
        names = [t["name"] for t in chosen]
        cost = [takes.get(name, 0) for name in names]
        heads = [(names.index(name), size) for name, size in armies.items()]
        assert len(Search(near, cost, heads).run()) == 1, f"{lesson['name']} needs exactly one solution"
        yield lesson["name"], data, chosen, near, cost, heads
