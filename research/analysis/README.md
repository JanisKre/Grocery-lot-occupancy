# The study's tests, before any outcome exists

The primary tests P1 to P4, the confirmation rule, the placebos and the power
calculation of `../SPECIFICATION.md`, section 6, as code. Written and checked
on 23 December 2026 on simulated and invented data only: **no sales figure, no
estimate, no share price and no vehicle count has gone through it.**

```bash
python3 power.py --fill firm_quarters.csv --sd y2=2.5      # before any pairing
python3 study.py --fill firm_quarters.csv --outcomes outcomes.csv \
                 --off-lot off_lot.csv --out in_sample.json
python3 study.py …same files… --open-held-out in_sample.json --out confirmation.json
python3 simulate.py            # 400 replications, under a minute; --full: 2,000, 3.5 minutes
python3 -m unittest discover -s tests                      # about 20 seconds
```

| File | Content |
| --- | --- |
| `panel.py` | Reads fill and outcomes; the guards; calendar quarter; segments |
| `regress.py` | Absorbed effects, clustered errors, wild cluster bootstrap and its interval, permutation placebo |
| `study.py` | P1 to P4, Holm, placebos, confirmation |
| `power.py` | Feasibility thresholds and smallest detectable effect |
| `simulate.py` | Size, coverage and power on panels with known truth |
| `stats.py` | Student's t, Holm |

Input: the output of `../measurement/fill.py` with capacity weights, and
outcomes in the format of `../outcomes/validate.py`. Announcement returns use the
same columns with the measures `announcement_return` and
`announcement_return_placebo` (around the 30th trading day before); nothing
writes that file yet.

## Guards

- A file with outcomes of real firms is refused while the freeze table of
  the specification names no commit. Nothing of it is parsed.
- Outcomes from 1 January 2025 on are skipped unread. `--open-held-out` needs
  the in-sample results of the same code and the same files. That it happens
  only once is not enforced: a second call works, and no record prevents it.
- Results are never overwritten.

## Choices the specification leaves open

- The bootstrap t uses the error clustered by firm. The two-way error is
  reported beside it, with a t test on min(firms, quarters) − 1 degrees of
  freedom. If the two-way sum falls below a one-way variance, the larger holds.
- An interval holds every value the bootstrap does not reject. The 90 %
  held-out interval of the confirmation rule is of this kind.
- "Confirmed" also needs a **positive** estimate, since the hypotheses are
  β > 0. The specification's rule only asks for the same sign.
- Rows alone in their effect are dropped before estimation and counted.
- P1 where a segment has fewer than three reporting firms: these firms share
  one effect of the calendar quarter.
- Placebo 2 never gives a firm its own value ("another firm").
- The secondary analyses of section 6 are not implemented.

## Do the estimators work?

`simulate.py --full`, 2,000 panels per design, 32 quarters, a fifth of the
firm-quarters missing, errors and fill persistent within a firm (0.4),
399 draws. The Monte Carlo error of a rate near 5 % is 0.5 points.

| Design | Bootstrap rejects at 5 % | Two-way t rejects | 90 % interval holds the truth | Placebo 2 at 5 % |
| --- | --- | --- | --- | --- |
| No effect, 25 firms, firm effects | 5.8 % | 4.6 % | 88.6 % | 7.4 % |
| No effect, 25 firms, none | 4.5 % | 3.9 % | 90.7 % | 5.7 % |
| No effect, **9 firms**, firm effects | **7.8 %** | 3.2 % | 87.3 % | 1.7 % |
| Effect 0.15, 25 firms, firm effects | 82.9 % | 82.9 % | 90.1 % | 90.6 % |

With 25 firms the decision rule does what it says. **With 9 firms it rejects
too often**: P1 may run from 8 firms, so a P1 result near the threshold needs
the two-way t beside it. Placebo 2 treats firm-quarters as exchangeable, which
persistent errors are not: slightly too many rejections with firm effects, too
few with three firms per cell. The design has no errors common to firms across
segments beyond the cell effects, and real data can be worse behaved.

Tests also compare the regression with a case worked out by hand and the
bootstrap with a brute-force re-estimation of every draw.

Standard library only; seed 20261221; 9,999 draws.
