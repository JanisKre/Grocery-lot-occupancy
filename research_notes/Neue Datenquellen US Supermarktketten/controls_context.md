# Control, context and validation data, and labelled imagery for the US vehicle detector

State: 22 December 2026. How firmly each statement is backed:

- **[T]** tested on 22 Dec 2026 with a live, keyless query or directory listing (metadata or a few records only; no data set was downloaded).
- **[P]** the linked page or document was read.
- **[S]** read only as a search extract; the page was not opened or refused access. Re-read before relying on it.
- **[K]** general knowledge, no source checked.
- No mark: an inference, listed under "Inferences".

## 1. What matters first: which controls can change a result at all?

### Takeaway
The primary tests carry segment × calendar-quarter effects, so any national series (US CPI, US retail sales, US gasoline price) is absorbed by construction. Context data help only where they differ between stores or firms: local weather, state SNAP rules, outages, strikes, catchments. The largest gap in the study is not macro data but capture-day weather (section 4 has no weather term) and US vehicle labels (V1).

### Cited Findings
- P1 to P4 use segment × calendar-quarter effects, described as removing the segment's shared price inflation, the pandemic and the season's weather; section 4 adjusts fill for weekday, holiday window, source class and store only. — `research/SPECIFICATION.md`, sections 4 and 6 [P]
- V4 has no usable Wayback image at 117 King Soopers stores in either strike window. — `research/SPECIFICATION.md`, section 7 [P]
- The detector has not been measured on US store lots or on satellite images. — `docs/detection-benchmark.md` [P]

