# Datasets

Two things live here: the store list of the study and the small sample
store lists that ship with the app. All store data come from OpenStreetMap
(ODbL 1.0, see [LICENSE](./LICENSE)).

## Study: firms, banners and stores

Retrieved on 22 December 2026.

| File | Rows | Content |
| --- | --- | --- |
| `data/firms.csv` | 38 | Candidate firms of the study (`research/SPECIFICATION.md`, section 3): ticker, SEC identifier (CIK), segment, whether every store sells groceries, listing note |
| `data/banners.csv` | 87 | Per firm the OSM `brand` values that are its stores, the `shop` or `amenity` values that count as a store, and where a brand name is shared with other shops the `brand:wikidata` id a store must carry |
| `data/retail_stores_us_all.csv` | 68,932 | One row per store: ticker, banner, name, kind, state, postcode, latitude, longitude, OSM object, retrieval date |
| `data/retail_stores_us_counts.csv` | 87 | Stores per firm and banner |

```bash
python3 scripts/fetch_retail_stores.py           # one Overpass query per firm, cached in cache/
python3 scripts/fetch_retail_stores.py --tally   # what OSM holds per brand, kind and wikidata id
```

How a store is selected:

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

Stores per firm: Dollar General 11,389, Dollar Tree 9,785, Walgreens
6,772, CVS 5,901, Walmart 5,208 (with Sam's Club), Kroger 2,581, TJX
2,569, Albertsons 2,205, Home Depot 2,019, Target 2,008, Lowe's 1,746,
Tractor Supply 1,608, Ross 1,580, the others below 1,200
(`data/retail_stores_us_counts.csv` per banner).

Limits:

- **OSM is incomplete and uneven.** Kroger's banners give 2,581 of roughly
  2,700 supermarkets and Walmart's count is close to the company's, but
  Dollar General has 11,389 of roughly 20,000 stores mapped. Company
  store counts are from general knowledge, not from the filings.
- **Banners without a brand tag are missing**: Baker's, Gerbes, Jay C,
  Pay Less and Metro Market (Kroger, together about 35 stores found by
  name), Balducci's and Kings (Albertsons), DG Market as a name.
- **OSM shows today's stores.** Stores closed before the retrieval are
  mostly gone, stores closed recently may still be mapped. Firms that
  left the market are thin or stale: Bed Bath & Beyond 203, Big Lots 682,
  Rite Aid 992, J. C. Penney 624.
- The point is the store building or a node at the store, not the parking
  lot. 32 % of the rows carry no state tag.
- Whether a store has its own customer lot, the condition that decides
  the sample, is not in this file.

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

Data © OpenStreetMap contributors, ODbL 1.0 (see [LICENSE](./LICENSE)).
