"""Is the study specification frozen?

Sales figures may be loaded only after the specification is fixed
(../SPECIFICATION.md). It is frozen once its table "Freeze and amendments"
names a commit. Until then every script that loads outcomes stops here.

Standard library only.
"""

from __future__ import annotations

import re
from pathlib import Path

SPECIFICATION = Path(__file__).resolve().parent.parent / "SPECIFICATION.md"
HEADING = "## Freeze and amendments"
COMMIT = re.compile(r"[0-9a-f]{7,64}")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}|\d{1,2} [A-Z][a-z]+ \d{4}")


class NotFrozen(RuntimeError):
    pass


def freeze_commit(text: str) -> str | None:
    """The commit of the table's first entry with a date and a hash, or None."""
    if HEADING not in text:
        return None
    section = text.split(HEADING, 1)[1].split("\n## ", 1)[0]
    for line in section.splitlines():
        if not line.lstrip().startswith("|"):
            continue
        cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
        if len(cells) >= 2 and DAY.fullmatch(cells[0]) and COMMIT.fullmatch(cells[1]):
            return cells[1]
    return None


def require_frozen(path: Path = SPECIFICATION) -> str:
    commit = freeze_commit(path.read_text(encoding="utf-8"))
    if commit is None:
        raise NotFrozen(
            f"{path.name} is not frozen: its table 'Freeze and amendments' names no "
            "commit. No sales figure is loaded before that."
        )
    return commit
