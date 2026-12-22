"""The closing-day check on Sentinel-1 backscatter (PROTOCOL.md, "Test").

    python3 analyze.py     # reads data/events.csv and data/backscatter.csv

Prints the tables and writes data/results.json.
"""

from __future__ import annotations

import csv
import json
import math
import statistics
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
MIN_VALID = 0.9
MIN_REFERENCES = 2


# ------------------------------------------------------------------ statistics


def _betacf(a: float, b: float, x: float) -> float:
    """Continued fraction of the incomplete beta function (Lentz)."""
    tiny = 1e-300
    c, d = 1.0, 1.0 - (a + b) * x / (a + 1)
    d = 1 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 400):
        for num in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                    -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 + num * d
            d = 1 / (d if abs(d) > tiny else tiny)
            c = 1 + num / c
            c = c if abs(c) > tiny else tiny
            h *= d * c
        if abs(d * c - 1) < 1e-14:
            break
    return h


def t_cdf(t: float, df: float) -> float:
    x = df / (df + t * t)
    a, b = df / 2, 0.5
    ln = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x) \
        if 0 < x < 1 else float("-inf")
    if x < (a + 1) / (a + b + 2):
        tail = math.exp(ln) * _betacf(a, b, x) / a
    else:
        tail = 1 - math.exp(ln) * _betacf(b, a, 1 - x) / b
    return 1 - tail / 2 if t >= 0 else tail / 2


def t_quantile(p: float, df: float) -> float:
    lo, hi = 0.0, 1000.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if t_cdf(mid, df) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def cluster_variance(residuals: list[float], groups: list) -> tuple[float, int]:
    """Variance of the mean with clustered residuals, and the number of clusters."""
    sums: dict = defaultdict(float)
    for e, g in zip(residuals, groups):
        sums[g] += e
    n, g = len(residuals), len(sums)
    if g < 2:
        return float("nan"), g
    return g / (g - 1) * sum(s * s for s in sums.values()) / n**2, g


def estimate(rows: list[tuple[float, str, str]]) -> dict | None:
    """Mean of d with a standard error clustered by store and by date (two-way).

    rows: (d, store, date). The interval uses the t-distribution with
    (smaller number of clusters − 1) degrees of freedom.
    """
    if len(rows) < 3:
        return None
    ds = [r[0] for r in rows]
    mean = statistics.fmean(ds)
    res = [d - mean for d in ds]
    v_store, g_store = cluster_variance(res, [r[1] for r in rows])
    v_date, g_date = cluster_variance(res, [r[2] for r in rows])
    v_both, _ = cluster_variance(res, [(r[1], r[2]) for r in rows])
    if min(g_store, g_date) < 2:
        return None
    v = v_store + v_date - v_both
    if not v > 0:  # the two-way formula can turn negative in small samples
        v = max(v_store, v_date)
    se = math.sqrt(v)
    df = min(g_store, g_date) - 1
    half = t_quantile(0.975, df) * se
    return {"n": len(ds), "stores": g_store, "dates": g_date, "mean_db": mean, "se_db": se,
            "df": df, "low_db": mean - half, "high_db": mean + half,
            "sd_db": statistics.stdev(ds)}


# ------------------------------------------------------------------------ data


def level(row: dict, area: str, pol: str) -> float | None:
    """Mean backscatter of an area in dB, if enough of its pixels are valid."""
    try:
        value, valid = float(row[f"{area}_{pol}"]), float(row[f"{area}_valid_{pol}"])
    except (KeyError, ValueError):
        return None
    if valid < MIN_VALID or not value > 0:
        return None
    return 10 * math.log10(value)


def load() -> tuple[list[dict], dict[tuple[str, str, str], dict]]:
    with (DATA / "events.csv").open(newline="") as f:
        events = list(csv.DictReader(f))
    with (DATA / "backscatter.csv").open(newline="") as f:
        passes = {(r["store"], r["day"], r["orbit"]): r for r in csv.DictReader(f)}
    return events, passes


def difference(event: dict, passes: dict, area: str, pol: str) -> float | None:
    """d: the event's level less the mean level of its valid references, in dB."""
    own = passes.get((event["store"], event["day"], event["orbit"]))
    if own is None or (here := level(own, area, pol)) is None:
        return None
    refs = []
    for day in event["references"].split(";"):
        row = passes.get((event["store"], day, event["orbit"]))
        if row is not None and (lv := level(row, area, pol)) is not None:
            refs.append(lv)
    if len(refs) < MIN_REFERENCES:
        return None
    return here - statistics.fmean(refs)


