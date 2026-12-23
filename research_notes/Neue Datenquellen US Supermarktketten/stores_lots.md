# Store locations, openings/closings and parking-lot geometry (US)

State: 22 December 2026. **[M]** = measured by the researcher on that day from public files (small samples or metadata only). **[S]** = seen only in a search-engine summary, primary page not read. **[K]** = background knowledge, unverified. Items without a tag were read on the linked page.

### Comparison at a glance

| Source | Content / chain coverage | History | Update, format, access | Price | Licence, next to ODbL data |
|---|---|---|---|---|---|
| USDA historical SNAP file | Food-selling chains; other formats absent | Authorization Date and End Date per record; retailers authorised at any time 2005-2025 | Last file 19 Feb 2026; zipped CSV, 24 MB; direct download | Free | Not stated on the page; a data.gov entry for the locator says CC BY 4.0. Clarify before merging |
| All The Places (ATP) | Spiders for most of the 38 firms; many fail in any given week | About weekly archive, Dec 2017 to now | GeoJSON zip, PMTiles, Parquet; direct download | Free | CC0: compatible |
| Overture Places | Broad POI layer, brand + Wikidata id | Only about 60 days of releases public; changelogs and bridge files kept | Monthly GeoParquet on S3/Azure | Free | CDLA-P 2.0 / Apache 2.0 / CC0 by source; CDLA-P and CC0 compatible |
| Foursquare OS Places | Broad POI layer, no chain field | date_created, date_closed (database dates) | Token (portal) or gated Hugging Face | Free, account needed | Apache 2.0; ODbL compatibility not confirmed |
| OSM history | Same coverage as now, plus deleted objects | Edit dates, not store dates | Planet history file 263 GB; ohsome API v2 with key | Free | ODbL: identical |
| Microsoft US Buildings | 129.6 m footprints, no names | One vintage, 2019-20 or about 2012 | GeoJSON per state | Free | ODbL: identical |
| State parcels (NY, FL, WI, NJ, TX...) | Lot boundaries, some with land-use codes | Mostly yearly rolls | Per state, uneven | Free | Differs by state, often unstated |
| Regrid parcels | Nationwide | Not checked | Bulk/API | From about USD 25,000/yr [S] | Proprietary |
| SafeGraph Parking Lots | Millions of US lots linked to POIs [S] | Not checked | S3 bulk [S] | Not found | Proprietary |
| State licences (TX TABC, NY food stores) | Chains selling alcohol / food in that state | TX: original issue + status-change dates; NY: no dates | Socrata API; TX updated 22 Dec 2026 | Free | None stated in metadata |
| 10-K / company state tables | Counts, no addresses | Yearly | HTML/PDF | Free | Facts for validation |
| Bankruptcy exhibits | Exact closing lists (e.g. Rite Aid) | Yes | PDF | Free | Court documents |

## 1. USDA SNAP retailer data

### Takeaway
Yes: one public file gives an authorization date and an end date per store record, for retailers authorised at any point in 2005-2025. It is the best single fix for missing dollar stores and for survivorship among food sellers, but an end date is not proof of closure, and it does nothing for home improvement, apparel or most hardlines.

