"""Checks every puzzle that the page has:  python -m pytest daily-puzzle"""

import json
from pathlib import Path

import pytest

from reason import Reasoner
from rules import Search
from tutorial import lessons

DATA = json.loads(Path(__file__).with_name("data.json").read_text())
PUZZLES = [(f"{kind} {i + 1}", p) for kind in ("daily", "practice") for i, p in enumerate(DATA[kind])]


def links(heads, steps):
    """The pairs of neighbours that a solution joins."""
    marches = [[start, *step] for (start, _), step in zip(heads, steps)]
    return {tuple(sorted(pair)) for march in marches for pair in zip(march, march[1:])}


@pytest.mark.parametrize("name, puzzle", PUZZLES, ids=[name for name, _ in PUZZLES])
def test_has_one_solution_that_can_be_reasoned_out(name, puzzle):
    board = DATA["boards"][puzzle["board"]]
    solutions = Search(board["near"], puzzle["cost"], puzzle["heads"], max_nodes=3_000_000).run()
    assert len(solutions) == 1
    answer = links(puzzle["heads"], solutions[0])
    # The steps in the file lead to it, and so does working it out again.
    assert {tuple(sorted(pair)) for step in puzzle["steps"] for pair in step["l"]} == answer
    steps = Reasoner(board["near"], puzzle["cost"], puzzle["heads"], board["names"]).solve()
    assert {pair for step in steps for pair in step["links"]} == answer
    assert not any(pair in answer for step in steps for pair in step.get("not", []))


def test_armies_have_none_to_spare():
    for name, puzzle in PUZZLES:
        assert sum(puzzle["cost"]) == sum(size for _, size in puzzle["heads"]), name


def test_lessons_match_the_page():
    made = list(lessons())  # This also checks that each one has exactly one solution.
    assert [[cost, [list(h) for h in heads]] for *_, cost, heads in made] == [[t["cost"], t["heads"]] for t in DATA["tutorial"]]


def test_scotland_has_exactly_one_dead_end():
    *_, near, _, _ = list(lessons())[3]
    assert sum(len(n) == 1 for n in near) == 1


def test_a_puzzle_with_two_solutions_is_found_out():
    square = [[1, 2], [0, 3], [0, 3], [1, 2]]  # The army can go round either way.
    assert len(Search(square, [0, 1, 1, 1], [(0, 3)]).run()) == 2