### Inferences
- The fixed effects remove only the *average* weather of a quarter. A regional chain (Weis, Ingles, Kroger's Colorado banners) differs from the national mean. The useful form is a **store-weighted exposure per firm-quarter**: join the 68,932 store points to a county, state or grid series, average by firm.
- National series keep three minor uses: description, specifications with calendar-quarter effects only, and a deflator for the average ticket.
- Weather can enter twice with different meanings: on the capture day it is measurement noise in the fill; over the quarter it is a real driver of sales. Optical images are taken under clear sky, so rain days are missing from the fill but present in the sales.
- The specification is a draft and not frozen: weather terms can still be fixed in advance. After freezing they would be an amendment.

### Gaps
- The size of the weather effect on this study's fill is unknown; no US counts exist yet.

## 2. Demand and prices

### Takeaway
Most useful: SNAP issuance (varies by state, day and month) and the Census state retail series (state × month). National CPI and MRTS are easy to get but add almost nothing to the primary tests. The autumn 2025 lapse left a permanent hole: there is no October 2025 CPI for most series, and it lies in the held-out period.

### Comparison

| Source | Content | Space / time | History | Lag | Access | Licence | Step improved |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Census MRTS / MARTS | Retail sales by industry, incl. grocery | US, monthly | from 1992 | advance about 2 weeks, full about 6 weeks | Excel file; API needs a key [T] | US government work [K] | Description only; absorbed in P1–P4 |
| Census MSRS (experimental) | Year-over-year % by state, 11 retail subsectors incl. NAICS 445, with standard errors | State, monthly | from Jan 2019 | about 3–4 months | CSV | no terms on page | Store-weighted demand per firm; external check of ΔFill by state |
| BLS CPI, average prices | Food at home; item prices | US, regions, 23 metro areas | decades [K] | about 2 weeks | API, keyless [T] | public domain [K] | Deflator for the average ticket |
| BEA real PCE and price parities by state | Price level, spending | State, yearly | not checked | about 12 months | web, API key [K] | public domain [K] | Hardly any: yearly |
| ERS Food-at-Home Monthly Area Prices | Unit values and indexes, 90 food groups | 15 areas, monthly | 2012–2018 | years | download | public; findings not to be attributed to Circana | None: ends in 2018 |
| ERS Food Price Outlook | Forecasts | US, monthly | – | monthly | web | public | None |
| FoodAPS | Household food purchases | One survey, 2012–13 | single wave | – | web, partly restricted [K] | – | Background only |
| SNAP issuance calendar | Days of month on which benefits are paid | State, day | current; past versions need archiving | none | FNS page (refused automated access) | US government work [K] | Capture-day control; V4 |
| SNAP participation and benefits | Persons, dollars | State monthly; county for Jan and July | state from 1969; county file from FY 1989 | months | FNS files | US government work [K] | Firm exposure to SNAP shocks |
| SNAP food-restriction waivers | Start date and banned items | State, day | 2026 onwards | none | FNS page | US government work [K] | Shock in the held-out period |
| EIA retail gasoline | Pump price | US, PADD, 9 states, 10 cities; weekly | full history as spreadsheet | 1 day | spreadsheet; API key [K] | public domain [K] | Trip cost, fuel queues; coarse |

### Cited Findings

**Continuity after the 2025 lapse and the cuts**
- The lapse ran from 1 October to 12 November 2025. — [BLS, CPS page](https://www.bls.gov/cps/methods/2025-federal-government-shutdown-impact-cps.htm) [S]
- BLS published no October 2025 index for most CPI series and will not collect it later. Survey prices were carried forward from September (from August for cities priced in even months). Collection resumed on 14 November. 2025 annual averages of the affected series use 11 months. — [BLS CPI FAQ](https://www.bls.gov/cpi/additional-resources/2025-federal-government-shutdown-impact-cpi-faq.htm) [P]
- Confirmed in the live API: food at home (CUUR0000SAF11) and the egg price (APU0000708111) show "-" for October 2025, footnote "Data unavailable due to the 2025 lapse in appropriations"; both run without a gap from November 2025 to November 2026. — [BLS API, food at home](https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SAF11?startyear=2025&endyear=2026), [BLS API, eggs](https://api.bls.gov/publicAPI/v2/timeseries/data/APU0000708111?startyear=2025&endyear=2026) [T]
- 12-month changes for October 2026 are therefore not published where the base is missing. — [BLS notice](https://www.bls.gov/cpi/notices/2026/12m-changes-202610.htm) [S]
- A second, short lapse in early 2026 moved the January CPI only from 11 to 13 February 2026. — [BLS revised dates](https://www.bls.gov/bls/2025-lapse-revised-release-dates.htm) [P]
- CPI collection was suspended in Lincoln, Provo and Buffalo in 2025; elsewhere about 15 % of the sample in the other 72 areas was suspended. — [BLS, collection reduction](https://www.bls.gov/cpi/notices/2025/more-information-collection-reduction.htm) [S]. Hiring restarted in November 2025; collection "is expected to resume", no dates by area (page of 22 October 2026). — [BLS update](https://www.bls.gov/cpi/notices/2026/data-collection-update.htm) [P]
- Census moved the February 2026 advance and January 2026 monthly retail reports from 16 March to 1 April 2026. — [Census retail](https://www.census.gov/retail/index.html) [S]. The schedule is regular again: November 2026 advance on 16 December 2026, October 2026 full report on the same day. — [Census schedule](https://census.gov/retail/release_schedule.html) [P]
- The MRTS annual revision is delayed by the move of the annual survey into the Annual Integrated Economic Survey. — [Census retail](https://www.census.gov/retail/index.html) [S]
- ERS did not release its Food Price Outlook estimates for October to December 2025 and resumed on 23 January 2026. — [ERS](https://www.ers.usda.gov/data-products/food-price-outlook) [S]

**Series**
- MRTS time series file last modified on 16 December 2026. — [Census file](https://www.census.gov/retail/mrts/www/mrtssales92-present.xlsx) [T, header only]
- A keyless query to the Census data API returned a "Missing Key" page. — [Census API](https://api.census.gov/data/timeseries/eits/mrts) [T]
- MSRS blends the retail survey with administrative and third-party data and gives year-over-year changes for total retail excluding nonstore and 11 subsectors by state from January 2019; July 2026 was released on 16 November 2026. — [Census MSRS](https://www.census.gov/retail/state_retail_sales.html) [T, page text]
- It is experimental, without sales levels and without geography below the state. — [MSRS FAQ](https://www.census.gov/retail/msrs_general_faqs.html) [P]. State series for NAICS 445 are on FRED. — [FRED example](https://fred.stlouisfed.org/series/MSRSFL445) [S]
- Food-at-Home Monthly Area Prices: 90 categories, 15 areas, 2012–2018, from Circana store scanner data; files last updated in 2024, no date for new years. — [ERS](https://www.ers.usda.gov/data-products/food-at-home-monthly-area-prices) [P]
- BEA published 2025 real consumption and price parities by state on 10 December 2026; next release 15 December 2027. — [BEA](https://bea.gov/news/2026/real-personal-consumption-expenditures-state-and-real-personal-income-state-2025) [S]
- EIA gasoline: US, PADDs, nine states (CA, CO, FL, MA, MN, NY, OH, TX, WA), ten cities; released 22 December 2026. — [EIA](https://www.eia.gov/petroleum/gasdiesel/) [P]

**SNAP**
- With transactions of more than 10,000 grocery stores, food sales rise in the week of issuance, more so in high-SNAP stores, and states' staggered schedules give the variation. — [Goldin, Homonoff and Meckel, NBER w28221](https://www.nber.org/papers/w28221) [S]; replication files: [openICPSR 134181](https://www.openicpsr.org/openicpsr/project/134181/view) [S]
- November 2025 benefits arrived at different times by state: full payments in California, Kansas, New Jersey, Pennsylvania and Washington began around 7 November — [NBC New York](https://www.nbcnewyork.com/news/national-international/snap-food-aid-some-states-limbo-court-battles/6416235/?amp=1) [S]; about two-thirds of states had paid partly or not at all when the lapse ended — [PBS/AP](https://www.pbs.org/newshour/nation/as-shutdown-ends-states-scramble-to-send-snap-benefits-to-millions) [S]; Utah by 15, Tennessee from 17, Virginia by 18 November — [Axios](https://www.axios.com/2025/11/14/government-shutdown-snap-benefits-november-payments) [S]
- One sample firm said its benefit-paid sales fell in November 2025 while store traffic stayed positive. — [Grocery Dive](https://www.grocerydive.com/news/grocery-outlet-sales-hit-snap-suspension/806935/) [S]. Figures left out on purpose, see section 8.
- State waivers banning soda, candy and similar from SNAP started through 2026 (for example Indiana 1 January, Idaho 15 February, Texas 1 April). Versions of the USDA page disagree on several states, and a court vacated one. — [USDA FNA](https://www.fna.usda.gov/snap/waivers/foodrestriction) [S]
- State SNAP tables reached April 2026; the county file covers January and July from FY 1989 to January 2025, not all states report by county. — [USDA FNA data](https://www.fna.usda.gov/pd/supplemental-nutrition-assistance-program-snap) [S]

### Inferences
- **SNAP issuance day** is a cheap, exogenous, store-level control: "days since the state's last issuance" at capture. It can move fill within a month, varies across states on one date, and has nothing to do with the detector. Useful in food retail, not in home improvement.
- **November 2025 is an attractive natural experiment with two limits**: it lies in the held-out period, and the one company statement suggests spending moved more than traffic, so fill might not respond.
- For year-over-year price growth, October 2025 *and* October 2026 are missing. Do not interpolate silently; use the quarter's remaining months and flag it.
- MSRS might serve as an outcome-free plausibility check: state means of ΔFill against state retail growth. It overlaps in part with the firms' own sales, so decide on it before the freeze.

### Gaps
- The FNS/FNA pages answered 403 to direct reading; no archive of past issuance calendars was verified.
- The Census notice for the retail reports that fell in October–November 2025 was not found. That October 2025 retail sales were eventually published is likely but unverified.
- MRTS licence wording, BEA history and EIA API terms were not checked.

## 3. Weather on the capture day and in the quarter

### Takeaway
GHCN-Daily (stations) and gridMET (4 km, CC0) are the best pair: free, complete for 2016–2026, no licence problem. SNODAS adds daily snow depth at 1 km. Open-Meteo is the most convenient, but its free tier is for non-commercial use.

### Comparison

| Source | Variables | Space / time | History | Lag | Access | Licence | Use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| NOAA GHCN-Daily | Rain, snowfall, **snow depth**, temperature | Stations, daily | decades | days | Keyless service [T]; bulk files | No restriction in the README; cite DOI | **First choice**, day and quarter |
| gridMET | Temperature, rain, wind, humidity, sun; no snow | 1/24° (about 4 km), daily | 1979 to yesterday | 1 day; last 60 days preliminary | NetCDF, OPeNDAP | **CC0** | **First choice** for exposure per firm |
| SNODAS | Snow depth, snow water | 1 km, daily | 30 Sep 2003 on | same day [T] | Files at NSIDC | not checked | Snow-on-lot flag |
| Daymet V4 R1 | Temperature, rain, snow water, sun | 1 km, daily | 1980 on | probably yearly | ORNL DAAC | not stated on page | Alternative for past years |
| PRISM | Temperature, rain | 4 km free, finer [K] | 1981 on daily [K] | days [K] | Web service | Free to copy and distribute with credit | Alternative |
| Open-Meteo archive | **Hourly**, many, snow depth from ERA5-Land | 9 km (from 2017), 11 or 25 km | 1940 on | 0–5 days | Keyless | CC BY 4.0; free API non-commercial, under 10,000 calls/day | Weather at the late-morning hour |
| NOAA Storm Events | Event type, place, damage | County/zone, event | 1950 on | about 3 months [K] | CSV | public domain [K] | Shock list |

### Cited Findings
- GHCN-Daily holds PRCP, SNOW, SNWD and TMAX; the README has no use restriction and asks for a citation. — [NOAA README](https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt) [P]
- A keyless query for Philadelphia airport, 25–27 January 2026, returned snowfall, snow depth, rain and temperature. — [NCEI service](https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=USW00013739&startDate=2026-01-25&endDate=2026-01-27&dataTypes=SNWD,SNOW,PRCP,TMAX&format=json) [T]
- The older Climate Data Online API still needs a token (5 requests/s, 10,000/day). — [NCEI CDO](https://www.ncei.noaa.gov/cdo-web/webservices/v2) [T, page text]. NOAA announced that daily summaries move from it to the new access service. — [NESDIS](https://www.nesdis.noaa.gov/node/151) [S]. Build on the new service.
- The data set was still being updated in autumn 2026 (version string of 4 October 2026). — [version file](https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-version.txt) [S]
- gridMET: resolution, 1979 to yesterday, preliminary 60 days, CC0. — [Climatology Lab](https://www.climatologylab.org/gridmet.html) [P]
- SNODAS: 1 km, daily, since 30 September 2003. — [NSIDC G02158](https://nsidc.org/data/g02158/versions/1) [S]; files up to 22 December 2026 are listed. — [archive](https://noaadata.apps.nsidc.org/NOAA/G02158/masked/2026/12_Dec/) [T]; support was reduced to a "Basic" level for lack of funds. — [NASA catalogue](https://data.nasa.gov/dataset/snow-data-assimilation-system-snodas-data-products-at-nsidc-version-1-345a0) [S]
- Daymet: 1 km, seven variables including snow water equivalent, 1980 on, "provisional and subject to revision". — [Daymet](https://daymet.ornl.gov/overview) [P]. A mirror ended at 30 December 2024. — [Earth Engine](https://developers.google.com/earth-engine/datasets/catalog/NASA_ORNL_DAYMET_V4) [S]
- PRISM data "may be freely reproduced and distributed" with name, URL and access date; PRISM keeps ownership. — [PRISM terms](https://prism.oregonstate.edu/terms/) [P]
- Open-Meteo: 9 km IFS from 2017, ERA5-Land from 1950, snow depth only from ERA5-Land, which it warns overestimates it. — [docs](https://open-meteo.com/en/docs/historical-weather-api) [P]. Free API: CC BY 4.0, non-commercial, limits per minute, hour and day; "Public research conducted at public institutions" qualifies, "Undisclosed research at commercial entities" does not. — [terms](https://open-meteo.com/en/terms) [T, page text]
- Storm Events files for 2026 were last rebuilt on 19 November 2026. — [NCEI directory](https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/) [T]
- Daily store-level sales react to precipitation, snow and cold, and later catch-up offsets only a small part. — [San Francisco Fed, WP 2022-02](https://www.frbsf.org/wp-content/uploads/wp2022-02.pdf) [S]
- A study of stores in Lower Bavaria finds that snowfall affects store traffic in food and fashion retail and rain affects traffic in food retail. — [IJRDM 2015](https://www.emerald.com/insight/content/doi/10.1108/IJRDM-07-2015-0101/full/html) [S]

### Inferences
- Precise uses: (1) extend the day adjustment by temperature, rain on the day and the two days before, and snow depth; (2) replace the by-eye snow check with a rule (snow depth above a fixed bound on the capture day or the day before), leaving a person to confirm; (3) firm-quarter exposure to rain, snow and cold as a named robustness check; (4) for Sentinel-1, wet or snow-covered asphalt changes backscatter **[K]**, so rain on the day belongs in that protocol first.
- Station snow depth is the check on SNODAS, not the reverse.
- The free Open-Meteo tier may or may not cover a private open-source project; as raw data are open elsewhere, the question can be avoided.

### Gaps
- Daymet's release month and login rule, SNODAS terms, and PRISM's current resolution were not confirmed.

## 4. Shocks for natural experiments (V4)

### Takeaway
The BLS list gives exact dates of all large grocery strikes and adds four usable events at sample firms to the two already in V4. EAGLE-I gives outages per county every 15 minutes through 2025. FEMA alone is too coarse to show a store was closed.

### Strikes at retailers since 2016 with at least 1,000 workers (complete BLS list as read)

| Period | Employer | Place | Workers | Sample firm |
| --- | --- | --- | --- | --- |
| 11–21 Apr 2019 | Stop & Shop | CT, RI, MA | 31,000 | no (Ahold Delhaize [K]) |
| 17 Dec 2021 | Fred Meyer | Oregon, 4 places | 7,000 | KR |
| 12–25 Jan 2022 | King Soopers | Denver | 8,000 | KR (in V4) |
| 28 Aug–3 Sep 2024 | Fred Meyer | Portland | 4,000 | KR |
| 18–20 Oct 2024 | CVS | Los Angeles area | 7,000 | CVS |
| 27 Nov 2024 | New Seasons Market | Portland | 1,000 | no |
| 6–17 Feb 2025 | King Soopers | Colorado | 10,000 | KR (in V4) |
| 20 Jun–5 Jul 2025 | Safeway / Albertsons | Colorado | 3,300 | ACI |

Source: [BLS monthly listing](https://www.bls.gov/web/wkstp/monthly-listing.htm) [P]. Left out: Hunts Point Produce Market (wholesale). BLS notes that the Safeway stoppage began on 15 June but met its criteria only from 20 June.

### Comparison

| Source | Space / time | History | Lag | Access | Licence | Use |
| --- | --- | --- | --- | --- | --- | --- |
| BLS work stoppages | Employer, state/city; day | 1993 on (list) | monthly, preliminary until February | Web, Excel | public domain [K] | Dates for V4 |
| Cornell/Illinois Labor Action Tracker | Address per location, any size; day | late 2020 on, best from 2021 | running | Map; spreadsheet by e-mail request | none stated | **Which stores** were struck; small strikes |
| OpenFEMA declarations | County; begin and end | 1953 on | 20-minute refresh | Keyless API [T] | Citation and fixed disclaimer | Pre-filter for closures |
| EAGLE-I | County; 15 minutes | Nov 2014 [K] to 2025 | about 2 months after year end | Files on Figshare/ORNL | **no licence shown** | Closures, storms, falsification |
| HURDAT2 | Track, 6-hourly [K] | 1851–2025 | months | Text file | public domain [K] | Wind distance per store |
| openFDA food recalls | Product, firm, distribution text | 2004 on [K] | weekly | Keyless API [T] | see openFDA terms | Little |

### Cited Findings
- FEMA fields include county code and begin and end of the incident; the newest record is a coastal storm in New Jersey declared on 2 December 2026 for events of 25–27 September. — [OpenFEMA](https://www.fema.gov/openfema-data-page/disaster-declarations-summaries-v2) [P], [API](https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries) [T]
- Users must cite the endpoint and access date and print the "not endorsed by FEMA" sentence. — [OpenFEMA terms](https://www.fema.gov/about/openfema/terms-conditions) [T, page text]
- EAGLE-I covered 3,044 of 3,226 counties by 2022, up from 2,152 in 2014. — [Scientific Data 2024](https://www.nature.com/articles/s41597-024-03095-5) [S]. Version 4 of 25 February 2026 has one file per year for 2014–2025 plus quality and coverage tables; the 2024 and 2025 files are about 1.4 GB each; the licence field is empty. — [Figshare record](https://api.figshare.com/v2/articles/24237376) [T]
- Labor Action Tracker: strikes from late 2020, most accurate from 2021; one entry per location with address; a spreadsheet is given on request by e-mail. — [Cornell ILR](https://www.ilr.cornell.edu/faculty-and-research/labor-action-tracker) [P]; English and Spanish sources only, not all locations found, map totals count locations and not strikes. — [methodology](https://striketracker.ilr.cornell.edu/methodology) [P]
- HURDAT2 covers 1851–2025. — [NHC](https://www.nhc.noaa.gov/data/) [T, page text]
- NOAA's billion-dollar disaster list ends with 2024; Climate Central continues it. — [NESDIS](https://www.nesdis.noaa.gov/news/billion-dollar-weather-and-climate-disasters) [S], [Fox Weather](https://www.foxweather.com/weather-news/noaa-billion-dollar-disaster-database-returns-climate-central) [S]
- The openFDA interface returned a food recall dated 16 December 2026; its distribution field is free text ("Distributed in OR and WA"). — [openFDA](https://api.fda.gov/food/enforcement.json?limit=1&sort=report_date:desc) [T]

### Inferences
- **V4 gains** the Fred Meyer strikes of 2021 and 2024, CVS 2024 and Safeway 2025. All are short or regional, so optical images will be rare. Safeway 2025 looks best: about two weeks, summer, two firms in one market, with King Soopers as the control. News reports say only some stores struck ([Denver Gazette](https://www.denvergazette.com/2025/06/15/safeway-workers-begin-striking-at-4-colorado-locations-8e97ff4c-a427-48a0-b1e7-81e7cb308a52) [S]), so a store list is essential. It is in the held-out period, but V4 uses no outcome data.
- Date conflict to settle: BLS ends the January 2022 strike on 25 January, the specification says "about ten days" from 12 January, which would be about 21 January.
- The strike's sign is not only negative: customers shift to competitors, so rival stores in the same scene are treated, not pure controls.
- EAGLE-I shows customers without power per county, not store closures; large stores often have generators [K]. A bound such as "over 50 % of customers out" gives candidate store-days. A strong use is a falsification test: fill at stores in blacked-out counties should fall or shift.
- Recalls hit products across all chains and hardly move a car park: leave out. Company closures (Big Lots, Rite Aid, At Home, J. C. Penney) matter for the panel: closed stores must leave on time. State WARN notices give dates by address [K, not researched].

### Gaps
- No public, dated list of store closures by hurricane was found. FEMA's list does not contain it.
- Sentinel-1 or Wayback coverage of the four new strike windows was not measured; the scripts in `research/validation/` could do so from metadata.

## 5. Socio-economic store catchments

### Takeaway
These data change slowly and are mostly absorbed by store effects and same-store differences. They serve sampling, representativeness and interactions, not the main regression.

| Source | Content | Resolution | Latest | Access | Use |
| --- | --- | --- | --- | --- | --- |
| ACS 5-year | Income, car ownership, SNAP share | Block group, yearly | 2020–2024, released 29 Jan 2026 | API key | Stratify the store draw; SNAP exposure |
| LEHD LODES 8 | Jobs by home and work place | Census block, yearly | 2024, released 5 Nov 2026 | Files, no key [K] | Worker parking; late-morning population |
| ERS Food Access Research Atlas | Low income, low supermarket access | Tract | 2019 | Download | Description |
| Census Building Permits | New homes authorised | County, place; monthly | running | Files | Growth near stores |

### Cited Findings
- ACS 2020–2024 was moved to 29 January 2026. — [Census ACS](https://www.census.gov/programs-surveys/acs/news/data-releases/2024/release.html) [S]. The 2021–2025 edition is expected in January 2027 rather than December 2026. — [Novogradac](https://www.novoco.com/news/census-bureau-announces-january-2027-release-of-2021-2025-acs-data) [S]
- LODES with 2024 data was released on 5 November 2026. — [Census CES](https://www.census.gov/programs-surveys/ces/news-and-updates/updates/11052026.html) [S]; version 8 uses 2020 blocks, with home, workplace and flow files. — [technical document](https://lehd.ces.census.gov/data/lodes/LODES8/LODESTechDoc8.4.pdf) [S]
- The Atlas' tract estimates rest on 2015–2019 data; ERS added map features in August 2026, a newer data year was not found. — [ERS history](https://www.ers.usda.gov/data-products/food-access-research-atlas/update-and-revision-history) [S], [ERS event](https://www.ers.usda.gov/newsroom/events/2026/08/20/data-training-webinar-updated-food-access-research-atlas) [S]
- Building permits: monthly at county and place level, not revised after first release; final yearly values in May. — [Census BPS](https://www.census.gov/construction/bps/schedule.html) [S], [methodology](https://www.census.gov/construction/bps/methodology.html) [S]

### Inferences
- Best use of ACS: SNAP share and car ownership around each store, giving exposure to the shocks of section 2 and showing where a car park is a poor measure of visits (few cars, dense cities).
- Building permits could explain ΔFill from local growth, but comparable sales contain that growth too, so controlling for it may remove signal. Use as description only.

### Gaps
- Licence wording for these Census products was not read; US government works are normally free of copyright [K].

## 6. Price and product data from chains

### Takeaway
Leave out. Kroger's API is the only official one identified; it shows current prices, not history, needs a registered account, and its terms could not be read. It answers no question of this study.

### Cited Findings
- Registered applications get the product catalogue and store directory of Kroger and its banners, with a limit of 10,000 product calls a day, according to third parties. — [API Evangelist](https://providers.apievangelist.com/providers/kroger/) [S], [Jentic](https://jentic.com/apis/kroger) [S]
- Kroger's API documentation and terms pages returned no text to an anonymous reader. — [developer.kroger.com](https://developer.kroger.com/terms) [P, empty]

### Inferences
- A price series could only start now, while the window ends on 30 September 2026. It would yield nothing for the confirmatory sample.
- Its one possible gain is an official list of Kroger-banner stores for checking OpenStreetMap; that belongs to the notes on store locations.

### Gaps
- Kroger's rules on storage, publication and analysis: not verified. Other chains' interfaces (Walmart, Target, Albertsons) were not researched; no claim is made about them.

## 7. Labelled overhead vehicle data for a US detector

### Takeaway
No set found is at once American, 0.1–0.5 m, oriented-box and clearly free for an openly published model. The nearest is UGRC/AGenDA (Utah, 12.5 cm, 37,779 vehicles), but it has centre points only and no stated licence. The sound route is to label own US tiles from public-domain imagery and use the public sets, at most, for testing.

### Comparison

| Set | Resolution | US share | Vehicles | Label | Licence | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **UGRC (AGenDA, ICCV 2025)** | 0.125 m aerial | 100 % (Utah) | 37,779 | Centre point, fixed 42.36 px box | **None stated**; source images public domain / CC BY 4.0 | **Best candidate** once the authors state a licence |
| COWC | 0.15 m aerial | 2 of 6 regions (Columbus, Utah) | 32,716 cars, 58,247 negatives | Centre point | AGPL-3.0 on the repository; for images unclear | Count test; AGPL needs care |
| xView | 0.3 m satellite (WorldView-3) | not stated | about 1 million objects, 60 classes; cars among the most frequent | Upright box | CC BY-NC-SA 4.0 by secondary sources; sign-up | Only satellite set with cars found; not for the open model |
| VEDAI | 0.125 m aerial [K]; 512 and 1024 px images | 100 % (Utah, 2012) | about 3,700 [K] | Oriented [K] | Research, **non-commercial** | Closest in form, not for the open model |
| DOTA | mixed | not stated | not on page | Oriented | **Academic only**, no commercial use | Already used through start weights |
| CARPK / PUCPR+ | drone at 40 m / 10th floor | none evident (PUCPR+ is Brazilian) | 89,777 / 16,456 | Upright box [K] | **Academic only**, form required | Unsuitable |
| SpaceNet | very high-resolution satellite | Atlanta, Las Vegas and others | **no vehicle labels** | Buildings, roads | CC BY-SA 4.0 | Images could be labelled; share-alike |
| RarePlanes | 0.3 m satellite | not checked | aircraft: 14,700 | Aircraft | CC BY-SA 4.0 | Unsuitable |
| ParkSeg12k | 0.3 m | 100 %, 45 cities | none: about 35,000 parking areas | Area mask | None stated; images from Google | For outlines, not counts; image source is a problem |

### Cited Findings
- UGRC: 40 tiles of 2 × 2 km at 12.5 cm; 26,001 / 9,878 / 1,900 vehicles in training, validation, test. — [paper](https://arxiv.org/html/2507.20976v1) [P]. The project page gives 12,900 for the test part, which does not fit the paper's total of 37,779. — [project page](https://humansensinglab.github.io/AGenDA) [P]
- UGRC is released as 112 × 112 px crops with small-vehicle centres and artificial fixed boxes; the repository has no licence. — [data README](https://github.com/humansensinglab/AGenDA/tree/main/Data) [T], [repository record](https://api.github.com/repos/humansensinglab/AGenDA) [T]
- Utah's 12.5 cm images are from spring 2012 (Wasatch Front). — [UGRC](https://gis.utah.gov/products/sgid/aerial-photography/high-resolution-orthophotography/) [T, page text]. UGRC called them public domain in 2012. — [blog](https://gis.utah.gov/blog/2012-11-09-2012-high-resolution-imagery/) [S]. Its general licence is CC BY 4.0 unless the metadata say otherwise; Google and Hexagon images are excluded. — [licence](https://gis.utah.gov/documentation/policy/license/) [S]
- COWC: 15 cm, six places, counts as above. — [LLNL](https://gdo152.llnl.gov/cowc/) [P]; repository licence AGPL-3.0. — [GitHub](https://github.com/LLNL/cowc) [T]
- xView: 0.3 m, 60 classes, about 1.0 million objects, sign-up with terms. — [xView](https://xviewdataset.org/) [P]; WorldView-3, upright boxes, several continents. — [paper](https://ar5iv.labs.arxiv.org/html/1802.07856) [P]; licence CC BY-NC-SA 4.0. — [Dataset Ninja](https://datasetninja.com/xview) [S], [Hugging Face copy](https://huggingface.co/datasets/CDAO/xview-subset-classification) [S]
- VEDAI: "for research, and non-commercial purposes only"; images derived from Utah's 2012 six-inch series. — [terms, PDF](https://downloads.greyc.fr/vedai/TermsandConditionsofUseVeDAI2014.pdf) [P]
- DOTA: "academic purposes only"; images from Google Earth, Chinese satellites and CycloMedia. — [DOTA](https://captain-whu.github.io/DOTA/dataset.html) [P]
- CARPK/PUCPR+: "academic research purpose only". — [project page](https://lafi.github.io/LPN/) [P]
- SpaceNet lists buildings and roads. — [SpaceNet](https://spacenet.ai/datasets/) [P]; CC BY-SA 4.0. — [IQT](https://www.iqt.org/library/spacenet-turns-four) [S]
- RarePlanes: 14,700 aircraft, 253 WorldView-3 scenes, CC BY-SA 4.0. — [AWS registry](https://registry.opendata.aws/rareplanes/) [S]
- ParkSeg12k: Google tiles plus NAIP near-infrared, 12,617 pairs. — [paper](https://arxiv.org/html/2412.13179v1) [P]; no licence in the repository. — [record](https://api.github.com/repos/UTEL-UIUC/ParkSeg12k) [T]
- The project already uses NAIP from The National Map as a public-domain source at 0.3 m and treats DOTA start weights as a stated grey area. — `training/licences.py` [P]

### Inferences
- **UGRC, VEDAI and the Utah part of COWC come from the same state programme** (UGRC and VEDAI both from 2012). They are not independent: do not train on one and test on another without checking overlap.
- Fixed boxes cannot train the oriented-box head directly. They do support a **count test**, which is what V1 needs: match detections to points at 12.5 cm, close to the model's 0.10 m. 112 px crops (14 m) are smaller than a window; the original tiles would be needed.
- Utah streets of 2012 are not store lots: good for checking whether the detector transfers to US vehicles (pickups), no replacement for V1 on store lots.
- For satellite scenes, xView is the only set found with 0.3 m cars. Even a pure test use falls under its non-commercial terms; whether that suits the project is for the owner to decide.
- Cleanest path: label NAIP 0.3 m and Utah 12.5 cm lots with the training studio, and publish these labels under an open licence. That also fills a gap others have.

### Gaps
- xView's primary licence text, its US share and its number of cars; the image licences within COWC; VEDAI's vehicle count and oriented format in a primary source.
- The search was not exhaustive: Roboflow, Hugging Face and state-level sets were not reviewed one by one. A Roboflow set "cars in parking lots" is marked CC BY 4.0 with unknown image origin ([Roboflow](https://universe.roboflow.com/roboflow-public/cars-in-parking-lots) [S]).

## 8. Ranked shortlist and what could not be verified

### Takeaway
Take four sources now, two on request, and leave the national macro series out of the primary tests.

### Ranking (judgement based on the findings above)

| Rank | Source | Concrete step | Effort | Obstacle |
| --- | --- | --- | --- | --- |
| 1 | GHCN-Daily, with gridMET | Weather term in the day adjustment; snow rule; quarterly exposure per firm | low | Decide before the freeze |
| 2 | Own labels on public-domain US images; UGRC as an extra count test | V1 and training | high | UGRC licence: ask the authors |
| 3 | BLS strike list, then Labor Action Tracker | V4: four further events, store lists | low | Tracker by e-mail request |
| 4 | SNAP issuance days and SNAP share by area | Capture-day control in food retail; November 2025 as an experiment | medium | Past calendars must be assembled; held-out period |
| 5 | EAGLE-I with OpenFEMA and HURDAT2 | V4: closures by storm; falsification | medium | No licence shown for EAGLE-I |
| 6 | Census MSRS | State demand per firm, plausibility of ΔFill | low | Experimental; from 2019 |
| 7 | SNODAS | Snow on the lot where stations are far | medium | Reduced support |
| 8 | ACS, LODES | Store sampling, interactions | low | Slow-moving |
| 9 | CPI food at home, gasoline | Deflator, description | low | October 2025 missing; absorbed in P1–P4 |
| – | Leave out | MRTS and BEA in primary tests, ERS area prices, FoodAPS, Food Price Outlook, recalls, Kroger prices, CARPK, RarePlanes | – | – |

### Inferences
- **Record in section 1 of the specification**: while researching SNAP, a search extract showed November 2025 sales figures of one sample firm (Grocery Outlet), which lie in the held-out period. The figures are not repeated here and nothing was chosen by them. The owner should decide whether to log this.
- Any source adopted needs its download date recorded, as `CLAUDE.md` requires; MSRS, MRTS, FEMA and gridMET (last 60 days) revise past values, so keep the version used.

### Gaps
Not verified, collected:
1. SNAP issuance calendar, waiver table and data tables at the source (403); archive of past calendars.
2. Licences: EAGLE-I (empty field), UGRC/AGenDA labels, COWC images, xView original terms, ParkSeg12k, Labor Action Tracker, SNODAS, Daymet.
3. Kroger API terms and price fields.
4. How Census handled the retail reports due in October–November 2025, and MRTS annual revision dates.
5. Store closures by hurricane: no public source found.
6. Image coverage of the additional strike windows.
7. End date of the January 2022 King Soopers strike (BLS: 25 January).
8. Everything marked [S] or [K].