### Cited Findings
- The file covers retailers authorised "at any point within the past 20 calendar years", is current as of 31 Dec 2025, and the page was updated 19 Feb 2026 — [USDA FNS page, official CDN copy](https://fns-prod.azureedge.us/snap/retailer-locator/data). The main fns.usda.gov / fna.usda.gov pages refused automated reading (403).
- **[M]** Columns: Record ID, Store Name, Store Type, Street Number, Street Name, Additional Address, City, State, Zip Code, Zip4, County, Latitude, Longitude, Authorization Date, End Date — [ZIP, 24.0 MB; only the first 0.6 MB read](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip).
- **[M]** The part read has 17,230 records: Alaska (1,302), Alabama (14,226, apparently complete because the file is ordered by state) and the start of Arkansas (1,702). 142 records have zero or empty coordinates. End dates occur in every year 2005-2025. Authorization dates go back before 2005; the earliest, 1 Jan 1930, is evidently a placeholder — [same file](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip).
- **[M]** Store names usually carry the chain's store number ("Walmart 2071", "Target Store T-2371", "CVS PHARMACY 4838"), a useful join key — [same file](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip).
- **[M]** Alabama, by name search (rows = open + ended): Dollar General 1,069; Family Dollar 290; CVS 172; Walgreens 171; Dollar Tree 154; Walmart 144; Rite Aid 44 (all ended); Big Lots 38 (3 without an end date); Target 23; Sam's Club 15; Kroger 14; Costco 5; Sprouts 4; BJ's 1 — [same file](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip).
- **[M]** No row for Five Below, Ollie's, Home Depot, Lowe's, Tractor Supply, Kohl's, TJX banners, Burlington, Best Buy, Ross, Michaels, Petco, Bed Bath & Beyond, At Home, J. C. Penney or Dick's in the part read. Name searches gave false hits for Lowe's, Academy, Macy's and Penney ("Jimmy Lowe's Fruit Stand"; "pharMACY"), so matching rules need care — [same file](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip).
- Accuracy check: Target's 10-K table gives 23 Alabama stores and 1,995 in total at 31 Jan 2026 — [Target 10-K, Item 2](https://corporate.target.com/investors/annual/2025-annual-report/10-k-report/10-k-part-i/item-2-properties); **[M]** the SNAP file also has 23 without an end date.
- **[M]** Share of open Alabama SNAP stores (with coordinates) that have a point of the same banner within 500 m in the project's OSM list: Dollar General 398 of 993 (40 %), Family Dollar 48 of 169 (28 %), Dollar Tree 74 of 144 (51 %), CVS 95 of 137 (69 %), Walgreens 87 of 119 (73 %), Walmart 127 of 130, Target 23 of 23. Sources: [SNAP file](https://fns-prod.azureedge.us/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip) and the repo's `datasets/data/retail_stores_us_all.csv`. The nationwide comparison made afterwards is in `datasets/README.md`, "How complete is the list?".
- About 23.08 % of observations are "unlinked, duplicate entries": one store under several records, with temporary lapses in authorisation. The thesis offers a replicable cleaning method — [Nathan 2025, Mississippi State](https://scholarsjunction.msstate.edu/td/6675).
- Used in research as a yearly panel of authorised retailers, 2008-2019, for dollar-store entry — [Caoui, Hollenbeck, Osborne](https://www.anderson.ucla.edu/sites/default/files/document/2025-08/caoui_hollenbeck_osborne_dollarstores_foodaccess%20(1).pdf) **[S]**.
- An archived 2004-2024 edition exists at [DataLumos 244297](https://www.datalumos.org/datalumos/project/244297/version/V1/view) **[S]**. Comparing editions could recover retailers that drop out of the 20-year window.
- Licence: the data.gov entry for the (older) SNAP Retail Locator says CC BY 4.0, last updated 2014 — [data.gov](https://catalog.data.gov/dataset/snap-retail-locator). OSMF regards CC BY as incompatible with OSM without an explicit waiver, and US public-domain data as generally compatible — [OSMF](https://osmfoundation.org/wiki/Licence/Licence_Compatibility).

### Inferences
- Likely covered (of the 38): WMT, KR, COST, TGT, ACI, BJ, SFM, DG, DLTR, CVS, WBA, RAD, BIG and IMKTA (one Alabama store) were seen. GO, WMK, NGVC and SFS are grocers and should be present, but gave no confirmed hit in the part read.
- Authorization date is an upper bound for the opening: a store may open first and join SNAP later, so a wave of authorisations for a whole chain (e.g. Target, drug stores) says nothing about openings. End date plus no new record at the same address or store number is a closure candidate; confirm it by a second source or by imagery.
- Match by store number and address before counting; do not count rows.
- Keeping the SNAP table as a separate, attributed file and publishing only a link table is the cautious route until the licence is clear.

### Gaps
- No licence statement for the historical file itself; no data dictionary seen; national counts per chain were not computed here; they are in `datasets/data/store_source_comparison.csv` since 22 December 2026.
- Whether a change of owner always creates a new record: not verified.

## 2. All The Places, Overture, Foursquare

### Takeaway
All The Places is the most valuable: CC0, taken from the chains' own locators, with an archive back to December 2017. A store's first and last appearance gives opening and closing windows, provided failed runs are filtered out. Overture and Foursquare are secondary cross-checks.

### Cited Findings
**All The Places**
- Data CC0, code MIT, weekly runs; the project asks users to take its output rather than run the spiders — [GitHub](https://github.com/alltheplaces/alltheplaces).
- **[M]** 431 runs listed, 14 Dec 2017 to 19 Dec 2026: 15 in 2017, 40 in 2018, 14 in 2019, then 48-57 a year. The first listed runs of 2017 and 2018 have no download link; the first of 2019 does. The latest run has 39.8 m features from 6,362 spiders in 3.1 GB — [run history](https://data.alltheplaces.xyz/runs/history.json).
- Feature id is a hash of the source's own store id and the spider name and "should be consistent between builds"; optional `opening_date` and `end_date`; a store deleted at the source simply disappears — [DATA_FORMAT.md](https://github.com/alltheplaces/alltheplaces/blob/master/DATA_FORMAT.md).
- Obeys robots.txt by default, individual spiders can override it — [settings.py](https://github.com/alltheplaces/alltheplaces/blob/master/locations/settings.py).
- **[M]** Features per run, from 21 sampled runs, Feb 2022 to Dec 2026, via the `stats_url` entries in the [run history](https://data.alltheplaces.xyz/runs/history.json). Counts are raw and may include departments, pharmacies, fuel stations or other countries:

| Chain (spider) | Pattern |
|---|---|
| Dollar General | 18,408 (Feb 2022) to 20,552 (Mar 2025); frozen at 20,505 through 2025-26 (stale source likely); 16,474 in Nov 2026, 0 in the latest run |
| Dollar Tree | 8,674 (Aug 2024) to 9,211 (Nov 2026); 0 in the latest run |
| Family Dollar | 8,368 (Feb 2024) falling to 7,081 (Dec 2026): closures visible |
| Big Lots | 1,389, 1,116, 763 (Aug 2024 - Mar 2025), 0, then about 215 |
| Rite Aid | 2,213 (Aug 2023) to 89 (Aug 2025), one outlier of 3,106 |
| CVS / Walgreens | 9,781 to about 7,900 / about 8,900 to about 8,000; both 0 in the latest run |
| Target | 1,958 (Aug 2023) to 2,027; two short runs in 2026 |
| Kroger (all banners and departments) | about 6,800, later about 6,250 |
| Albertsons / Safeway | about 2,340 / about 1,950; earlier Safeway runs up to 6,647, so scope changed |
| Home Depot / Lowe's | about 2,030 / about 1,765, with gaps |
| Five Below / Ross / Burlington | 1,205 to 2,070 / 1,290 to 2,004 / 936 to 1,320 |
| TJX | 4,091 to 5,255, probably with Canada |
| Best Buy, Dick's, Academy, Kohl's, Ingles, Natural Grocers, Sprouts, BJ's, Grocery Outlet, Smart & Final, Floor & Decor, J. C. Penney, Dillard's, Petco, Michaels | present in many or most sampled runs once the spider exists |
| **Walmart** | about 4,620 in early 2022, then 0 in nearly all sampled runs, except 3,683 in Nov 2025 |
| **Costco** | usable from 2024, mostly; department rows from Dec 2026 (2,253) |
| Tractor Supply, Macy's, Ollie's | patchy |
| Weis, At Home (US) | no matching spider found under the names searched |

- **[M]** In the latest run 857 of 6,207 spiders returned nothing, 326 of them with zero run time — [run statistics](https://alltheplaces-data.openaddresses.io/runs/2026-12-19-13-33-01/stats/_results.json). A zero means a failed crawl, not closed stores.

**Overture Places**
- Monthly; latest documented release 2026-12-16.0; sources include Meta 63.0 m, Foursquare 10.3 m, Microsoft 5.8 m, ATP 2.1 m records; contains no OSM data — [Places guide](https://docs.overturemaps.org/guides/places/).
- Stable GERS id across releases, but the July 2026 re-matching caused extra id turnover — [same](https://docs.overturemaps.org/guides/places/).
- `operating_status` is open, temporarily_closed or permanently_closed — [Earth Engine catalogue](https://developers.google.com/earth-engine/datasets/catalog/overture-maps_places_place?hl=en) **[S]**; brand has a Wikidata id — [schema](https://docs.overturemaps.org/schema/reference/places/place) **[S]**.
- Data releases are public for at most 60 days; changelogs and bridge files stay — [release calendar](https://docs.overturemaps.org/release-calendar/).
- Licences by source: CDLA Permissive 2.0 (Meta, Microsoft and others), Apache 2.0 (Foursquare), CC0 (ATP) — [attribution](https://docs.overturemaps.org/attribution/). CDLA-P 2.0 and CC0 are compatible with OSM — [OSMF](https://osmfoundation.org/wiki/Licence/Licence_Compatibility); the page says nothing on Apache 2.0.

**Foursquare OS Places**
- Apache 2.0; the portal needs a token and replaced the public S3 bucket — [access page](https://docs.foursquare.com/data-products/docs/access-fsq-os-places); the Hugging Face copy is gated — [Hugging Face](https://huggingface.co/datasets/foursquare/fsq-os-places).
- `date_created` is "not necessarily when it opened", `date_closed` "not necessarily the actual closure date"; stable `fsq_place_id`, delta files, no chain field — [schema](https://docs.foursquare.com/data-products/docs/places-os-data-schema).

### Inferences
- ATP rule: a chain-run is valid only if its count is within a set band of neighbouring valid runs; opening = first valid run with the store, closing = first of several consecutive valid runs without it. Accuracy is about a week to several months, depending on gaps.
- Before use, check whether the id is stable across a spider's rewrite or renaming (e.g. `family_dollar` to `family_dollar_us`): the id hash contains the spider name. Join on the chain's own `ref` instead.
- To avoid the 60-day loss, archive a US retail extract of each Overture release from now on.

### Gaps
- Per-store fields for Dollar General etc. not inspected; downloadability of every archived run not tested. One 2019 archive answered normally **[M]** ([30 MB file](https://alltheplaces-data.openaddresses.io/runs/2019-01-09-03-36-01/output.tar.gz)); chain coverage for 2017-2021 was not measured.
- Chain counts in Overture and Foursquare not measured. No independent accuracy study found for these chains.

## 3. OpenStreetMap history

### Takeaway
Useful to recover deleted stores with coordinates, not to date openings: its dates are edit dates. ohsome now needs a free key.

### Cited Findings
- ohsome API v1 was scheduled to end on 30 Nov 2026; v2 needs an API key (free after sign-up) and offers full element history (`/extraction/features`) and contributions, as GeoParquet, one area per request — [migration guide](https://docs.ohsome.org/ohsome-api/v2/migration_guide.html). **[M]** On 22 Dec 2026 v1 only redirected to that guide.
- Alternative without an account: the full planet history, 263 GB, 17 Dec 2026 — [planet.openstreetmap.org](https://planet.openstreetmap.org/planet/full-history/).
- Completeness of OSM retail stores in two German states ranged from 42 % to 100 % by district — [AGILE GIScience 2021](https://agile-giss.copernicus.org/articles/2/20/2021/) **[S]**; no US equivalent found.
- The OSM wiki advises against remotely deleting stores of bankrupt chains — [Chain Store Cleanup](https://wiki.openstreetmap.org/wiki/Chain_Store_Cleanup) **[S]**, so closed shops can linger.

### Inferences
- First appearance in OSM mostly measures when a mapper arrived. A deletion, a `disused:shop` tag or a brand change is evidence of closure "no later than".
- Best use: list objects that once carried a study brand and no longer do, then look the address up in SNAP and ATP.

### Gaps
- ohsome free quota not stated on the page; share of US stores with `start_date` not measured.

## 4. Parking polygons and own-lot status

### Takeaway
No free, national, store-linked parking-lot dataset was found. The workable route is OSM outlines, missing ones drawn by hand or proposed by a model, and own-lot status from parcels plus a neighbour rule. Parcels help, but no parcel boundary proves exclusive use.

### Cited Findings
- **ParkSeg12k**: 12,617 image-mask pairs of 512x512 px, about 35,000 lots, 45 US cities; masks derived from Parking Reform Network and OSM data — [GitHub](https://github.com/UTEL-UIUC/ParkSeg12k). No licence on the [Hugging Face page](https://huggingface.co/datasets/UTEL-UIUC/parkseg12k) and none detected in the repository **[M]**. Method: [arXiv 2412.13179](https://arxiv.org/html/2412.13179v1).
- **USGS** paved-parking rasters (1974-2012) estimate area by watershed and are not lot outlines — [data.gov](https://catalog.data.gov/dataset/estimating-the-presence-of-paved-surface-parking-lots-in-the-conterminous-u-s-from-la-2012) **[S]**.
- **City layers** exist, e.g. [NYC planimetric parking lots](https://catalog.data.gov/dataset/nyc-planimetric-database-parking-lot) **[S]**; no national collection found.
- **Microsoft US Building Footprints**: 129,591,852 polygons, ODbL; 73.3 m from 2019-20 imagery, the rest averaging about 2012 — [GitHub](https://github.com/microsoft/USBuildingFootprints). Overture's buildings theme is ODbL and includes them — [attribution](https://docs.overturemaps.org/attribution/).
- **Overture base theme** is ODbL and largely OSM — [attribution](https://docs.overturemaps.org/attribution/), so it is no independent source of parking outlines.
- **Florida**: yearly tax-roll files with a state land-use code — [2026 user guide](https://floridarevenue.com/property/dataportal/Documents/PTO%20Data%20Portal/User%20Guides/2026%20Users%20guide%20and%20quick%20reference/2026_NAL_SDF_NAP_Users_Guide.pdf) **[S]**; codes include 11 one-storey stores, 13 department stores, 14 supermarkets, 16 community shopping centres — [Manatee County list](https://www.manateepao.gov/data/downloads/DOR%20LAND%20USE%20CODES.pdf) **[S]**. This separates stand-alone stores from centres.
- **New York**: public polygons for 38 listed counties, centroids for all 62, yearly; "planning and general use purposes only", no licence named — [NYS GIS](https://gis.ny.gov/parcels).
- **Wisconsin** statewide download with earlier versions — [SCO](https://www.sco.wisc.edu/parcels/data) **[S]**; **New Jersey** statewide with owner names redacted — [NJOGIS](https://nj.gov/njgin/edata/parcels/) **[S]**; **Texas** free but not all counties — [TxGIO](https://www.geographic.texas.gov/stratmap/land-parcels.html) **[S]**.
- **Regrid**: a package at USD 25,000 a year per end-user licence was reported for the [pricing page](https://regrid.com/pricing) **[S]**; when read directly, that page showed no figures. Esri listings showed USD 50,000 or 80,000 nationwide and 8,000 or 12,000 per state — [listing](https://esri.com/en-us/arcgis-marketplace/listing/products/38b244b66af14159acbe8fe544123429) **[S]**. A programme for researchers with a proposed budget exists — [Regrid and Dewey](https://regrid.com/purpose/dewey) **[S]**.
- **SafeGraph Parking Lots**: polygons for millions of US lots linked to POIs, commercial — [SafeGraph](https://safegraph.com/product-info/parking-lots) **[S]**.

### Inferences
- Proposed own-lot flag, decided before any count is seen: (1) one parcel or parcel group holds the store building and its lot; (2) no other retail POI (OSM, ATP, Overture) lies on that parcel; (3) land-use code is stand-alone store, not shopping centre; (4) a person checks the image. Outparcels and cross-parking easements break the parcel test in both directions.
- A useful check with little effort: compare the flag with manual decisions in Florida first, where codes and parcels are uniform.
- For the 25 of 100 Costcos without a polygon, manual drawing (and contributing to OSM) is cheaper than a model. A model only pays at thousands of stores.

### Gaps
- US-wide OSM parking completeness: no study found. SafeGraph price, Regrid redistribution terms, and licences of FL, WI, NJ and TX parcels not verified. Whether Overture's infrastructure theme has a parking class not confirmed.

## 5. Other evidence on openings and closings

### Takeaway
Best for validation: state tables in annual reports give control totals, licence registers give exact dates in single states, and court exhibits give exact closing lists for the failed chains.

### Cited Findings
- **10-K state tables**: Target publishes stores by state every year — [FY2025](https://corporate.target.com/investors/annual/2025-annual-report/10-k-report/10-k-part-i/item-2-properties), [FY2022](https://corporate.target.com/investors/annual/2022-annual-report/10-k-report/10-k-part-i/item-2-properties) **[S]**. Lowe's has a by-state PDF, 1,759 stores at 30 Jan 2026 — [Lowe's](https://corporate.lowes.com/sites/lowes-corp/files/2026-04/lowes-by-state-2026.pdf) **[S]**.
- Dollar General: 20,594 stores at 31 Jan 2025 — [10-K notes](https://www.sec.gov/Archives/edgar/data/29534/000155837025003413/R10.htm) **[S]**; 581 US openings in fiscal 2025 — [release](https://www.businesswire.com/news/home/20260312957701/en/Dollar-General-Corporation-Reports-Strong-Fourth-Quarter-and-Fiscal-Year-2025-Results) **[S]**. This supports the repo's "roughly 20,000"; the first figure includes Mexico.
- **Texas TABC licences**: 129,540 records with trade name, address, original issue date, status and status-change date; 34,158 "Expired - Original Required" and 14,723 "Surrendered"; updated 22 Dec 2026 **[M]** — [data.texas.gov 7hf9-qc9f](https://data.texas.gov/resource/7hf9-qc9f.json?$limit=1). "TARGET STORE T-1204" shows an original issue date of 2004.
- **New York Retail Food Stores**: licence number, names, address, square footage; no date column **[M]** — [data.ny.gov 9a8c-vfzj](https://data.ny.gov/api/views/9a8c-vfzj.json).
- **WARN**: a Cleveland Fed dataset gives state-by-month worker counts, not store records — [openICPSR 155161](https://www.openicpsr.org/openicpsr/project/155161/version/V76/view) **[S]**. A Department of Labor scraper collects state notices, formats vary — [cdf-warn](https://github.com/USDepartmentofLabor/cdf-warn) **[S]**.
- **Walmart openings**: 3,251 openings, 1 Mar 1962 to 1 Aug 2006, from Holmes (2011) — [package documentation](https://rdrr.io/github/jrnold/qss-data/man/walmart.html) **[S]**. It ends before the study window but dates old stores; no closures confirmed.
- **Bankruptcy**: Rite Aid notices list closing stores with addresses in an exhibit — [notice, Aug 2024](https://www.bridgemi.com/sites/default/files/2024-08/Aug.%202-compressed.pdf) **[S]**. Big Lots' first filing named 295 closings with no complete list — [Fast Company](https://fastcompany.com/91186873/big-lots-closing-stores-2024-full-list-locations-new-chapter-11-filing) **[S]**.

### Inferences
- WARN is weak for single stores: small stores fall under its size threshold **[K]**.
- TABC covers alcohol sellers only, and a new licence can mean a new legal entity, not a new store.
- Control totals turn coverage into a published figure: stores found / stores reported, by firm, state and year.

### Gaps
- EDGAR refused automated document reading without a declared contact in the user agent, so 10-K tables for the other firms were not checked. The project would have to declare its own contact.
- No Walmart open-data file with opening or closing dates found. No free academic panel with closings for these chains found. Commercial closing trackers not checked. Bed Bath & Beyond exhibits not located.

## 6. Official store locators: robots and terms

### Takeaway
robots.txt often permits store pages, but terms can forbid scraping. Do not run own scrapers; use ATP's published CC0 output.

### Cited Findings
- **Target** (terms updated 10 Sep 2026) bans data extraction, scraping and mining, systematic downloading to build a database, and unapproved agents — [Target terms](https://www.target.com/c/terms-conditions/-/N-4sr7l); yet its robots.txt advertises a store sitemap **[M]** — [robots.txt](https://www.target.com/robots.txt).
- **Walmart** terms bar any "robot, spider" or similar device to gather materials — [terms](https://www.walmart.com/help/article/walmart-com--of-use/3b75080af40340d6bbd596f116fae5a0) **[S]**; direct reading met a bot check. robots.txt lists a store sitemap and blocks `/store/ajax/` paths **[M]** — [robots.txt](https://www.walmart.com/robots.txt).
- **Costco** disallows its warehouse browse view **[M]** — [robots.txt](https://www.costco.com/robots.txt). **Safeway** disallows `/locator` but publishes a sitemap **[M]** — [robots.txt](https://local.safeway.com/robots.txt). Best Buy, Kohl's, Walgreens and Dollar Tree publish sitemaps **[M]** — [Best Buy](https://stores.bestbuy.com/robots.txt), [Kohl's](https://www.kohls.com/robots.txt), [Walgreens](https://www.walgreens.com/robots.txt), [Dollar Tree](https://www.dollartree.com/robots.txt).
- **[M]** robots.txt itself refused a plain request (403) at Kroger, Dollar General, Home Depot, Lowe's, CVS and BJ's, e.g. [Kroger](https://www.kroger.com/robots.txt); Tractor Supply did not answer.

### Inferences
- ATP's CC0 waiver covers ATP's own rights only; [OSMF](https://osmfoundation.org/wiki/Licence/Licence_Compatibility) also warns that third-party content must be checked. Residual risk is low for bare locations but not zero. This is not legal advice.

### Gaps
- Terms of the other chains not read; enforceability not researched.

## 7. Ranked shortlist and open points

### Takeaway
Start with SNAP history plus the All The Places archive. Together they address dollar-store coverage, survivorship and dates at no cost.

### Cited Findings
1. **USDA historical SNAP file** — dated records for about a third to a half of the 38 firms, one 24 MB download ([source](https://fns-prod.azureedge.us/snap/retailer-locator/data)). Clean duplicates; settle the licence.
2. **All The Places archive** — covers most firms, including non-grocers; weekly since 2020 ([source](https://data.alltheplaces.xyz/runs/history.json)). Walmart is the main hole. Filter failed runs.
3. **Annual-report state tables** — control totals for coverage ([example](https://corporate.target.com/investors/annual/2025-annual-report/10-k-report/10-k-part-i/item-2-properties)).
4. **State parcels, Florida first** — evidence for the own-lot flag ([source](https://floridarevenue.com/property/dataportal/Documents/PTO%20Data%20Portal/User%20Guides/2026%20Users%20guide%20and%20quick%20reference/2026_NAL_SDF_NAP_Users_Guide.pdf)) **[S]**.
5. **OSM history** — recover deleted stores, same licence ([source](https://planet.openstreetmap.org/planet/full-history/)).
6. **Overture Places** — cross-check and neighbour test for shared lots; archive monthly from now ([source](https://docs.overturemaps.org/release-calendar/)).
7. **Texas TABC** — date check in one large state ([source](https://data.texas.gov/resource/7hf9-qc9f.json?$limit=1)).
8. **Bankruptcy exhibits** — for Rite Aid, Big Lots, Bed Bath & Beyond ([example](https://www.bridgemi.com/sites/default/files/2024-08/Aug.%202-compressed.pdf)) **[S]**.
- Lower priority: Foursquare (account, database dates only), ParkSeg12k (no licence), Regrid and SafeGraph (cost, redistribution), WARN, own scraping of locators (terms).

### Inferences
- Suggested order: SNAP and ATP matched on store number and address, coverage table against annual reports, then own-lot work on the sampled stores only.
- The "third to a half" is 14 firms seen plus up to 4 expected, of 38.

### Gaps
- Not verified: licence of the SNAP historical file; Apache 2.0 with ODbL; SNAP coverage of GO, WMK, NGVC, SFS, FIVE and OLLI nationwide; ATP chain coverage before 2022; stability of ATP ids; Overture and Foursquare counts per chain; parcel licences; Regrid and SafeGraph current prices and terms; 10-K tables beyond Target; Walmart's current terms wording; OSMF's collective-database guideline (page not found at the tried address).
