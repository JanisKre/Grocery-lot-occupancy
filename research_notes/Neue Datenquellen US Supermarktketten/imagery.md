# Aerial and satellite imagery sources for US grocery and big-box parking lots

State: 22 December 2026. Prices are list or "indicative" prices, before tax. "Own query" means a read-only metadata request made on that date; no imagery was downloaded. Licence remarks are a reading of the public text, not legal advice. Esri World Imagery/Wayback and Sentinel-1 are already in use and are not covered.

## Overview table (for the report writer)

Sources for each cell are in the sections below. "?" = not verified.

| Source | Resolution | US coverage | Archive / revisit | Date / hour given | Access | Price, minimum | Counting / publishing counts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| NAIP (update of known candidate) | 0.6 m standard, 0.3 m in part of the states | Conterminous US | 2010-2025 in STAC; each state every 2-3 years | Day yes; start/end time in seamline files | STAC, AWS (requester pays), ImageServer | Free | Public domain |
| State programmes: IN, KY, VT, MO, NC, NJ, NY, MA | Mostly 7.5-30 cm | One state each | Every 2-5 years | Varies; NC and MA have date layers | AWS buckets, STAC (IN, KY), ImageServer | Free | IN CC0; KY, VT public domain with attribution; MO CC BY 4.0; NC, NJ, NY, MA: no named open licence found |
| USGS HRO | 1 m or finer | Patchwork, many urban areas | 2000-2016 | ? | EarthExplorer | Free | Public download; ends before the study period |
| NOAA Emergency Response Imagery | 15-30 cm (Erin 2025) | Disaster areas only | Event-driven | Event dates; per tile ? | AWS, partly COG | Free | Open, "can be used as desired" |
| Vantor (Maxar) Open Data | Very high, varies | Disaster areas only | Event-driven | ? | AWS | Free | CC BY-NC 4.0 |
| OpenAerialMap | Varies, down to mm | Isolated spots | 2,154 images at 0.35 m or finer since 2017 in a US bounding box (own query) | Start and end timestamps | API | Free | CC BY 4.0 label; check upstream terms |
| Vantor archive | 15 / 30 / 50 cm | ? (global satellite) | ? | ? | SkyWatch, UP42 | $25 / $19 / $14 per km2, min 1 km2 (June 2026) | Training models barred; counting allowed; publishing depends on "Data Derivative" status |
| Airbus Pleiades Neo / Pleiades | 30 cm / 50 cm | ? (global satellite) | ? | ? | SkyWatch, UP42 | $22.50, min 5 km2 / $10, min 1 km2 (June 2026) | 2023 SPOT/Pleiades EULA allows ML and free distribution of derivative works |
| EagleView | 3-15 cm aerial | ? | ? | ? | SkyWatch | $50-70 per km2, min 0.1 km2 (June 2026) | ? |
| Vexcel | <10 to 15 cm aerial | ? | ? | ? | SkyWatch, UP42 | From $50 per km2 (generic aerial price), min 0.25 km2 | Internal use only; AI only in a private instance |
| Nearmap | 3-7 cm aerial | ? | ? | ? | SkyWatch, subscription | $67-107 per km2, min 1 km2 (June 2026) | Direct contract forbids ML and computer vision: unusable |
| BlackSky Gen-3 | 35 cm | ? | High revisit | ? | EOSDA, UP42 | $550 per archive scene (EOSDA list, undated) | Internal non-commercial use |
| BJ3B / SuperView NEO-1 (Chinese) | 30 cm | ? | ? | ? | EOSDA | $16, min 15 km2 / $20, min 25 km2 (undated) | ? |
| Planet SkySat | High (50 cm class not checked) | ? | ? | ? | SkyWatch, UP42 | Min 25 km2 | ?; outside detector range is likely |
| PlanetScope (update) | About 3 m | Global | Daily | Not re-checked | Planet account | Basic tier free, university only | Non-commercial; derived figures may be published |
| Umbra, Capella, ICEYE SAR | 25 cm to 1 m | On request | Umbra from 2023 | Not checked | SkyWatch, SkyFi, UP42; open data on AWS | Umbra 25 cm $190 per km2, min 25 km2 (June 2026) | Open samples CC BY 4.0 |

