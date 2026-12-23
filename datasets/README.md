# Datasets

Two things live here: the store list of the study and the small sample
store lists that ship with the app. The store data come from OpenStreetMap
(ODbL 1.0) and, where a store is missing there, from All The Places (CC0);
see [LICENSE](./LICENSE).

## Study: firms, banners and stores

Retrieved on 22 December 2026.

| File | Rows | Content |
| --- | --- | --- |
| `data/firms.csv` | 38 | Candidate firms of the study (`research/SPECIFICATION.md`, section 3): ticker, SEC identifier (CIK), segment, whether every store sells groceries, listing note |
| `data/banners.csv` | 87 | Per firm the OSM `brand` values that are its stores, the `shop` or `amenity` values that count as a store, and where a brand name is shared with other shops the `brand:wikidata` id a store must carry |
| `data/retail_stores_us_all.csv` | 68,932 | Stores from OpenStreetMap, one row each: ticker, banner, name, kind, state, postcode, latitude, longitude, OSM object, retrieval date |
| `data/retail_stores_us_atp.csv` | 24,529 | Stores missing in OpenStreetMap, from All The Places: the same columns, with spider and store id instead of the OSM object |
| `data/store_fill_counts.csv` | 42 | Per chain: stores in OSM and ATP, how far ATP's points are off, stores added, or why none |
| `data/retail_stores_us_counts.csv` | 87 | Stores per firm and banner |
| `data/source_chains.csv` | 42 | Per chain: OSM banners, name pattern in the SNAP register, All The Places run and spider |
| `data/store_source_comparison.csv` | 42 | Counts of the comparison below |

**The store list is both files together: 93,461 stores.** The app reads both.
Measurements that name 68,932 stores used the OpenStreetMap part alone.

```bash
python3 scripts/fetch_retail_stores.py           # one Overpass query per firm, cached in cache/
python3 scripts/fetch_retail_stores.py --tally   # what OSM holds per brand, kind and wikidata id
python3 scripts/fill_from_atp.py                 # the stores missing in OSM, from All The Places
```

How a store is selected from OpenStreetMap:

- The banner list was written from the `--tally` output, not from memory:
  for each brand the kinds that make up at least 3 % of its objects, less
  departments inside a store (pharmacy, optician, tyres, garden centre,
  kiosk and the like). Dollar General's supermarket format is kept by
  hand.
- Two objects of one firm within 100 m are one store: a building and a
  node for the same store, or two banners under one roof. 4,705 second
  objects were dropped, most of them drug stores mapped both as pharmacy
  and as chemist.
- A pharmacy or chemist within 100 m of another firm's store is a counter
  inside that store (a CVS inside a Target) and is dropped: 1,575 objects.
  A drug store that really stands that close to another firm's store is
  lost with them.
- The 50 states only.

