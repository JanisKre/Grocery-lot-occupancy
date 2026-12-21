# US grocery store dataset

Store locations of three listed US grocery chains from OpenStreetMap:
Walmart (WMT), Kroger (KR) and Costco (COST), retrieved on 21 December 2026.

| File | Stores |
| --- | --- |
| `data/grocery_stores_us_all.csv` | every mapped store of the three chains (6,256) |
| `data/grocery_stores_us_{10,50,100,250,500}.csv` | sample portfolios that ship with the app |

The samples take the chains in turn, each in the order of the SHA-256 hash
of the OSM object, so smaller sets are subsets of larger ones and every
chain is present. `scripts/make_samples.py` rebuilds them; CI runs it with
`--check`.

Columns: ID, Name, Chain, Ticker, Street, House Number, Postal Code, City,
State, Latitude, Longitude, OSM Type, OSM ID, Source URL, Retrieved On.
The point is the store building (centre of the mapped outline), not the
parking lot.

OSM coverage is incomplete: Walmart lists about 4,600 US stores, OSM has
4,399 tagged `brand=Walmart`; Neighborhood Markets and Kroger's other
banners (Ralphs, Fred Meyer, King Soopers, …) carry their own brand and are
not included. 79 stores have no postal code in OSM.

Data © OpenStreetMap contributors, ODbL 1.0 (see [LICENSE](./LICENSE)).
