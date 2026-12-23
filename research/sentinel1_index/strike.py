"""Validation against the King Soopers strike of February 2025 (PROTOCOL.md).

    python3 strike.py          # reads data/strike_backscatter.csv

If data/strike_stores.csv exists (column `store`, for example
way/123), only those King Soopers stores count as on strike and the rest are
left out. Writes data/strike_result.json.
"""

from __future__ import annotations

import csv
import statistics
from collections import defaultdict
from datetime import date, timedelta

import panel
from index import Pass, admitted, read_passes

LENGTH = 12
AROUND = 36
YEAR = 364
MIN_SURROUNDING = 2
BARS = {"strike": 30, "control": 30, "windows": 40}


def legs(start: date) -> list[tuple[date, date]]:
    """The whole span the statistic reads, this year and a year earlier."""
    return [(s - timedelta(AROUND), s + timedelta(LENGTH - 1 + AROUND))
            for s in (start, start - timedelta(YEAR))]


def touches_strike(start: date) -> bool:
    return any(a <= panel.STRIKE[1] and b >= panel.STRIKE[0] for a, b in legs(start))


def contrast(series: dict[date, float], start: date) -> float | None:
    """Window less surroundings, less the same a year earlier; one orbit."""
    out = []
    for s in (start, start - timedelta(YEAR)):
        inside, around = [], []
        for k in range(-AROUND, LENGTH + AROUND):
            v = series.get(s + timedelta(k))
            if v is not None:
                (inside if 0 <= k < LENGTH else around).append(v)
        if not inside or len(around) < MIN_SURROUNDING:
            return None
        out.append(statistics.fmean(inside) - statistics.fmean(around))
    return out[0] - out[1]


def statistic(passes: list[Pass], start: date, signal: str) -> dict:
    """Mean contrast of the strike stores less that of the controls."""
    series: dict[tuple, dict[date, float]] = defaultdict(dict)
    for p in passes:
        series[(p.group, p.store, p.orbit)][p.day] = p.value(signal)
    return _statistic(series, start)


def _statistic(series: dict, start: date) -> dict:
    per_store: dict[tuple[str, str], list[float]] = defaultdict(list)
    for (group, store, _), values in series.items():
        c = contrast(values, start)
        if c is not None:
            per_store[(group, store)].append(c)
    means: dict[str, list[float]] = {"strike": [], "control": []}
    for (group, _), cs in per_store.items():
        means[group].append(statistics.fmean(cs))
    n = {g: len(v) for g, v in means.items()}
    value = (statistics.fmean(means["strike"]) - statistics.fmean(means["control"])
             if min(n.values()) else None)
    return {"value_db": value, "strike_stores": n["strike"], "control_stores": n["control"]}


def other_windows() -> list[date]:
    first, last = panel.STRIKE_YEARS
    out = []
    for k in range(-60, 61):
        start = panel.STRIKE[0] + timedelta(LENGTH * k)
        span = legs(start)
        if span[1][0] >= first and span[0][1] <= last and not touches_strike(start):
            out.append(start)
    return out


def test(passes: list[Pass], signal: str) -> dict:
    series: dict[tuple, dict[date, float]] = defaultdict(dict)
    for p in passes:
        series[(p.group, p.store, p.orbit)][p.day] = p.value(signal)
    own = _statistic(series, panel.STRIKE[0])
    others = []
    for start in other_windows():
        s = _statistic(series, start)
        if s["strike_stores"] >= BARS["strike"] and s["control_stores"] >= BARS["control"]:
            others.append(s["value_db"])
    rank = (None if own["value_db"] is None or not others else
            (1 + sum(o <= own["value_db"] for o in others)) / (1 + len(others)))
    return {**own, "other_windows": len(others), "share_as_low": rank,
            "sd_of_other_windows_db": statistics.stdev(others) if len(others) > 1 else None}


def verdict(main: dict, roof: dict) -> dict:
    value, roof_value = main["value_db"], roof["value_db"]
    checks = {
        "enough stores and windows": (main["strike_stores"] >= BARS["strike"]
                                      and main["control_stores"] >= BARS["control"]
                                      and main["other_windows"] >= BARS["windows"]),
        "negative and in the lowest 5 %": (value is not None and value < 0
                                           and main["share_as_low"] is not None
                                           and main["share_as_low"] <= 0.05),
        "roof under half its size": (value is not None and roof_value is not None
                                     and abs(roof_value) < abs(value) / 2),
    }
    return {"passed": all(checks.values()), "bars": "draft", "checks": checks}


def main() -> None:
    path = panel.DATA / "strike_backscatter.csv"
    if not path.exists():
        raise SystemExit("run plan.py strike, then read_passes.py strike --start")
    passes = admitted(read_passes(path))
    listed = panel.DATA / "strike_stores.csv"
    if listed.exists():
        with listed.open(encoding="utf-8", newline="") as f:
            on_strike = {r["store"] for r in csv.DictReader(f)}
        passes = [p for p in passes if p.group == "control" or p.store in on_strike]
    out = {"store_list": "strike_stores.csv" if listed.exists()
           else "all King Soopers stores, not verified",
           **{s: test(passes, s) for s in ("lot_minus_roof", "lot", "roof")}}
    out["verdict"] = verdict(out["lot_minus_roof"], out["roof"])
    morning = panel.DATA / "strike_morning_backscatter.csv"
    if morning.exists():
        out["morning"] = test(admitted(read_passes(morning)), "lot_minus_roof")
    panel.write_json(panel.DATA / "strike_result.json", out)
    for k, v in out.items():
        print(k, v)


if __name__ == "__main__":
    main()
