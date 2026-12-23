# From the lot to the share price, link by link

A share price is several noisy steps away from a parked car. Under "Details
and calculation" the app sets the change in fill against each step on its
own ([research/SPECIFICATION.md](../research/SPECIFICATION.md), sections 2, 5
and 6):

|     | Outcome                                        | Where it comes from              |
| --- | ---------------------------------------------- | -------------------------------- |
| Y1  | Growth of comparable transactions, percent     | the earnings release, by hand    |
| Y2  | Growth of comparable sales, percent            | the earnings release, by hand    |
| Y3  | Revenue surprise, standard deviations          | `research/outcomes/surprise.py`  |
| Y4  | Share move around the report, minus the market | [share prices](./share-price.md) |

Code: `desktop-app/src/shared/analysis/outcome-links.ts` (calculation),
`desktop-app/src/main/services/outcomes/` (file, storage, study record),
`desktop-app/src/renderer/src/components/outcomes/` (view, import).

The app ships no figure and loads none. No real figure has been collected
yet.

## The file

One CSV with one row per value; more columns are allowed and ignored.

```
ticker,period_end,measure,value,accession,downloaded_on
```

| Column          | Content                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| `ticker`        | a firm of `datasets/data/firms.csv`                                                 |
| `period_end`    | the day the fiscal quarter ended, as in `research/outcomes/data/fiscal_periods.csv` |
| `measure`       | `transactions`, `comparable_sales` or `revenue_surprise`                            |
| `value`         | a plain number with a decimal point: `1.5` for 1.5 %                                |
| `accession`     | SEC accession number of the filing, `0000000000-24-000001`                          |
| `downloaded_on` | the day the filing was read, `YYYY-MM-DD`                                           |

A figure the firm did not state has no row. One wrong row and nothing of the
file is stored; the message names rows, never values. `python3 validate.py
outcomes.csv` in `research/outcomes/` applies the same rules; one set of
cases is tested in both. An import replaces the series (chain and measure) it
contains and keeps file name, day and hash. The figures are part of a backup
and go with "Delete all data".

### Proposals from a release

"Propose from a release" in the import dialog reads a press release you
paste in and proposes customer traffic and comparable sales, with the
sentence each number stands in. The app loads no release itself; the text
goes to the AI model you configured and nowhere else. A proposal is shown
only if its sentence occurs word for word in the text and contains the
number, at most one per measure. Nothing is stored: you check each number
against the filing and copy the rows into your own file. Revenue surprise is
never proposed, since it needs a consensus the release does not contain.
Whether figures found this way still count as hand-collected in the sense of
the specification is for its owner to decide before it is frozen.

## The estimate

For each outcome the pairs are the chain-quarters of the study window with a
change in fill (30 stores or more) and the outcome. Coefficient, interval,
minimum numbers and verdict are those of the share price
([Do they go together?](./share-price.md#do-they-go-together)): one chain from
12 quarters, all chains from 8 chains and 40 chain-quarters, each compared
within its calendar quarter. The last row is the same estimate as on the
page while the page shows the report window.

This describes; it is not the study's test. That has firm effects for Y1 and
Y2, segment × calendar-quarter effects, a wild cluster bootstrap and Holm's
correction, none of which the app applies. Four links are looked at, so one
may appear by chance. A clear link to transactions with none to the share
price is a plausible result, not a contradiction.

## Held-out period and record

Reported figures of quarters ending on or after 1 January 2025 are withheld
in the main process like returns, until the period is opened for the chain;
opened ones are shown but never enter an estimate. Import and status tell how
many there are, not what they say.

The first time a chain's fill stands beside, or in an estimate with, one of
its figures, the study record gets an entry: `first-pairing-transactions`,
`first-pairing-sales` or `first-pairing-surprise`.

## Example

The example's figures are invented (`outcome-example.ts`): transactions
follow the change in fill, sales follow transactions, the surprise follows
sales, each with more noise. One fictional chain does not report
transactions. They are marked as invented.
