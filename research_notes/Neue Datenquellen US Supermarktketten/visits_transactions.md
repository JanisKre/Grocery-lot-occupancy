# Visits, mobility, road traffic and consumer transactions for US grocery and big-box chains

State: 22 December 2026. Pages were read on that day unless a date is given. "Snippet" = seen only in a search summary, not opened. "Vendor claim" = self-reported, not independently checked. Specification sections refer to `research/SPECIFICATION.md`.

**Published version, 23 December 2026:** visit, card-spend and sales figures of single chains from 2024 to 2026 were taken out. Placer.ai's terms require consent before its data are passed on, and most of the figures lie in the held-out period of the study. The sources stay linked.

## Overview: comparison table

### Takeaway
No store-level visits or transaction panel was found that a person without an institution can demonstrably license with publication rights. Advan via Dewey, the route named in the specification, is closed to this project on three separate grounds. What remains is free chain-level figures (company-reported traffic, Placer.ai articles) and public road counts.

### Cited Findings

| Source | Measures | Level | Period, frequency | Access and price | Individual without a university? | Publishing derived results |
| --- | --- | --- | --- | --- | --- | --- |
| Advan Weekly Patterns Plus via Dewey | Device visits, visitors, dwell time, scaled to population | Store (POI) | Weekly; start stated as 2017, 2018 or 2019 (conflict, see below) | [$3,600 a year Researcher; $99 for 30 days without downloads](https://www.deweydata.io/pricing) | **No** ([terms 2.2](https://www.deweydata.io/terms-and-conditions)) | Summary insights only; **no published comparison with other data** (same terms) |
| pass_by, Veraset, SafeGraph, Consumer Edge via Dewey | Visits; places; card spend | Varies | Not checked | Same Dewey plans; [partner list](https://guides.lib.uw.edu/research/data/dewey) | **No** | Dewey terms plus [partner terms](https://www.deweydata.io/data-partner-terms) |
| Placer.ai paid | Device visits, modelled | Property and chain | [History reprocessed from 1 Jan 2017](https://connect.placer.ai/use-cases/introducing-placer-data-version-2-0) | [Quote only](https://placer.ai/pricing) | Researchers may ask sales; no stated rule for individuals | Only as the contract allows |
| Placer.ai free tools | Same | Chain, some properties | [Most recent calendar month only in the free version](https://www.placer.ai/company/privacy-faq) | Free, account | Yes | [Internal use only; display needs consent](https://www.placer.ai/terms-of-service) |
| Placer.ai "Anchor" articles | Year-over-year visits, some same-store | Chain and banner | Irregular, roughly quarterly | Free to read | Yes, by reading | Same terms of service; ask first |
| Advan "Insights" posts | Observed traffic, commentary | Chain, selective | Irregular | Free to read | Yes, by reading | Not checked |
| Foursquare | Panel visits | Category or chain reports | Occasional | Free reports; data by contract | Reports only | Not checked |
| Facteus on AWS Data Exchange | Card spend, cards, transactions | Merchant or ticker | [From 2012](https://aws.amazon.com/marketplace/pp/prodview-cv4avoqxh3dka) | $0 evaluation, text says 60 days | Not verified | Not verified |
| Earnest Dash (Consumer Edge) | Card spend | Categories, one company in the free tier | [From 2016](https://dash.earnestanalytics.com/consumer/signup) | Free tier with company email | Doubtful | Not verified |
| Bloomberg Second Measure | Card spend | Company | Not checked | Terminal or Data License, [no public price](https://www.g2.com/products/bloomberg-second-measure/pricing) | Not in practice (inference) | Not verified |
| NielsenIQ via Kilts | Scanner and household panel | Store or household | Not checked | [$3,000 to $10,000](https://www.chicagobooth.edu/research/kilts/research-data/nielseniq/pricing) | **No** | Academic only |
| Numerator via Kilts | Receipt panel | Household | From 2017, annual updates | University of Chicago only | **No** | Restricted |
| Google popular times | Relative busyness | Store | Rolling, no history | No route found in the terms read | Manual viewing only | Bulk use barred |
| FHWA TMAS and state counters | Vehicles per hour | Road station | Hourly, years | Free, public domain (federal) | **Yes** | Free (federal) |

### Inferences
- The binding constraint is eligibility and publication rights, not price.

### Gaps
- Direct commercial licences (Advan, pass_by, Veraset, Unacast, Foursquare) publish no prices that I found. Asking would need a contact form, which was out of scope.

## Foot traffic: which sources survive, and which publish free chain-level numbers?

### Takeaway
Advan, Placer.ai, pass_by, SafeGraph and Foursquare all show activity in 2026, but Dewey's current terms exclude this project. Placer.ai is the only source found that regularly publishes chain-level year-over-year visits for free, and its terms still call for consent before the numbers are reproduced.

### Cited Findings

**Dewey: facts to update in the specification (section 7 V3, section 10 item 4)**
- Prices: Free $0 (catalogue, samples), Evaluate $99 for 30 days without downloads, Researcher $3,600 per year with downloads, Institutional by quote; "exclusively negotiated for academic research" — [Dewey pricing](https://www.deweydata.io/pricing)
- Eligibility: the customer warrants being "an active academic researcher or enrolled student at an accredited university or other non-profit research institution", or such an institution — [Dewey terms 2.2, version 19 February 2026, page updated 17 September 2026](https://www.deweydata.io/terms-and-conditions)
- Authors must state their affiliation with the licensed institution in publications — [terms 3.3](https://www.deweydata.io/terms-and-conditions)
- Collaborators may be from another institution but must be active academic researchers and co-author with the account holder — [definitions and 2.5](https://www.deweydata.io/terms-and-conditions)
- **Benchmarking clause:** other data may be used to "evaluate, compare, benchmark or verify" the licensed data internally, "but shall not publish or otherwise publicly share the results" — [terms, section 3](https://www.deweydata.io/terms-and-conditions). MIT states the same rule — [MIT guide](https://libguides.mit.edu/deweydata)
- Only summary insights may be published; no licensed data in replication packages; destroy data at the end of the term, with an exception of up to two years for work already submitted — [terms 3.2, 9.5, 9.6](https://www.deweydata.io/terms-and-conditions)
- Advan's own rider: no use "for purposes of investing in financial instruments or in connection with any other financial service or use". SafeGraph has the same rider — [partner terms](https://www.deweydata.io/data-partner-terms)
- Limits apply to feeding the data to third-party AI services — [terms 3.6](https://www.deweydata.io/terms-and-conditions)

**Advan**
- Took over the SafeGraph Patterns business in 2023; now sells Patterns Plus, scaled to population with its own geofences — [Dewey on Advan](https://www.deweydata.io/data-partners/advan)
- Start of Weekly Patterns Plus conflicts: January 2017 — [Dewey](https://www.deweydata.io/data-partners/advan); 1 January 2018 for the weekly file, while other passages of the same document say 2019 — [Advan dictionary](https://docs.advanresearch.com/advan_data_dictionaries.md); "back to 2019" — [Advan product page](https://advanresearch.com/products/patternsplus). The specification says "2019 onwards".
- History is recomputed ("backfilled") when places are added, typically monthly, and can be restated — [Advan dictionary](https://docs.advanresearch.com/advan_data_dictionaries.md)
- Free posts give selected figures, for example observed traffic of the Kroger banner (9 September 2026), with the warning that traffic runs slightly above transactions because of curbside pickup and third-party delivery — [Advan](https://advanresearch.com/insights/previewing-krogers-fq2-results)
- One post sets Costco's observed traffic per store in February 2026 beside the company's own figure — [Advan](https://advanresearch.com/insights/quarterly-results-from-costco-and-kroger-new-ish-ceos-but-no-new-strategies)

**Placer.ai**
- Free tools listed: Chain Analysis, Industry Trends, Points of Interest, Placer 100, Embeddable Widgets; academic and non-profit requests go through sales or "Data for Good" — [pricing page](https://placer.ai/pricing)
- Kroger, third quarter 2026 (1 December 2026): portfolio, per-location and same-store visits by banner — [Placer.ai](https://www.placer.ai/anchor/articles/kroger-holds-steady-in-q3-2026-as-key-banners-pull-ahead); repeated by [Supermarket News](https://www.supermarketnews.com/grocery-trends-data/kroger-store-visits-hold-steady-despite-closures-economic-pressures)
- Kroger, second quarter 2026: total and per-location visits — [Placer.ai, 8 September 2026](https://www.placer.ai/anchor/articles/kroger-extends-its-traffic-winning-streak-in-q2-2026)
- Second quarter 2026: visits of Costco, Walmart, Target, BJ's and Sam's Club — [Placer.ai, 14 August 2026](https://www.placer.ai/anchor/articles/what-q2-2026-visit-trends-reveal-about-superstores-and-wholesale-clubs)
- Albertsons, third quarter 2024: visits — [Placer.ai, 7 October 2024](https://www.placer.ai/anchor/articles/albertsons-q3-check-in)
- Not every article has numbers: the May 2026 Walmart and Target article gives no chain percentages in its text — [Placer.ai](https://www.placer.ai/anchor/articles/walmart-holds-its-ground-as-target-finds-its-footing)
- Terms: "You shall not distribute, sublicense, display, or otherwise provide to third parties any data provided by Placer"; "solely for your internal business purposes"; Placer "may consent" to display of a minimal amount with attribution. "Services" includes the website — [terms 3.1, last updated 27 December 2022](https://www.placer.ai/terms-of-service)
- robots.txt allows named search and AI agents and blocks all others — [robots.txt](https://www.placer.ai/robots.txt)
- Data version 2.0 counts visits from one minute and reprocessed history to 1 January 2017 — [Placer.ai](https://connect.placer.ai/use-cases/introducing-placer-data-version-2-0). Correlations "consistently" above 90 % with ground truth are a vendor claim — [snippet, Placer.ai](https://connect.placer.ai/use-cases/location-data-at-placer-ai)

**Others**
- pass_by: offered through Dewey. Vendor claims differ: over 94 % correlation with ground truth on [its site](https://passby.com/foot-traffic), 88 % monthly on [Datarade](https://datarade.ai/data-providers/passby/profile) (both snippets). Licence by quote.
- SafeGraph: public access to its mobility data was ended — [arXiv 2506.13985, snippet](https://arxiv.org/html/2506.13985v2). It still documents Spend, sold through sales only — [snippet, SafeGraph](https://docs.safegraph.com/docs/safegraph-shop)
- Foursquare: published a Black Friday visit report on 16 December 2026 — [snippet, Foursquare](https://foursquare.com/resources/reports-and-insights/)
- Veraset is still on Dewey's partner list — [partner terms](https://www.deweydata.io/data-partner-terms). Unacast still advertises foot-traffic data — [snippet, Unacast](https://www.unacast.com/products/foot-traffic-data)

**Panel bias**
- A peer-reviewed audit of SafeGraph (now Advan) Patterns finds that bias must be judged by scale and time — [PLOS ONE 2024, snippet](https://pmc.ncbi.nlm.nih.gov/articles/PMC10798630). An audit cited there found older and non-white voters under-represented at North Carolina polling places (2018).

### Inferences
- **V3 as written cannot run on Dewey data for this project**: the owner is not eligible, the result (fill against visits) is plausibly a comparison that may not be published, and the project's return test touches Advan's ban on investing or financial use. An academic co-author would solve only the first point; the other two need written permission from Dewey and Advan.
- The visits pre-test (visits against comparable sales) is less clearly a benchmark, but it needs the same eligibility and a written answer on "financial use".
- Placer.ai articles could give a hand-collected chain-by-quarter table. It would be selective (Placer chooses chains and quarters), mix total, per-location and same-store visits, and mix data versions. It suits a plausibility check, not a confirmatory test.
- Collect such figures by reading and typing, with URL and date, not by a scraper. Ask Placer for consent before committing a table to the public repository.
- Total visits include store openings; only same-store or per-location figures come near ΔFill or Y1.

### Gaps
- Whether Dewey would accept an independent researcher by exception: not stated.
- The free Chain Analysis tool sits behind a sign-up, so its period and export options were not seen.
- How many chain-quarters Placer.ai has published since 2017 was not counted.
- Corporate status and FTC history of Unacast and Veraset: not verified.

## Transaction and basket panels: access and price for non-institutions?

### Takeaway
None was shown to be usable by an individual with publication rights. The one lead worth a closer look is Facteus's free evaluation files on AWS Data Exchange, whose licence was not read.

### Cited Findings
- Facteus "US Consumer Payments Summary": 1,600 merchants and 450 tickers, about 20 million active cards a month, history from 2012, point-in-time. Price $0; the text calls it an evaluation set "free of charge to evaluate for 60 days" while the pricing box says free subscriptions have no end date — [AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-cv4avoqxh3dka)
- A second Facteus file, "Summary Backtest", a historical sample at merchant level, is also $0 — [AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-hwpp34o4hek5c)
- Consumer Edge bought Earnest Analytics in April 2025 — [snippet, Facteus, a competitor](https://facteus.com/consumer-edge-alternative)
- Earnest Dash free tier: category trends, ticket and transaction trends from 2016, and sales growth for one "recent company of interest"; company charts need a sales call; the form asks for a company email — [Earnest sign-up page](https://dash.earnestanalytics.com/consumer/signup)
- Consumer Edge is also a Dewey partner; its rider allows publishing only "de minimis amounts" plus summary insights — [partner terms](https://www.deweydata.io/data-partner-terms)
- Bloomberg Second Measure: feeds the Terminal function ALTD and Bloomberg Data License; consumer panel of over 20 million — [snippet, Bloomberg](https://www.bloomberg.com/company/press/bloomberg-introduces-alternative-data-entitlements-on-the-terminal-for-increased-alpha-discovery/)
- NielsenIQ via Kilts: individual subscription $3,000, $5,000 or $7,000 for one, two or three datasets over three years, for one tenured or tenure-track professor; institutional $4,000 to $10,000 for one year — [Kilts pricing](https://www.chicagobooth.edu/research/kilts/research-data/nielseniq/pricing). Eligible are tenured or tenure-track faculty, PhD students and postdocs; consulting use is prohibited — [Kilts policies](https://www.chicagobooth.edu/research/kilts/research-data/nielseniq/policies)
- Numerator via Kilts: University of Chicago researchers only; data from 2017 — [Kilts](https://www.chicagobooth.edu/research/kilts/research-data/numerator)
- Numerator figures reach the press free, for example Walmart's share of grocery spending in the 12 months to September 2026 — [snippet, Supermarket News](https://www.supermarketnews.com/grocery-trends-data/kroger-is-ready-to-take-the-no-2-spot-in-grocery-market-share)
- Purdue ran a free dashboard "Trends in Grocery Sales" on Facteus card data, but the centre operated only from January 2022 to May 2026 — [snippet, Purdue](https://ag.purdue.edu/cfdas/about/about-the-center/)

### Inferences
- Kilts data could not replace a comparable-sales outcome for named chains even with access; to my knowledge retailers are masked there (from memory, not verified).
- Card panels measure sales, so they would serve as an earlier Y2, not as a test of whether the lot count is right.

### Gaps
- The data subscription agreement of the two Facteus files: who may subscribe, which merchants and years they contain, and whether results may be published. Reading further needs an AWS account.
- YipitData and Circana: no public price or access rule for individuals found.

## Google popular times and similar live-busyness data: what do the terms allow?

### Takeaway
Not usable as a dataset. The curve is relative, has no history, and Google's terms bar the bulk collection a study would need.

### Cited Findings
- Popular times are an average "over the last few months", shown relative to the store's own weekly peak; live data are shown against the usual level; the source is opted-in Location History users — [Google help](https://support.google.com/business/answer/6263531)
- Maps users may not "mass download or create bulk feeds of the content" — [Google Maps terms](https://www.google.com/help/terms_maps/)
- Google's general terms name automated access against robots.txt instructions as abuse — [Google terms](https://policies.google.com/terms)
- Platform customers "will not export, extract, or otherwise scrape Google Maps Content for use outside the Services" — [Google Maps Platform terms](https://cloud.google.com/maps-platform/terms)

### Inferences
- Scaling to the store's own peak removes the level and growth that ΔFill measures, so even a licensed copy could not test year-over-year change. It could only inform the hour-of-day profile.
- Third-party scrapers that resell this data do not cure the terms problem.

### Gaps
- That the Places API has no popular-times field is my recollection; the field list was not checked. No similar live-busyness source with open terms was found.

## Free road-traffic data near stores: control or validation?

### Takeaway
Hourly counts are free and suit a control for area-wide traffic. They cannot validate store visits, because counters stand on roads, not at store entrances.

### Cited Findings
- FHWA collects hourly continuous counts from the states each month; a volume record holds one day with all 24 hours — [snippet, data.gov](https://catalog.data.gov/dataset/travel-monitoring-analysis-system-volume)
- Size: about 5,000 continuous locations in the monthly trends report — [snippet, FHWA](https://www.fhwa.dot.gov/policyinformation/travel_monitoring/tvt.cfm); over 7,000 permanent sites in the station file — [snippet, data.gov](https://catalog.data.gov/dataset/travel-monitoring-analysis-system-stations1)
- Licence public domain; the counts are "unweighted raw"; stated time coverage 2015 to 2023 — [US DOT metadata](https://data.transportation.gov/api/views/metadata/v1/katt-tac5). The file page is [FHWA TMAS data](https://www.fhwa.dot.gov/policyinformation/tables/tmasdata/), which did not answer on 22 December 2026.
- New York publishes hourly continuous volumes by region and year — [snippet, NYSDOT](https://dot.ny.gov/document/continuous-data)
- Minnesota publishes hourly volumes by year for 2017 to 2024; 2025 is temporarily unavailable — [MnDOT](https://www.dot.state.mn.us/traffic/data/reports-hrvol-atr.html)
- Maine lists hourly data from 2008 at 91 sites — [snippet, MaineDOT](https://www.maine.gov/dot/publications/traffic-engineering/yearly-traffic-counts)
- California PeMS needs a free account, approved within one to two business days — [snippet, Caltrans](https://dot.ca.gov/programs/traffic-operations/mpr/pems-source)

### Inferences
- Use as a control: change in traffic at the nearest counter, same hour and weekday, beside ΔFill. It could also correct for the capture hour where that is known.
- Use as a further placebo: road traffic should not explain a chain's results once area effects are removed.
- With 5,000 to 7,000 stations against 68,932 stores, and counters often on major highways, few stores will have a relevant one. Matching station coordinates to the store file is a free first check.

### Gaps
- The latest year on the FHWA page (2024, 2025 or 2026) could not be confirmed.
- No published study was found that validates store visits against road counters. Texas, Georgia and Ohio portals were not verified.

## How well do visits or card data predict grocers' comparable sales?

### Takeaway
Good evidence exists for retailers as a group, mostly on revenue. No independent study was found that isolates grocers or comparable sales.

### Cited Findings
- Froot, Kang, Ozik and Sadka: a within-quarter measure built from about 50 million mobile devices and other sources is "powerful in explaining quarterly sales growth, revenue surprises, and earnings surprises", with average excess announcement returns of 3.4 % — [NBER 22366](https://www.nber.org/papers/w22366); published in the Journal of Financial Economics 125(1), 2017 — [RePEc, snippet](https://ideas.repec.org/p/nbr/nberwo/22366.html)
- A 2015 draft of that paper reports an R² of 39 % for revenue growth on the foot-traffic index; the published value was not seen — [AEA draft, snippet](https://topcat.aeaweb.org/conference/2017/preliminary/paper/4rD8G3aZ)
- Blankespoor, Hendricks, Piotroski and Synn (2022): quarterly card-based revenue correlates 0.78 with reported revenue for retail firms, 2012 to early 2016 — [Review of Accounting Studies, snippet](https://link.springer.com/article/10.1007/s11142-022-09703-2)
- MIT model on card data for 34 retailers, 2015 to 2018, beat analysts' sales forecasts — [MIT News, snippet](https://news.mit.edu/2019/model-beats-wall-street-forecasts-business-sales-1219)
- Vendor figures: SafeGraph Spend against company reports about 0.7 to 0.9 for Target, McDonald's and Chipotle, 2020 to 2021 — [snippet, SafeGraph](https://safegraph.com/blog/validating-spend-data-for-brands-against-company-reporting). Advan on Walmart: only 55 % over eight quarters, against 96 % for Sprouts — [snippet, Advan](https://www.advanresearch.com/author/thomas-paulson)
- Visits and spending diverge. For the first quarter of 2026 the growth of visits (Placer.ai) and of card transactions and spend (Facteus) differs at Walmart and Target — [Retail Dive, sponsored by Facteus, 14 September 2026](https://www.retaildive.com/spons/retail-foot-traffic-doesnt-equal-sales/829880/)
- Target, second quarter 2026: Placer.ai shows its visits beside company-reported traffic — [Placer.ai](https://www.placer.ai/anchor/articles/what-q2-2026-visit-trends-reveal-about-superstores-and-wholesale-clubs)

### Inferences
- The step from visits to transactions looks weakest at Walmart, the largest firm, which fits online growth (specification, section 9).
- A null pre-test on a visits panel would therefore not prove that the lot is uninformative; it may reflect the e-commerce share.

### Gaps
- No independent validation of Advan, SafeGraph or Placer.ai visits against grocers' own transaction counts was found.

## Ranked shortlist, and what could not be verified

### Takeaway
Use company-reported traffic as the anchor, add public road counts as a control, treat Placer.ai articles as a side check after asking for consent, and stop planning on Dewey unless an academic partner and written permissions appear.

### Cited Findings
1. **Company-reported comparable traffic (Y1)**: free, primary, publishable. Already in the specification; it can also stand in for a panel at chain level. Example: Target's traffic — [quoted by Placer.ai](https://www.placer.ai/anchor/articles/what-q2-2026-visit-trends-reveal-about-superstores-and-wholesale-clubs)
2. **FHWA TMAS and state hourly counters**: free, public domain, a control or placebo — [US DOT metadata](https://data.transportation.gov/api/views/metadata/v1/katt-tac5)
3. **Placer.ai articles**: free chain and banner figures; hand-collected, consent first — [terms](https://www.placer.ai/terms-of-service)
4. **Facteus free files on AWS**: read the licence before subscribing — [AWS](https://aws.amazon.com/marketplace/pp/prodview-cv4avoqxh3dka)
5. **Advan via an academic co-author**: the best content fit at store level, but only with written permission on benchmarking and financial use — [Dewey terms](https://www.deweydata.io/terms-and-conditions)
6. **Not suitable**: Google popular times, Kilts NielsenIQ, Numerator, Bloomberg Second Measure (reasons above).

### Inferences
- Reusing Y1 to validate the measurement would conflict with "run before outcomes are loaded" (section 7). It would need a set of firms or quarters kept out of the tests, fixed before the freeze.
- Suggested corrections to the specification: Advan's start year is contradictory across sources; "needs a Dewey subscription" should read "not open to the owner without an academic affiliation"; add the benchmarking and financial-use clauses.

### Gaps
- Not verified: direct prices of Advan, pass_by, Veraset, Unacast, Foursquare and Bloomberg; the Facteus licence on AWS; the content behind Placer.ai's free sign-up; the latest TMAS year; the terms of use of Advan's posts; YipitData and Circana access.
- Items marked "snippet" should be opened before they are cited in the final report.
- Method note: several public pages, including Placer.ai's, were fetched with a command-line client before Placer's robots.txt had been read; it blocks unnamed agents. No sign-up, form or dataset download was made.