def differences(events: list[dict], passes: dict, kind: str, area: str, pol: str,
                holiday: str | None = None) -> list[tuple[float, str, str]]:
    out = []
    for e in events:
        if e["kind"] != kind or (holiday and e["holiday"] != holiday):
            continue
        if area == "lot_minus_roof":
            a, b = difference(e, passes, "lot", pol), difference(e, passes, "roof", pol)
            d = None if a is None or b is None else a - b
        else:
            d = difference(e, passes, area, pol)
        if d is not None:
            out.append((d, e["store"], e["day"]))
    return out


def verdict(event: dict | None, placebos: dict[str, dict | None]) -> dict:
    """The draft bars of PROTOCOL.md."""
    if event is None:
        return {"passed": False, "reason": "no estimate"}
    checks = {"event interval below zero": event["high_db"] < 0}
    for name, p in placebos.items():
        ok = p is not None and (p["low_db"] <= 0 <= p["high_db"]
                                or abs(p["mean_db"]) < abs(event["mean_db"]) / 2)
        checks[f"placebo {name}: interval includes zero or under half the event"] = ok
    return {"passed": all(checks.values()), "checks": checks}


def show(label: str, est: dict | None) -> None:
    if est is None:
        print(f"  {label:<34} too few")
        return
    print(f"  {label:<34} {est['mean_db']:+.2f} dB  [{est['low_db']:+.2f}, {est['high_db']:+.2f}]"
          f"  se {est['se_db']:.2f}  n {est['n']}  stores {est['stores']}  dates {est['dates']}")


def main() -> None:
    events, passes = load()
    out: dict = {"passes": len(passes), "events_in_plan": {}}
    for e in events:
        out["events_in_plan"][e["kind"]] = out["events_in_plan"].get(e["kind"], 0) + 1

    table: dict = {}
    for pol in ("vv", "vh"):
        print(f"{pol.upper()}: closing day less its references")
        table[pol] = {}
        for kind, area, label in (
            ("event", "lot", "lot, weekday closing days"),
            ("event", "roof", "placebo: roof, same passes"),
            ("pseudo", "lot", "placebo: lot, pseudo-events"),
            ("morning", "lot", "placebo: lot, morning passes"),
            ("event", "lot_minus_roof", "lot minus roof"),
            ("weekend", "lot", "lot, weekend closing days"),
            ("pseudo", "roof", "roof, pseudo-events"),
            ("morning", "roof", "roof, morning passes"),
        ):
            est = estimate(differences(events, passes, kind, area, pol))
            table[pol][f"{kind}:{area}"] = est
            show(label, est)
    out["estimates"] = table

    print("VV, lot, by holiday")
    out["by_holiday"] = {}
    for kind in ("event", "weekend", "morning"):
        for holiday in sorted({e["holiday"] for e in events if e["kind"] == kind}):
            est = estimate(differences(events, passes, kind, "lot", "vv", holiday))
            out["by_holiday"][f"{kind}:{holiday}"] = est
            show(f"{kind}, {holiday}", est)

    for pol in ("vv", "vh"):
        t = table[pol]
        v = verdict(t["event:lot"], {"roof": t["event:roof"], "pseudo-event": t["pseudo:lot"],
                                     "morning": t["morning:lot"]})
        out[f"verdict_{pol}"] = v
        noise = t["pseudo:lot"]["sd_db"] if t["pseudo:lot"] else None
        ratio = abs(t["event:lot"]["mean_db"]) / noise if noise and t["event:lot"] else None
        out[f"noise_{pol}"] = {"sd_of_one_pass_against_its_references_db": noise,
                               "event_estimate_over_noise": ratio}
        print(f"{pol.upper()}: draft bars {'passed' if v['passed'] else 'not passed'}; "
              f"noise of one pass {noise:.2f} dB, event estimate is {ratio:.2f} times that"
              if noise and ratio is not None else f"{pol.upper()}: no estimate")
        for name, ok in v.get("checks", {}).items():
            print(f"    {'yes' if ok else 'no ':<3} {name}")
    (DATA / "results.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
