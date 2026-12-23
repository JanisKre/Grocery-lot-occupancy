"""One regressor with absorbed effects, clustered errors, wild bootstrap.

    y = beta * x + cell effect [+ firm effect] + error

`cell` is the segment x calendar-quarter effect. Both effects are projected
out exactly (cell means first, then the firms' normal equations), so an
unbalanced panel needs no iteration.

Standard errors: clustered by firm and by calendar quarter (Cameron, Gelbach
and Miller 2011: V_firm + V_quarter - V_firm x quarter). The decision rests on
the wild cluster bootstrap by firm with the null imposed (WCR; Cameron,
Gelbach and Miller 2008): Rademacher weights, Webb's six-point weights below
12 firms. Its interval collects the values of beta it does not reject.

Standard library only.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from operator import mul

from stats import t_quantile, t_two_sided_p

DRAWS = 9_999
SEED = 20261221
WEBB_BELOW = 12
_TINY = 1e-10


def dot(a, b) -> float:
    return sum(map(mul, a, b))


@dataclass(frozen=True)
class Row:
    firm: str
    quarter: str  # calendar quarter, "2019Q3"
    cell: str  # segment x calendar quarter, or the quarter alone
    x: float
    y: float


def without_singletons(rows: list[Row], firm_effect: bool) -> list[Row]:
    """Drops rows an effect fits perfectly: alone in their cell or firm."""
    while True:
        cells: dict[str, int] = {}
        firms: dict[str, int] = {}
        for r in rows:
            cells[r.cell] = cells.get(r.cell, 0) + 1
            firms[r.firm] = firms.get(r.firm, 0) + 1
        kept = [
            r for r in rows
            if cells[r.cell] > 1 and (not firm_effect or firms[r.firm] > 1)
        ]
        if len(kept) == len(rows):
            return kept
        rows = kept


def _index(keys: list[str]) -> tuple[list[int], int]:
    ids: dict[str, int] = {}
    return [ids.setdefault(k, len(ids)) for k in keys], len(ids)


def _generalised_inverse(s: list[list[float]]) -> tuple[list[list[float]], int]:
    """Symmetric g-inverse by sweeping the non-zero pivots; and the rank."""
    n = len(s)
    a = [row[:] for row in s]
    scale = max((abs(s[i][i]) for i in range(n)), default=1.0) or 1.0
    swept: list[int] = []
    left = set(range(n))
    while left:
        k = max(left, key=lambda i: a[i][i])
        if a[k][k] <= 1e-9 * scale:
            break
        left.remove(k)
        swept.append(k)
        d = a[k][k]
        a[k] = [v / d for v in a[k]]
        for i in range(n):
            if i == k:
                continue
            b = a[i][k]
            if b:
                a[i] = [v - b * w for v, w in zip(a[i], a[k])]
            a[i][k] = -b / d
        a[k][k] = 1 / d
    keep = set(swept)
    inverse = [
        [a[i][j] if i in keep and j in keep else 0.0 for j in range(n)] for i in range(n)
    ]
    return inverse, len(swept)


class Absorber:
    """Residuals on cell effects and, if asked for, firm effects."""

    def __init__(self, cells: list[str], firms: list[str] | None):
        self.cell, self.n_cells = _index(cells)
        self.size = [0] * self.n_cells
        for c in self.cell:
            self.size[c] += 1
        self.firm: list[int] | None = None
        self.firm_rank = 0
        if firms is not None:
            self.firm, self.n_firms = _index(firms)
            members: list[dict[int, int]] = [{} for _ in range(self.n_cells)]
            for c, f in zip(self.cell, self.firm):
                members[c][f] = members[c].get(f, 0) + 1
            s = [[0.0] * self.n_firms for _ in range(self.n_firms)]
            for c, counts in enumerate(members):
                for f, k in counts.items():
                    s[f][f] += k
                    for g, m in counts.items():
                        s[f][g] -= k * m / self.size[c]
            self.inverse, self.firm_rank = _generalised_inverse(s)

    @property
    def rank(self) -> int:
        return self.n_cells + self.firm_rank

    def _demean(self, z: list[float]) -> list[float]:
        total = [0.0] * self.n_cells
        for c, v in zip(self.cell, z):
            total[c] += v
        means = [t / k for t, k in zip(total, self.size)]
        return [v - means[c] for c, v in zip(self.cell, z)]

    def _firm_sums(self, z: list[float]) -> list[float]:
        out = [0.0] * self.n_firms
        for f, v in zip(self.firm, z):
            out[f] += v
        return out

    def residual(self, z: list[float]) -> list[float]:
        z = self._demean(z)
        if self.firm is None:
            return z
        sums = self._firm_sums(z)
        effect = [dot(row, sums) for row in self.inverse]
        return [v - e for v, e in zip(z, self._demean([effect[f] for f in self.firm]))]

    def firm_part(self, demeaned: list[float]) -> float:
        """What the firm effects explain of a cell-demeaned variable (SS)."""
        if self.firm is None:
            return 0.0
        sums = self._firm_sums(demeaned)
        return dot(sums, [dot(row, sums) for row in self.inverse])


@dataclass(frozen=True)
class Fit:
    beta: float
    se_firm: float
    se_two_way: float
    p_two_way: float  # t distribution, min(firms, quarters) - 1 df
    p_bootstrap: float
    n: int
    firms: int
    quarters: int
    singletons_dropped: int
    weights: str
    draws: int


class Regression:
    """Raises ValueError where x does not vary within the effects."""

    def __init__(self, rows: list[Row], firm_effect: bool):
        kept = without_singletons(rows, firm_effect)
        self.dropped = len(rows) - len(kept)
        # By firm, so that a cluster is a slice.
        self.rows = sorted(kept, key=lambda r: (r.firm, r.quarter, r.cell, r.x, r.y))
        self.n = len(self.rows)
        firms = [r.firm for r in self.rows]
        self.absorber = Absorber(
            [r.cell for r in self.rows], firms if firm_effect else None
        )
        self.slices: list[tuple[int, int]] = []
        for i, f in enumerate(firms):
            if i == 0 or f != firms[i - 1]:
                self.slices.append((i, i + 1))
            else:
                self.slices[-1] = (self.slices[-1][0], i + 1)
        raw = [r.x for r in self.rows]
        self.x = self.absorber.residual(raw)
        self.y = self.absorber.residual([r.y for r in self.rows])
        self.sxx = dot(self.x, self.x)
        if self.n == 0 or self.sxx <= _TINY * max(dot(raw, raw), 1e-300):
            raise ValueError("the regressor does not vary within the effects")
        if len(self.slices) < 2:
            raise ValueError("fewer than two firms")
        self.beta = dot(self.x, self.y) / self.sxx
        self.error = [y - self.beta * x for x, y in zip(self.x, self.y)]
        self.scores = [
            dot(self.x[a:b], self.error[a:b]) for a, b in self.slices
        ]

    # ------------------------------------------------------- analytic errors

    def _component(self, keys: list, absorbed: int) -> float:
        sums: dict = {}
        for k, x, e in zip(keys, self.x, self.error):
            sums[k] = sums.get(k, 0.0) + x * e
        g = len(sums)
        free = self.n - absorbed - 1
        if g < 2 or free <= 0:
            return math.nan
        small = g / (g - 1) * (self.n - 1) / free
        return small * sum(v * v for v in sums.values()) / self.sxx**2

    def variances(self) -> tuple[float, float]:
        """Clustered by firm; clustered by firm and calendar quarter.

        An effect nested in the cluster is not counted as a lost degree of
        freedom of that component. If the two-way sum is not above the larger
        one-way variance, the larger one is used (never a smaller error).
        """
        a = self.absorber
        firms = [r.firm for r in self.rows]
        quarters = [r.quarter for r in self.rows]
        by_firm = self._component(firms, a.n_cells)
        by_quarter = self._component(quarters, a.firm_rank)
        both = self._component(list(zip(firms, quarters)), a.rank)
        return by_firm, max(by_firm + by_quarter - both, by_firm, by_quarter)

    # ------------------------------------------------------- wild bootstrap

    def bootstrap(self, draws: int = DRAWS, seed: int = SEED) -> "Bootstrap":
        return Bootstrap(self, draws, seed)

    def fit(self, boot: "Bootstrap") -> Fit:
        by_firm, two_way = self.variances()
        quarters = len({r.quarter for r in self.rows})
        se = math.sqrt(two_way)
        df = min(len(self.slices), quarters) - 1
        return Fit(
            beta=self.beta,
            se_firm=math.sqrt(by_firm),
            se_two_way=se,
            p_two_way=t_two_sided_p(self.beta / se, df) if se > 0 and df > 0 else math.nan,
            p_bootstrap=boot.p_value(0.0),
            n=self.n,
            firms=len(self.slices),
            quarters=quarters,
            singletons_dropped=self.dropped,
            weights=boot.weights,
            draws=boot.draws,
        )


WEBB = tuple(s * math.sqrt(k / 2) for k in (1, 2, 3) for s in (-1.0, 1.0))


class Bootstrap:
    """Wild cluster bootstrap by firm, for any null value of beta.

    For a null b the restricted residual is y - b x (effects projected out).
    A draw multiplies it by one weight per firm and re-estimates beta and its
    firm-clustered error. Both are polynomials in b, so the draws are made
    once and every null, and with it the interval, reuses them.
    """

    def __init__(self, reg: Regression, draws: int, seed: int):
        self.reg, self.draws = reg, draws
        g = len(reg.slices)
        self.weights = "webb" if g < WEBB_BELOW else "rademacher"
        by: list[list[float]] = []
        bx: list[list[float]] = []
        for a, b in reg.slices:
            alone = [0.0] * reg.n
            alone[a:b] = reg.x[a:b]
            m = reg.absorber.residual(alone)
            by.append([dot(m[i:j], reg.y[i:j]) for i, j in reg.slices])
            bx.append([dot(m[i:j], reg.x[i:j]) for i, j in reg.slices])
        share = [
            dot(reg.x[a:b], reg.x[a:b]) / reg.sxx for a, b in reg.slices
        ]
        rng = random.Random(seed)
        points = WEBB if self.weights == "webb" else (-1.0, 1.0)
        self.terms = []
        for _ in range(draws):
            w = rng.choices(points, k=g)
            a_ = [dot(row, w) for row in by]
            b_ = [dot(row, w) for row in bx]
            sa, sb = sum(a_), sum(b_)
            c = [v - q * sa for v, q in zip(a_, share)]
            d = [v - q * sb for v, q in zip(b_, share)]
            self.terms.append((sa, sb, dot(c, c), dot(c, d), dot(d, d)))
        self.meat = dot(reg.scores, reg.scores)

    def p_value(self, null: float = 0.0) -> float:
        """Symmetric two-sided p-value of beta = null."""
        reg = self.reg
        distance = (reg.sxx * (reg.beta - null)) ** 2
        if self.meat <= 0:
            return 1.0 if distance == 0 else 1 / (self.draws + 1)
        observed = distance / self.meat * (1 - 1e-9)  # ties count
        extreme = 0
        for sa, sb, cc, cd, dd in self.terms:
            v = cc - 2 * null * cd + null * null * dd
            if (sa - null * sb) ** 2 >= observed * v:
                extreme += 1
        return (1 + extreme) / (self.draws + 1)

    def interval(self, level: float) -> tuple[float, float]:
        """The nulls not rejected at 1 - level; infinite if never rejected."""
        alpha = round(1 - level, 12)  # 1 - 0.9 is not 0.1
        reg = self.reg
        step = math.sqrt(self.meat) / reg.sxx or abs(reg.beta) or 1.0

        def edge(sign: int) -> float:
            inside, reach = 0.0, 2 * step
            while self.p_value(reg.beta + sign * reach) > alpha:
                inside, reach = reach, 2 * reach
                if reach > 1e4 * step:
                    return sign * math.inf
            for _ in range(40):
                mid = (inside + reach) / 2
                if self.p_value(reg.beta + sign * mid) > alpha:
                    inside = mid
                else:
                    reach = mid
            return reg.beta + sign * inside

        return edge(-1), edge(1)


# --------------------------------------------------------- permutation placebo


def permutation_placebo(
    reg: Regression, draws: int = DRAWS, seed: int = SEED
) -> dict[str, float]:
    """Each firm gets the x of another firm of its cell, at random.

    Returns where the true estimate lies among the reassigned ones: the share
    of draws below it, and the share at least as far from zero.
    """
    rng = random.Random(seed)
    members: dict[int, list[int]] = {}
    for i, c in enumerate(reg.absorber.cell):
        members.setdefault(c, []).append(i)
    cells = list(members.values())
    source = reg.absorber._demean([r.x for r in reg.rows])
    within = dot(source, source)
    x = source[:]
    below = extreme = 0
    for _ in range(draws):
        for ids in cells:
            order = ids[:]
            while True:
                rng.shuffle(order)
                if all(map(int.__ne__, order, ids)):
                    break
            for i, j in zip(ids, order):
                x[i] = source[j]
        # Permuting within cells leaves the cell-demeaned sum of squares.
        beta = dot(x, reg.y) / (within - reg.absorber.firm_part(x))
        below += beta < reg.beta
        extreme += abs(beta) >= abs(reg.beta) * (1 - 1e-9)
    return {
        "share_below": below / draws,
        "p": (1 + extreme) / (draws + 1),
        "draws": draws,
    }


def t_interval(beta: float, se: float, df: int, level: float) -> tuple[float, float]:
    half = t_quantile(0.5 + level / 2, df) * se
    return beta - half, beta + half