## Which public-domain or open sources have 0.35 m or finer dated US imagery?

### Takeaway
NAIP at 0.3 m is now real but patchy: at one city per state, 21 states had 0.3 m in 2023 and 14 in 2025, and none had it in two consecutive years. State programmes are finer (7.5-15 cm) with clear licences in Indiana, Kentucky, Vermont and Missouri, but return only every 2-5 years. Free sources therefore suit validation, lot outlines and long-gap comparisons, not a quarterly year-over-year series.

### Cited Findings

**NAIP (fact update)**
- Standard ground sampling distance was 1 or 2 m until 2017, then 0.6 m from 2018 with an option for 0.3 m; about half of the 2025 states were delivered at 0.3 m and half at 0.6 m; cycle of at most three years, generally every other year; public domain. — [data.gov NAIP record](https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery)
- Montana has full 2025 coverage at 30 cm — [Montana State Library](https://msl.mt.gov/geoinfo/Data/Aerial_Photos/NAIP_2025). Mississippi's 2025 county mosaics are 30 cm — [MARIS](https://maris.mississippi.edu/HTML/DATA/data_Aerial/NAIP/NAIP2025.html).
- The 2026 programme was contracted in May 2026 — [Hexagon award](https://www.highergov.com/contract/12FPC222A0003-12314426F0167/), [Surdex award](https://www.highergov.com/contract/12FPC222A0007-12314426F0176/). North Dakota apparently is not flown in 2026 — [ND GIS](https://www.gis.nd.gov/news/updated-dataset-2025-imagery-reminder-and-important-2026-imagery-news-march-31-2026).
- Own query, one point in or near a major city in each of the 48 conterminous states: 0.3 m tiles appear in
  - 2021: AL, LA, MS
  - 2022: OR
  - 2023 (21): AZ, AR, CO, CT, DE, FL, IL, IA, KS, LA, ME, MD, MA, MN, NH, NJ, ND, OH, OK, RI, VT
  - 2024: MO, NM
  - 2025 (14): AL, FL, GA, ID, KS, MS, MT, NE, NC, SC, SD, TN, VT, VA
  - Two 0.3 m years: AL, MS (2021 and 2025), LA (2021 and 2023), FL, KS, VT (2023 and 2025).
  - Only 0.6 m or coarser at the point: CA, IN, KY, MI, NV, NY, PA, TX, UT, WA, WV, WI, WY. — [Planetary Computer STAC, NAIP collection](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip)
- Planetary Computer's NAIP collection runs to the end of 2025 and lists resolutions of 0.3, 0.6 and 1 m. — [collection metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip)
- The AWS copy is requester-pays, "Public Domain with Attribution", and described as covering 2010 through 2023; imagery is flown leaf-on in the growing season. — [AWS registry entry](https://github.com/awslabs/open-data-registry/blob/main/datasets/naip.yaml)
- USDA seamline files carry start and end date-time of acquisition per polygon in local 24-hour time. — [California 2014 seamline metadata](https://gisarchive.cnra.ca.gov/iso/ImageryBaseMapsLandCover/NAIP/naip2014/NAIP_2014_DOQQ/Index/seamlines_ca06_2014.met); same fields in [Maryland's NAIP grid](https://mdgeodata.md.gov/imap/rest/services/Imagery/MD_NAIPImageryGrid/FeatureServer/1)
- The USGS NAIPPlus ImageServer has the fields acquisition_date, resolution_value and download_url; own query: 43,722 rasters at 0.3 m, dated October 2021 to October 2023, while 47,212 rasters have no date or resolution. — [USGS NAIPPlus](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)

**USGS High Resolution Orthoimagery**
- 1 m or finer, 2000 to 2016, from USGS contracts, partners and purchases; via EarthExplorer. — [USGS EROS](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-high-resolution-orthoimagery-hro)

**State programmes**

| State | Resolution | Years and cycle | Licence and access |
| --- | --- | --- | --- |
| Indiana | 6 inch in [2023](https://gis.iu.edu/s/isdp/item-set/71428); separate [2025 leaf-on set at 6 inch](https://aws.amazon.com/marketplace/pp/prodview-4usic7cn3z2tw) | From 2005; four-year cycle in three county groups | CC0; COG on AWS — [registry](https://github.com/awslabs/open-data-registry/blob/main/datasets/in-imagery.yaml) |
| Kentucky | 3-6 inch, leaf-off | 2010-2025; full cycle every 3-4 years | Public domain with attribution; COG and STAC API — [registry](https://registry.opendata.aws/kyfromabove/) |
| Vermont | 15-30 cm, leaf-off | About every other year | Public domain with attribution; COG on AWS — [registry](https://registry.opendata.aws/vt-opendata/) |
| Missouri | Not stated | Depends on funding | CC BY 4.0 — [registry](https://registry.opendata.aws/mo-gis-imagery/) |
| North Carolina | 6 inch | Four-year cycle, about a quarter of the state per year; current cycle 2024-2027 | Tiles and county mosaics; the streaming service is discouraged for pixel analysis — [service metadata](https://services.gis.nc.gov/secure/rest/services/Imagery/Orthoimagery_20242027/ImageServer/info/iteminfo). Flight-line and seam-line layers carry capture dates — [acquisition layers](https://services.gis.nc.gov/secure/rest/services/NC1Map_Ortho_Acquisition_Related/MapServer) |
| New York | [6 or 12 inch](https://orthos.its.ny.gov/arcgis/rest/services/wms/2025/MapServer) | 2001-2026, none in 2019; four- to five-year cycle | Download by county — [NYS GIS](https://gis.ny.gov/orthoimagery) |
| New Jersey | 1 foot in [2020](https://maps.nj.gov/arcgis/rest/services/Basemap/Orthos_Natural_2020_NJ_WM/MapServer); 2025 resolution not checked | 2020, 2025 | COG on AWS without an account — [NJGIN](https://www.nj.gov/njgin/edata/imagery/index.shtml); the registry gives only an "as is" disclaimer — [registry](https://registry.opendata.aws/nj-imagery/) |
| Massachusetts | 15 cm; Cape Cod 7.5 cm in 2025 | Spring 2019, 2021, 2023, 2025 | Free JPEG 2000 — [2025](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery), [index](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery-index); 2023 flown on 15 days between 21 Feb and 28 Apr — [2023](https://www.mass.gov/info-details/massgis-data-2023-aerial-imagery) |

- The mass.gov details come from search extracts; the pages refuse automated reading.
- Not open: Texas's statewide 6-inch service is licensed to subscribing Texas public bodies — [Texas Imagery Service](https://www.geographic.texas.gov/texas-imagery-service.html); Georgia's is "not in the public domain" — [Georgia GIO](https://gio.ga.gov/?p=2031).

**Event imagery and community imagery**
- NOAA: Hurricane Erin 2025 imagery has 15-30 cm resolution — [NOAA InPort](https://www.fisheries.noaa.gov/inport/item/77558). Licence: open to the public and "can be used as desired" — [registry](https://github.com/awslabs/open-data-registry/blob/main/datasets/noaa-eri.yaml).
- Vantor Open Data (formerly Maxar) is released only on disaster activation, CC BY-NC 4.0, as full-strip COGs. — [AWS registry](https://registry.opendata.aws/vantor-open-data/)
- OpenAerialMap: own query for a US bounding box, 0.35 m or finer, since 2017: 2,154 images. The box also catches Canadian imagery (188 from Parks Canada). Largest US groups: Civil Air Patrol (306) and City of Kokomo (162). — [OAM API](https://api.openaerialmap.org/meta?bbox=-125,24.5,-66.9,49&gsd_to=0.35&acquisition_from=2017-01-01). Contributions are licensed CC BY 4.0 — [OAM legal](https://openaerialmap.org/legal).

### Inferences
- No free source gives the same store in the same fiscal quarter one year apart at 0.35 m. NAIP and Massachusetts/Vermont come closest, at two-year spacing.
- Fixed flying seasons confound the comparison: NAIP is leaf-on, state flights are mostly leaf-off spring. Mixing them would compare different seasons.
- NAIP seamline times are the only free route found here to the hour of capture. The STAC times are day-level only: recent tiles all read 16:00 UTC and older ones 00:00.
- Best free use: ground truth for the detector (H0/V1), lot outlines, and a 2023/2025 check in FL, KS and VT.
- NOAA and Vantor event images show abnormal shopping days and should not enter the occupancy series.

### Gaps
- NAIP was checked at one point per state; mixed-resolution states (for example ND 2023, CA 2022) need a store-level query.
- No USDA list of 0.3 m states for 2026 was found. Hour of capture was confirmed in older seamline files, not in the 2025 release.
- Not researched to a result: CT, OH, VA, PA, FL and county programmes. Explicit licences for NC, NY, NJ and MA were not found.

## What do commercial archives cost for small areas, and can an individual buy?

### Takeaway
Small-area purchase has become cheap: SkyWatch lists Vantor 30 cm archive at $19 per km2 with a 1 km2 minimum (June 2026), so about $19 per store image. SkyFi is the only marketplace whose licence text was confirmed to cover a natural person.

### Cited Findings

**SkyWatch indicative archive prices, June 2026**

| Product | Resolution | $/km2 | Minimum km2 | Minimum per order (calculated) | Source |
| --- | --- | --- | --- | --- | --- |
| Vantor | 15 cm | 25.00 | 1 | $25 | [Vantor](https://skywatch.com/geospatial-data-providers/vantor/) |
| Vantor | 30 cm | 19.00 | 1 | $19 | same |
| Vantor | 50 cm | 14.00 | 1 | $14 | same |
| Pleiades Neo | 30 cm | 22.50 | 5 | $112.50 | [Airbus](https://skywatch.com/geospatial-data-providers/airbus/) |
| Pleiades | 50 cm | 10.00 | 1 | $10 | same |
| EagleView | 15 cm | 50.00 | 0.1 | $5 | [EagleView](https://skywatch.com/geospatial-data-providers/eagleview/) |
| EagleView HD | 3-8 cm | 70.00 | 0.1 | $7 | same |
| Nearmap | 7 cm | 107.00 | 1 | $107 | [Nearmap](https://skywatch.com/geospatial-data-providers/nearmap/) |
| Nearmap | 3 cm | 67.00 | 1 | $67 | same |

- The help centre confirms minimum billable areas of 1 km2 for Vantor and Pleiades, 5 km2 for Pleiades Neo, 0.25 km2 for Vexcel, 0.1 km2 for EagleView and 25 km2 for SkySat. — [SkyWatch help](https://intercom.help/skywatch-ab92e82e1a0a/en/articles/9151497-aoi-size-and-cost-requirements)
- Generic starting prices: 30-49 cm $19 and 50-99 cm $10 per km2; aerial $50-67 per km2. Provider and licence can change the price. — [SkyWatch data page](https://skywatch.com/data)
- **UP42**: prepaid credits, 100 credits = EUR 1, minimum purchase EUR 100, no subscription on the Professional plan; very high resolution archive from EUR 6.80 per km2, aerial from EUR 5 per km2. — [UP42 pricing](https://up42.com/pricing). Minimum areas: Vantor 1 km2, Vexcel 1 km2, Pleiades Neo 0.1-25 km2 by product type, Hexagon aerial North America 10 km2 (15 cm) or 17 km2 (30 cm), BlackSky by scene. — [UP42 minimum charges](https://docs.up42.com/data/catalog-min-charges)
- **SkyFi**: existing image from $15, new image from $200, aerial from $35, SAR from $450; no subscription or minimum spend. — [SkyFi pricing, undated, read 22 Dec 2026](https://www.skyfi.com/pricing). Its licence names a person acting in their own name as a possible end user. — [SkyFi EULA](https://skyfi.com/en/end-user-license-agreement)
- **EOSDA** list, undated, archive per km2: BJ3B 0.3 m $16 (min 15 km2), SuperView NEO-1 0.3 m $20 (min 25 km2), KOMPSAT-3A 0.4 m $16 (min 25 km2), Satellogic 0.7-0.8 m $4.50 (min 16 km2); BlackSky Gen-3 0.35 m $550 per scene. The document is marked "Proprietary and Confidential" although it is publicly posted. — [EOSDA price list](https://eos.com/wp-content/docs/high-resolution-imagery/EOSDA-High-Resolution-Imagery-Price-List-[EN].pdf)
- **Apollo Mapping** sends its price list on request by email. — [Apollo Mapping, May 2025](https://apollomapping.com/blog/get-your-updated-apollo-mapping-imagery-price-list)

### Inferences
- Budget example (calculated): 300 stores, one fiscal quarter in two years = 600 images. Vantor 30 cm: $11,400. Pleiades Neo: $67,500. EagleView 15 cm at its minimum: $3,000, if dates exist and the licence permits it. These are list prices and assume one usable image per store and date.
- Resolutions of 0.5 m (Pleiades, Vantor 50 cm) are cheaper but outside the detector's validated 0.35 m range.
- The 1 km2 minimum may also include a nearby store of another firm, which the scene-adjusted measure needs.
- Aerial providers fly on programme schedules, so a match to a drawn target date is unlikely. Satellite archives are the only candidates for a quarterly panel.

### Gaps
- **Decisive unknown: archive density at the actual stores.** No marketplace catalogue was searched, because that needs an account. Archive start dates, cloud cover and capture hour per scene are likewise unverified.
- SkyFi's 2025 price sheets are no longer online (404); its per-km2 rates and minimums are unverified.
- LandInfo's January 2026 price list refuses automated reading. Whether SkyWatch and UP42 accept private individuals is not stated on the pages read.
- Airbus OneAtlas, Vexcel, EagleView and Nearmap direct prices, and Planet SkySat/Pelican prices, were not found.

## What do licences say about derived products, analytics and publication?

### Takeaway
The Airbus-type licence and SkyFi's own licence are favourable to publishing counts. Vantor allows counting but has two traps: published counts may contain no image metadata, and a "Data Derivative" is free to publish only if the product specification says so. Nearmap is ruled out.

### Cited Findings
- **Vantor Internal Use License (form F10-01-2025)** — all from the [licence PDF](https://cdn.sanity.io/files/ava0h2e5/production/968c5e922eefe6c454a9a0cdf3378b71112a2ccf.pdf):
  - Section 1(b) allows extracting features by identification, measurement and analysis for internal use.
  - Data Derivatives may be used permanently for all purposes "if permitted in the applicable Product Specification".
  - A Data Derivative must contain no imagery data **or metadata** of the source and be irreversible; georeferenced vector data are excluded.
  - Section 5(e) prohibits training machine-learning software unless the order confirms it.
  - The licence runs one year unless agreed otherwise; at termination or expiry the product must be deleted, but Data Derivatives may be kept.
  - Attribution "Created using [Product] © [YEAR] Vantor" is required.
- **Airbus SPOT/Pleiades EULA 2023.1** (copy distributed by Planet) allows developing and training machine-learning algorithms; the end user owns derivative works and may freely distribute them. The end user can be a person. — [EULA PDF](https://assets.planet.com/docs/Geomatics_EULA_SPOT_PLEIADES_2023.1.pdf)
- **SkyFi EULA** allows creating and distributing derivative works, defined as containing no imagery data and being irreversible; it does not mention machine learning. — [SkyFi EULA](https://skyfi.com/en/end-user-license-agreement)
- **Nearmap MSA (February 2026)** prohibits using any machine-learning product or computer vision with the products (2.5(r)) and generating aggregated analysis (2.5(h)); output is for internal purposes. — [Nearmap MSA](https://a-us.storyblok.com/f/1018982/x/232ed0fe76/nearmap-msa-feb-2026.pdf)
- **Vexcel EULA (September 2025)**: internal business use; AI tools only in a private instance; derivatives are defined as results of analysing and extracting features. — [Vexcel EULA](https://vexceldata.com/eula/)
- **BlackSky**: base licence for internal non-commercial use; derived products as the order permits; attribution required. — [BlackSky usage rights](https://blacksky.com/product-services-usage-rights)

### Inferences
- Running a trained detector (inference) is not named in Vantor's ban, which covers training. Fine-tuning the detector on Vantor tiles would fall under it.
- The project publishes provenance with every count: capture date, source, resolution. Under Vantor's wording, a capture date could count as metadata, and store-level counts with coordinates could count as georeferenced vector data. Firm-quarter aggregates are the safer form. Get this confirmed in writing before buying.
- Marketplace purchases may bind the buyer to both the marketplace's and the provider's licence. The stricter one should be assumed.

### Gaps
- The Vantor "Product Specification" that decides about Data Derivatives was not found.
- SkyWatch's end-user terms and third-party licences are linked only inside its app. EagleView's licence was not found.
- The current Airbus licence for Pleiades Neo was not read; only the 2023 SPOT/Pleiades version was.

## Is commercial SAR (Umbra, Capella, ICEYE) of use for counting cars?

### Takeaway
Not for this study at present. Detection on satellite SAR is unreliable in the one relevant study found, and 25 cm data costs thousands of dollars per store image. The open data are samples, suitable only for a method test.

### Cited Findings
- A 2025 study with 23,644 labelled vehicles in Capella and ICEYE images (about 0.4-1 m) reports, for one YOLOv8 configuration, recall of 0.110 and F1 of 0.198, while its text claims a best F1 of 0.803; vehicle clusters often have indistinguishable signatures. On airborne SAR at 0.1-0.3 m, F1 was 0.958. — [PMC12749477](https://pmc.ncbi.nlm.nih.gov/articles/PMC12749477)
- Umbra tasking, June 2026: 25 cm $190, 35 cm $102.31, 50 cm $55.54, 1 m $39.46 per km2, minimum 25 km2; no archive price published. — [SkyWatch, Umbra](https://skywatch.com/geospatial-data-providers/umbra/)
- ICEYE US archive on SkyFi: example price $18 per km2, minimum 25 km2 (from a search extract). — [SkyFi help](https://skyfisupport.zendesk.com/hc/en-us/articles/43602515326996-How-to-Order-Archive-ICEYE-US-Data)
- Open data under CC BY 4.0: [Umbra](https://registry.opendata.aws/umbra-open-data/), [Capella](https://registry.opendata.aws/capella_opendata/), [ICEYE](https://sar.iceye.com/6.0.5/opendata/opendata/).

### Inferences
- One Umbra 25 cm scene at the minimum costs $4,750 (calculated).
- SAR could support an occupied-area measure rather than a count, but that duplicates what Sentinel-1 already gives free with a regular archive.

### Gaps
- No study was found that validates commercial SAR against ground counts on supermarket lots. Whether the open samples contain US retail lots was not checked.

## What is the status of Planet's education and research programme?

### Takeaway
The free tier is open, but only to people at accredited, degree-granting universities with a university email. A private, non-institutional project does not qualify, so the "free research tier" in SPECIFICATION.md section 8 is not available unless the owner is enrolled or employed at a university.

### Cited Findings
- Basic: free, 3,000 km2 per month of PlanetScope and RapidEye, with a 30-day delay. Research: $15,000 per year. Campus: $35,000 per year, including archived SkySat. Staff of non-profits, government and non-university institutes are not eligible for Basic. Non-commercial use; derived products may be published for illustration with attribution. — [Planet, read 22 Dec 2026](https://planet.com/markets/education-and-research/)
- Older Planet pages mention 5,000 km2 per month; the programme page's 3,000 km2 is treated as current. — [Planet community FAQ](https://community.planet.com/resources-89/science-programs-faq-education-and-research-e-r-programs-224)
- NASA's commercial data programme covers researchers whose work is funded by the US government (search extract). — [NASA Earthdata FAQ](https://forum.earthdata.nasa.gov/viewtopic.php?p=26120)

### Inferences
- NASA's programme is not a route for an unfunded private project either.

### Gaps
- Planet's price for a small commercial PlanetScope account was not found. Its support page refuses automated reading.

## What published work uses which imagery for retail parking lots?

### Takeaway
The key paper uses vendor counts from RS Metrics, not raw images, on a scale no individual can buy. It supports the idea that same-store year-over-year fill rate predicts same-store sales. Small academic projects with free imagery performed poorly.

### Cited Findings
- Katona, Painter, Patatoukas and Zeng (JFQA): 4.7 million daily observations at 67,078 stores of 44 retailers, 2011-2017; on average 58% of a retailer's stores covered; images taken from late morning to early afternoon; RS Metrics combines software counts with human checks; access costs hundreds of thousands of dollars per year. Walmart and Target are in the sample. — [JFQA paper](https://doi.org/10.1017/S0022109023001448)
- Same paper: one standard deviation more same-store fill-rate growth goes with 0.8 percentage points more same-store sales growth (650 firm-quarters, with firm and quarter effects). — [JFQA paper](https://doi.org/10.1017/S0022109023001448)
- Orbital Insight announced coverage of more than 100 chains and over 200,000 lots in 2017 and named DigitalGlobe, MDA and Airbus as imagery partners (search extract). — [Orbital Insight blog](https://medium.com/from-the-macroscope/expanding-our-u-s-retail-traffic-product-to-100-retailers-79afa0c1c6cb)
- University of South Florida thesis (2021): Maxar images of stores and restaurants around Tampa Bay from mid-2019, RetinaNet detector, aim is fill rates. — [USF](https://digitalcommons.usf.edu/etd/8792/)
- UCL/Sainsbury's dissertation (blog 2022): 110 images of 19 UK stores taken from Google Earth Engine; detections explained only 10.8% of observed vehicle counts. — [MRS](https://www.mrs.org.uk/blog/gkb/predicting-car-park-occupancy-rates-from-satellite-images-with-a-deep-learning-model)
- A 2023 retail study used free Google satellite images and reports a nonlinear link between parked cars and store performance (search extract). — [IJRDM](https://emerald.com/insight/content/doi/10.1108/IJRDM-02-2023-0073/full/html)

### Inferences
- Fixed late-morning passes are the norm in this literature, so a midday snapshot is an accepted limitation.

### Gaps
- The JFQA text read does not state the image resolution; the online supplement was not opened. The current status of RS Metrics and Orbital Insight was not verified.

## Ranked shortlist

### Takeaway
Ranked by usefulness for the study's year-over-year design, given licence, price and detector range.

### Cited Findings
- All facts used in this ranking are cited in the sections above.

### Inferences
1. **Vantor 30 cm archive via SkyWatch or UP42.** Best fit: inside the detector range, 1 km2 minimum, about $19 per store image. Conditions: written confirmation on publishing counts with capture dates, and a catalogue check of archive density at 20-30 sampled stores before any purchase.
2. **Airbus Pleiades Neo 30 cm.** Friendliest licence type found, but about $112.50 per image and the current licence is unread. Pleiades 50 cm is cheap but needs new detector validation.
3. **NAIP 0.3 m.** Free, public domain, dated, possibly with the hour. Use for validation, outlines and a two-year comparison in FL, KS and VT; not for the quarterly series.
4. **State orthophotos: Indiana, Kentucky, Vermont, Missouri first.** Clear licences and, apart from Missouri where it was not verified, sharp imagery. Use for detector validation and outlines. Massachusetts is attractive (15 cm every two years) once its terms are confirmed.
5. **EagleView via SkyWatch.** Potentially $5 per store image, but licence, dates and repeat frequency are unverified.
6. **PlanetScope.** Only with a university affiliation, and only as an occupied-share measure.

Not recommended: Nearmap (licence), commercial SAR (price, accuracy), NOAA and Vantor Open Data (disaster days), OpenAerialMap (isolated spots), USGS HRO (ends 2016), BlackSky (scene price, licence).

### Gaps
- No source found meets all three requirements of section 8 without an open point. The two cheapest next steps are a free catalogue search for sampled stores and a written licence question to Vantor or its reseller; both need the owner, since they require an account or contact.