OpenStreetMap stores per firm: Dollar General 11,389, Dollar Tree 9,785, Walgreens
6,772, CVS 5,901, Walmart 5,208 (with Sam's Club), Kroger 2,581, TJX
2,569, Albertsons 2,205, Home Depot 2,019, Target 2,008, Lowe's 1,746,
Tractor Supply 1,608, Ross 1,580, the others below 1,200
(`data/retail_stores_us_counts.csv` per banner).

Limits:

- **OSM is incomplete and uneven**; the second file fills most of it ("Filling
  the gaps" below). Kroger's banners give 2,581 of roughly
  2,700 supermarkets and Walmart's count is close to the company's, but
  Dollar General has 11,389 mapped against 20,532 in its own store
  locator ("How complete is the list?" below). Kroger's store count is from
  general knowledge, not from the filings.
- **Banners without a brand tag are missing in the OSM part**: Baker's, Gerbes, Jay C,
  Pay Less and Metro Market (Kroger, together about 35 stores found by
  name), Balducci's and Kings (Albertsons), DG Market as a name. The second
  file has all of them but Balducci's and DG Market.
- **OSM shows today's stores.** Stores closed before the retrieval are
  mostly gone, stores closed recently may still be mapped. Firms that
  left the market are thin or stale: Bed Bath & Beyond 203, Big Lots 682,
  Rite Aid 992, J. C. Penney 624.
- The point is the store building or a node at the store, not the parking
  lot. 32 % of the rows carry no state tag.
- Whether a store has its own customer lot, the condition that decides
  the sample, is not in this file.

## How complete is the list?

Compared on 22 December 2026 with two other sources
(`scripts/compare_store_sources.py`, about 30 seconds, cached in `cache/`):

- **SNAP**: the USDA register of food retailers authorised at any time from
  2005 to 2025, with authorisation and end date. It holds 18 of
  the 38 firms: grocers, dollar and drug stores, and Big Lots.
- **All The Places** (ATP, CC0): stores from the chains' own locators. Runs
  are often empty or partial, so the run is pinned per chain in
  `data/source_chains.csv`.

A store counts as found if OSM has one of the same chain within 500 m; each
store is used once.

| Chain | OSM | ATP | ATP stores found in OSM | In SNAP and ATP, not in OSM |
| --- | --- | --- | --- | --- |
| Walmart | 4,607 | 4,435 | 4,432 (100 %) | 1 |
| Target | 2,008 | 2,027 | 2,001 (99 %) | 10 |
| Kroger banners | 2,581 | 2,403 | 2,234 (93 %) | 135 |
| Albertsons banners | 2,205 | 2,214 | 2,148 (97 %) | 53 |
| Costco | 642 | 655 | 632 (96 %) | 6 |
| CVS | 5,901 | 7,079 | 5,402 (76 %) | 1,594 |
| Walgreens | 6,772 | 7,848 | 6,212 (79 %) | 1,271 |
| Sprouts | 422 | 519 | 414 (80 %) | 68 |
| Dollar Tree | 5,516 | 9,129 | 5,232 (57 %) | 2,327 |
| Dollar General | 11,389 | 20,532 | 10,937 (53 %) | 8,763 |
| Family Dollar | 4,269 | 7,080 | 3,514 (50 %) | 3,299 |
| Ollie's | 318 | 719 | 307 (43 %) | – |
| Five Below | 1,126 | 2,068 | 1,103 (53 %) | – |
| Tractor Supply | 1,608 | 2,478 | 1,581 (64 %) | – |
| HomeGoods | 498 | 942 | 429 (46 %) | – |

All 42 chains are in `data/store_source_comparison.csv`. Over the 39 with
ATP locations, 60,278 of 87,821 stores (69 %) are found in OSM, and 17,775
are in both other sources but not in OSM; 8,763 of those are Dollar General.

Left out of ATP are counters inside another firm's store (1,890 CVS
pharmacies in Target and Schnucks) and stores without opening hours. A
first version of this table counted them and gave CVS 61 %.

Closings: at 11,438 sites the last SNAP record ended in 2017 or later and no
current source has the chain there any more. 5,014 OSM stores have no
counterpart in the other sources, among them all 992 of Rite Aid and 525 of
682 of Big Lots; 1,790 of the 5,014 stand at one of the closed SNAP sites.

What the figures do not say:

- **An end date is not proof of a closing.** A store can also leave SNAP or
  change owner. An authorisation date is not an opening date.
- "Not in OSM" means not in this list: a store mapped without a brand tag
  counts as missing. A live check of this was not possible (the Overpass
  servers did not answer).
- 500 m is a choice. TJ Maxx, Marshalls and HomeGoods reach clearly higher
  shares at 1,000 m (columns `*_1000m`), so their gap is overstated.
- Lowe's has no coordinates in ATP (1,751 stores against 1,746 in OSM).
  Weis and Rite Aid have no ATP spider; Bed Bath & Beyond and At Home are
  not compared.
- The pinned ATP runs are from January to December 2026, not one day.

The SNAP page states no licence. The store-level results therefore stay in
`cache/compare/` (`missing_in_osm.csv`, `osm_unconfirmed.csv`,
`snap_closed.csv`), outside the repository, and no SNAP row is in the store
list. Only the counts are committed.

## Filling the gaps

`scripts/fill_from_atp.py` writes the stores of the chains' own locators that
OpenStreetMap lacks to `data/retail_stores_us_atp.csv` (23 December 2026).

| Chain | OSM | Added | Together |
| --- | --- | --- | --- |
| Dollar General | 11,389 | 9,534 | 20,923 |
| Dollar Tree | 5,516 | 3,756 | 9,272 |
| Family Dollar | 4,269 | 3,414 | 7,683 |
| Walgreens | 6,772 | 1,323 | 8,095 |
| CVS | 5,901 | 1,176 | 7,077 |
| Five Below | 1,126 | 959 | 2,085 |
| Tractor Supply | 1,608 | 896 | 2,504 |
| Ross | 1,446 | 549 | 1,995 |
| Burlington | 835 | 538 | 1,373 |
| Ollie's | 318 | 412 | 730 |
| Kroger banners | 2,581 | 168 | 2,749 |
| every other chain | | 1,804 | |

A store is added only if:

- **the chain's points are good enough.** The median distance of its matched
  stores to OSM is at most 100 m; a point 200 m off leads to the wrong lot.
  This leaves out TJ Maxx (204 m), Marshalls (182 m), HomeGoods (150 m),
  BJ's (209 m) and Ingles (181 m).
- **it has no counterpart.** No OSM store of the chain is left for it within
  1,000 m, one to one, and none at all lies within 150 m.
- **the site is free.** The rules of the OSM list hold: one store per firm
  within 100 m, no drug store within 100 m of another firm's store. 1,106
  were dropped here.

Check against SNAP, which had no part in the choice: of the 19,887 added
stores of its chains, 84 % have an open SNAP record within 500 m that no OSM
store accounts for (Dollar General 92 %, CVS 95 %, Dollar Tree 60 %, where
not every store takes SNAP).

Limits:

- **Gaps remain**: the five chains above, Lowe's (no coordinates in ATP),
  Weis and Rite Aid (no spider), Bed Bath & Beyond and At Home (not compared).
- The points are the chains' own, not the mapped building. Half lie within
  6 to 80 m of it, depending on the chain (`median_m`), single ones much
  further off. **Check the outline of the lot before a store counts.**
- ATP shows stores open in 2026. Adding them does nothing for stores closed
  before, so the list leans further towards survivors.
- 41 pairs in the combined list are one brand name twice within 150 m, about
  a dozen of them a new store in a building that OSM still tags with the
  brand that left.

## Small store lists for the import

Store locations of Walmart (WMT), Kroger (KR) and Costco (COST), retrieved
on 21 December 2026, in the app's import format.

| File | Stores |
| --- | --- |
| `data/grocery_stores_us_all.csv` | every mapped store tagged `brand=Walmart`, `Kroger` or `Costco` (6,256) |
| `data/grocery_stores_us_{10,50,100,250,500}.csv` | small store lists to try the import with |

The samples take the chains in turn, each in the order of the SHA-256 hash
of the OSM object, so smaller sets are subsets of larger ones and every
chain is present. `scripts/make_samples.py` rebuilds them; CI runs it with
`--check`.

Columns: ID, Name, Chain, Ticker, Street, House Number, Postal Code, City,
State, Latitude, Longitude, OSM Type, OSM ID, Source URL, Retrieved On.
The point is the store building (centre of the mapped outline), not the
parking lot. This set holds the three brand tags only, without the other
banners; the study uses `data/retail_stores_us_all.csv`. 79 stores have no
postal code in OSM.

Data © OpenStreetMap contributors, ODbL 1.0; `data/retail_stores_us_atp.csv`
from All The Places, CC0 (see [LICENSE](./LICENSE)).
