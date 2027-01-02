"""Puts the puzzles into the page:  page.html + puzzles/data.json -> public/daily/index.html"""

from pathlib import Path

here = Path(__file__).parent
data = (here / "puzzles" / "data.json").read_text().replace("<", "\\u003c")
(here.parent / "public" / "daily" / "index.html").write_text((here / "page.html").read_text().replace("/*DATA*/", data))
