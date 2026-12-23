# Financial outcomes of listed US retailers: sources for Y1 to Y4

Read on 22 December 2026 unless a line says otherwise. Outcomes as in `research/SPECIFICATION.md`, section 5: Y1 comparable transactions, Y2 comparable sales, Y3 revenue surprise, Y4 announcement return.

Marks: **[P]** page or document text read directly; **[A]** answer of an automated page reader on the named page, not re-read word for word; **[S]** only a search-result summary; **[K]** general knowledge, unverified. No sales, estimate or return figure of a sample firm is recorded here. Licence readings are plain-language readings, not legal advice.

## 1. SEC sources: which of Y1 to Y3, tagging, access rules

### Takeaway
EDGAR gives Y3 completely, free and republishable. Y1 and Y2 are not in the structured data as a rule: they sit in the text of the earnings release (exhibit 99.1), which is outside the XBRL requirement, so they need text extraction from the releases.

### Cited Findings
- `companyfacts`, `companyconcept` and `frames` need no key or login. Bulk file `companyfacts.zip` is rebuilt nightly at about 3:00 a.m. ET. [A] — [SEC, EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- These APIs contain only facts with **non-custom** tags that apply to the **entire filing entity**. A company-specific tag for comparable sales, or a US-segment value, would therefore be missing even if it had been tagged. [A] — [SEC, EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- `frames` returns one fact per firm, the most recently filed, for a period of 91 days ± 30, aligned to calendar quarters. [A] — [SEC, EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- The XBRL rule (17 CFR 232.405) limits the tagged file to financial statements, schedules and named Regulation S-K disclosures. MD&A is not on the list, and the only 8-K item named is 1.05, not 2.02 (earnings releases). A custom tag is allowed only where no standard tag fits. [A] — [17 CFR 232.405](https://www.law.cornell.edu/cfr/text/17/232.405)
- For an 8-K, the cover page is what must be in Inline XBRL (plus certain revised financial statements). [S] — [SEC, Inline XBRL](https://www.sec.gov/data-research/inline-xbrl)
- Financial Statement Data Sets: quarterly files, all numbers "as filed" from the **primary** statements of 10-K, 10-Q, 20-F and 40-F, submitted from 15 April 2009 on. The TAG table includes custom tags, flagged `custom = 1`. [P] — [SEC, data set description](https://www.sec.gov/files/financial-statement-data-sets.pdf)
- They run to September 2026 and were reprocessed in December 2024, which limited them to primary-statement figures and added a `segments` field. [A] — [SEC, Financial Statement Data Sets](https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets)
- The larger Financial Statement **and Notes** data sets also hold the text and detailed numbers of the notes. [S] — [SEC, Notes data sets](https://www.sec.gov/data-research/financial-statement-notes-data-sets)
- EDGAR full-text search covers filings since 2001 including all attachments and exhibits. No export function is described. [A] — [SEC, full-text search FAQ](https://www.sec.gov/edgar/search/efts-faq.html)
- Access: at most 10 requests per second. Scripts must declare a User-Agent; the SEC's sample has a company name and a contact e-mail. [A] — [SEC, webmaster FAQ](https://www.sec.gov/about/webmaster-frequently-asked-questions)
- Reuse: government-created content and EDGAR public filing content are "free to access and reuse". [A] — [SEC, webmaster FAQ](https://www.sec.gov/about/webmaster-frequently-asked-questions)

### Inferences

| Outcome | companyfacts / frames | Data sets | Exhibit 99.1 (text) |
| --- | --- | --- | --- |
| Y1 transactions | No | Not expected | **Yes**, for firms that state it |
| Y2 comparable sales | No | Not expected; a stray custom tag in the notes is possible | **Yes** |
| Y3 revenue surprise | **Yes** | **Yes**, incl. history before 2017 | Yes, as a cross-check |

- For Y3 use `companyfacts` or the data sets, not `frames`: `frames` keeps the latest filing, so it may show a restated value rather than the one first reported.
- Points to handle for Y3 [K]: fourth quarters must be derived as year less nine months; firms change their revenue tag over time (notably with the 2018 revenue standard); some firms report revenue including membership fees or credit income. Quarter length comes from the existing `fiscal_periods.csv`.
- Delisted firms remain on EDGAR: all eight are already in `research/outcomes/data/firms_edgar.csv`.
- Comparable-sales collection is finite: 1,504 item-2.02 filings are already indexed. A script can locate the sentence or table; a person confirms the number against the accession number. This matches the hand-collection rule of section 5.
- The owner has to run this client, because the SEC asks for a contact address.

### Gaps
- Whether any of the 38 firms ever used a custom tag for comparable sales was not tested. It would mean opening outcome data. The rule makes it unlikely to be systematic.
- Which firms state transactions in every release is still open (`disclosure.csv`: 1 verified, 6 "likely"; P1 needs 8). Not checked, to avoid reading outcomes.

## 2. Ready-made comparable-sales and traffic histories

### Takeaway
Such histories exist, but the established ones are institutional with no public price. Business Quant is the only self-service product found with a public price and KPI data; whether it covers comparable sales or traffic for these firms is unverified. Use one as a check, not as the source.

### Cited Findings
- **FactSet Fundamentals** is what the closest prior study used: Katona et al. took quarterly same-store sales from it, and returns from CRSP. [P] — [Katona et al., JFQA, online appendix](https://static.cambridge.org/content/id/urn%3Acambridge.org%3Aid%3Aarticle%3AS0022109023001448/resource/name/S0022109023001448sup001.pdf)
- **Business Quant**: "KPI & Operating Data" with 20+ years in Pro ($29/month, billed annually) and Max ($69/month, billed annually; adds the KPI API and transcripts). "Commercial redistribution" is an Enterprise feature ($249+/month). [P] — [Business Quant, pricing](https://businessquant.com/pricing)
- **FinancialFilings** sells "Retail Same-Store Sales & Traffic Splits": comparable-sales growth, traffic growth, ticket growth, digital contribution and a note on the comp basis; it states that delisted, bankrupt and acquired chains are included. No price or licence is shown; sample on request. [A] — [FinancialFilings](https://financialfilings.com/datasets/retail-same-store-sales/)
- **LSEG I/B/E/S KPI** includes same-store sales for retailers. [S] — [LSEG, I/B/E/S estimates](https://lseg.com/en/data-analytics/financial-data/company-data/ibes-estimates) KPI data are thinner and more broker-specific than EPS or revenue. [P] — [WRDS/LSEG webinar Q&A, September 2026](https://wrds-www.wharton.upenn.edu/documents/2250/IBES_Webinar_Brief_QA_Clean_Final.pdf)
- **Visible Alpha** (S&P Global) has KPI consensus including same-store sales, by API, feed, Snowflake or Capital IQ Pro. No public price. [S] — [S&P Global, Visible Alpha](https://www.spglobal.com/market-intelligence/en/solutions/visible-alpha)
- **CEIC** carries Johnson Redbook same-store series, by subscription; listings seen end in early 2025. [S] — [CEIC](https://www.ceicdata.com/en/united-states/johnson-redbook-samestore-sales-index-yoy-quarterly)
- A 2016 NYU Stern student paper built its own same-store sales data for about 50 retailers and related them to parking-lot counts: a precedent for own collection. [S] — [Tan, NYU Stern](https://www.stern.nyu.edu/sites/default/files/assets/documents/2016%20Tan%20Paper_1.pdf)

### Inferences
- Definitions differ by firm (fuel, online sales, 12 or 13 months, currency). A vendor's single column hides which one was taken; the release shows it.
- Values read from public filings can be published with the accession number. Values taken from a vendor would fall under that vendor's licence. That alone favours own extraction.

### Gaps
- Business Quant: retail KPI coverage, delisted firms and personal-use terms not found (its terms page returned 404).
- Prices for FactSet, LSEG, Visible Alpha, CEIC, FinancialFilings: quote only.

## 3. Share prices with dividends and delisted tickers

### Takeaway
**Sharadar, bought directly, fits best**: delisted stocks, prices adjusted for dividends and spin-offs, history from December 1997, $19 to $39 a month, and personal terms that name "returns" and "summary statistics" as derived works that may be kept and are not covered by the ban on publishing. **EODHD, which the app already uses, is a poor fit for a public study**: its help page says a personal plan does not automatically allow publishing even derived results. No source allows raw prices in a public repository.

### Cited Findings

| Source | History | Delisted | Dividend-adjusted | Price (USD unless noted) | Individual | Publish raw / derived |
| --- | --- | --- | --- | --- | --- | --- |
| **Sharadar** (direct) | From Dec 1997 [[docs]](https://sharadar.com/docs/stocks) [A] | Yes; vendor estimates 99 % free of survivorship bias [[FAQ]](https://sharadar.com/faqs) [A] | Yes: splits, cash dividends, spin-offs (`closeadj`) [[FAQ]](https://sharadar.com/faqs) [A] | Prices table: 5 years $9/month, 10 years $19/month or $199/year, full $39/month or $299/year [[subscribe]](https://www.sharadar.com/subscribe) [A] | Yes, natural persons only | Raw no / derived **yes** [[terms]](https://www.sharadar.com/terms) [P] |
| **EODHD** | 30+ years [[pricing]](https://eodhd.com/pricing) [A] | Yes; dividends and splits only if delisted after 2018 [[docs]](https://eodhd.com/financial-apis/delisted-stock-companies-data-2) [A] | `adjusted_close`; method for delisted names not explained [A] | €19.99/month or €199.90/year [[pricing]](https://eodhd.com/pricing) [A] | Yes | Raw no / derived **only after asking** [[help]](https://eodhd.com/help/personal-use) [P] |
| **Norgate** | Platinum from 1990, Diamond from 1950 [[packages]](https://norgatedata.com/stockmarketpackages.php) [A] | Yes, Platinum and Diamond only; page text dates its count to Sept 2022 [[content]](https://norgatedata.com/data-content-tables.php) [A] | Selectable adjustment [K]; dividend indicator documented [A] | Platinum $346.50 / 6 months, $630 / 12 months [[packages]](https://norgatedata.com/stockmarketpackages.php) [A] | Yes, non-commercial | Raw no / derived yes unless it is a market-data product; delete raw data when the subscription ends [[EULA]](https://norgatedata.com/subscribe/eula.php) [A] |
| **Tiingo** | 30+ years [[pricing]](https://www.tiingo.com/about/pricing) [A] | Only "reported yes" by a third party [[comparison]](https://businessquant.com/resources/eod-stock-data-apis) [A] | Yes, CRSP method, splits and dividends [[docs]](https://www.tiingo.com/documentation/end-of-day) [A] | Free (500 symbols/month); Power $30/month or $300/year [[pricing]](https://www.tiingo.com/about/pricing) [A] | Yes | Raw no; sharing data with others barred [[pricing]](https://www.tiingo.com/about/pricing) [A] / derived not stated |
| **Massive** (Polygon.io until 30 Oct 2025 [[blog]](https://massive.com/blog/polygon-is-now-massive) [S]) | 20+ years in Stocks Advanced [[pricing]](https://massive.com/pricing) [A] | Yes, kept as inactive [[help]](https://massive.com/knowledge-base/article/what-does-massive-do-with-delisted-tickers) [A] | Not confirmed; dividends would have to be applied by the user [K] | Stocks Advanced $199/month [[pricing]](https://massive.com/pricing) [A]; cheaper tiers not visible to the reader | Yes | Raw no / own analyses yes if they contain no data; delete within 30 days [[terms]](https://massive.com/legal/market-data-terms-of-service) [A] |
| **Alpha Vantage** | 25+ years [[docs]](https://www.alphavantage.co/documentation/) [A] | Delisted **list** available [A]; price history for them unverified | Yes, but the adjusted daily series is premium [A] | From $49.99/month; free tier 25 requests/day [[premium]](https://www.alphavantage.co/premium/) [A] | Yes, "personal, non-commercial" | Not addressed separately; uses beyond "private and individual" activity count as commercial [[terms]](https://www.alphavantage.co/terms_of_service/) [P] |
| **FMP** | By tier | Not confirmed | "Adjusted close" [[comparison]](https://businessquant.com/resources/eod-stock-data-apis) [A] | $29 / $69 / $139 a month; about $19 / $49 / $99 if billed annually [[pricing]](https://site.financialmodelingprep.com/api/pricing-md) [S] | Yes, personal plans | Display and redistribution appear to need another plan [S] |
| **Stooq** | Long [K] | Not found | Not confirmed | Free, but needs a key issued through a CAPTCHA; daily limit [[apis.io]](https://apis.io/providers/stooq/) [S] | Unclear | No terms found |
| **Yahoo Finance** | Long [K] | Poor for delisted names [K] | Yes [K] | Free on screen | Automated collection barred without permission | Barred without written permission [[terms]](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html) [A] |
| **CRSP** | Reference standard [K] | Yes, with delisting returns [K] | Yes [K] | Institutional; CRSP pointed individual investors to other services [[CRSP]](https://www.crsp.org/subscription-information/) [S]; the page now redirects to Morningstar | In practice no | Licence-bound |

- Sharadar terms, exact points [P]: the data, or derived data from which part of it can be reconstructed, may not be published; "returns, signals, scores, models, summary statistics" and similar works are not counted as the data if they cannot replace or reconstruct it. "Rebased, rescaled, reformatted" copies **remain** the data. Charts and excerpts may be shown in one's "own unpaid, non-commercial work" with attribution. Downloaded data must be deleted 30 days after the end unless an annual plan or 12 monthly periods were paid. — [Sharadar terms](https://www.sharadar.com/terms)
- The same terms bar professional and organisational purposes of any kind and name "publication" among them, and hosted AI services may only receive limited excerpts. [P] — [Sharadar terms](https://www.sharadar.com/terms)
- Recycled tickers: the active company keeps the ticker, the delisted one gets a number appended. [A] — [Sharadar, stocks table](https://sharadar.com/docs/stocks)
- EODHD, exact points [P]: private research is covered "as long as the data and results are not provided to anyone else"; on derived results, "publication is a different use case", contact sales. Published charts are not permitted. — [EODHD help, personal use](https://eodhd.com/help/personal-use) Data may be stored, also after cancelling. [A] — [EODHD help, storage](https://eodhd.com/help/storage)
- **Kenneth French data library** (planned market factor): use for summary statistics, charts and figures is allowed; "We do not allow redistribution of the data in any form, including in software that is distributed." [P] Daily factors are available; latest month shown is October 2026. [A] — [French data library](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html)

### Inferences
- **Answer to section 10, item 3:** raw prices may not be committed under any source checked with readable terms. Commit the script, retrieval date, file hash and only the three-day sum per firm-quarter. Do not commit a daily return series: it rebuilds the price path up to a scale, which Sharadar's terms treat as the data.
- The French factor file must not be committed or bundled with the app either. The script should fetch it at run time; the repository keeps date and hash.
- Sharadar's 10-year history bought now starts in about December 2016. That just covers the first announcements of the window and placebo 3; the full history avoids the edge and costs $100 more a year.
- One paid year of Sharadar ($199 to $299) allows the raw file to be kept for later replication. Norgate ($630 for 12 months) requires deletion.
- EODHD's dividend gap for firms delisted before 2018 should hardly matter: the eight delisted firms all announced results in 2019 or later (`announcements.csv`). The publishing limit is the real problem.
- The app stores its choice of EODHD with the reason that private storage is allowed (`desktop-app/src/main/services/prices/eodhd.ts`) and exports returns. By the wording above, publishing those exports needs EODHD's consent.
- Ticker reuse is a trap for this sample, e.g. BBBY and HOME [K]. Match by CIK, listing dates and company name, never by ticker alone.
- For a three-day window, dividends matter little, so split handling and correct delisted series weigh more. The +2 to +60 day window needs the dividend-adjusted series.

### Gaps
- No provider was tested for the eight delisted tickers. That needs an account.
- Tiingo's full terms (404), FMP's pages (403) and Stooq's terms were not readable.
- Sharadar's Nasdaq Data Link price and licence were not visible; the direct offer was used instead.

## 4. Analyst consensus

### Takeaway
No affordable source was found that documents point-in-time consensus. I/B/E/S and FactSet are the research standard but institutional. For an individual, Finnhub (from $75/month) and Alpha Vantage are the reachable options; neither page states when its historical values were recorded. Keeping consensus as a secondary outcome is right.

### Cited Findings
- **LSEG I/B/E/S**: US estimates since January 1976, analyst detail since 1983; the summary file is a monthly snapshot. [S] — [WRDS, I/B/E/S overview](https://wrds-www.wharton.upenn.edu/pages/grid-items/thomson-reuters-ibes-demo/) Even here, detail files do not always rebuild a formerly published consensus, because broker records can be withdrawn. [P] — [WRDS/LSEG webinar Q&A, September 2026](https://wrds-www.wharton.upenn.edu/documents/2250/IBES_Webinar_Brief_QA_Clean_Final.pdf)
- WRDS accounts are tied to a subscribing institution and approved locally. [S] — [WRDS, What is WRDS](https://wrds-www.wharton.upenn.edu/pages/about/what-wrds/)
- **Finnhub**: Estimate-1 $75/month per market, billed quarterly, 10 years of EPS and revenue estimates; Estimate-2 $200/month, billed annually, 20+ years. Both "Personal Use". The free plan has EPS surprises for 4 quarters only. [P] — [Finnhub estimates pricing](https://finnhub.io/pricing-stock-estimates), [Finnhub pricing](https://finnhub.io/pricing)
- **Alpha Vantage**: quarterly EPS with estimate and surprise; annual and quarterly EPS and revenue estimates with analyst count and revision history; not marked premium. [A] — [Alpha Vantage docs](https://www.alphavantage.co/documentation/)
- **Estimize** (crowd-sourced EPS and revenue): data from January 2011, over 2,800 US stocks, now distributed by ExtractAlpha. [A] — [QuantConnect docs](https://quantconnect.com/docs/v2/writing-algorithms/datasets/extractalpha/estimize) Also on WRDS. [S] — [WRDS, Estimize](https://wrds-www.wharton.upenn.edu/pages/about/data-vendors/vendor-partner-estimize) Last public price seen is from 2021 and outdated.
- **Zacks**: detail and summary history files offered through WRDS. [S] — [Zacks one-sheet](https://wrds-www.wharton.upenn.edu/documents/1174/Zacks-One-Sheet.pdf)
- **Business Quant**: analyst estimates limited to 20 quarters / 5 years. [P] — [pricing](https://businessquant.com/pricing) Too short for a window from 2017.

| Source | Point-in-time | Individual access |
| --- | --- | --- |
| I/B/E/S | Yes, monthly snapshots, with the caveat above | Institution only |
| FactSet, Visible Alpha | Not verified | Institutional sales, no public price |
| Estimize | Not stated | Price on request |
| Zacks | Not verified | Not found |
| Finnhub, Alpha Vantage, FMP | Not stated | Yes |

### Inferences
- If a cheap source is used, test it before the freeze on firms **outside** the sample: compare a few stored estimates with press coverage dated before the report.
- Y3 as specified (time-series model) needs no consensus and is fully reproducible from EDGAR.

### Gaps
- Coverage of delisted firms is not stated by Finnhub or Alpha Vantage.
- Whether FMP keeps past consensus unchanged could not be read (403).

## 5. Transcripts and monthly sales releases

### Takeaway
Costco is the only firm of the 38 confirmed to publish monthly sales in 2026. The project's own filing index shows no monthly pattern at any other firm. Transcripts can fill gaps for Y1 but are copyrighted, so only the extracted number should be recorded.

### Cited Findings
- **Costco**: monthly releases continue in 2026, with net sales and comparable sales, with and without fuel-price and currency effects. [S] — [Costco, March 2026 release](https://investor.costco.com/news/news-details/2026/Costco-Wholesale-Corporation-Reports-March-Sales-Results/default.aspx), [September 2026 release](https://www.morningstar.com/news/globe-newswire/9841552/costco-wholesale-corporation-reports-september-sales-results)
- The release texts seen show no traffic figure; older ones refer to a recorded message. [S] — [Costco, May 2024 release](https://investor.costco.com/news/news-details/2024/Costco-Wholesale-Corporation-Reports-May-Sales-Results/default.aspx) Trade press does report monthly traffic. — [Shelby Report, December 2026](https://theshelbyreport.com/2026/12/07/costco-november-comps-rise-9-7-percent-traffic-up-4-6-percent/) (already cited in the specification, not reopened)
- In September 2025 Costco replaced its e-commerce measure by "digitally-enabled" comparable sales, a break in that series. [S] — [Costco, September 2025 release](https://investor.costco.com/news/news-details/2025/Costco-Wholesale-Corporation-Reports-September-Sales-Results/default.aspx)
- Ended before the window: Walmart 2009 — [Chain Store Age](https://chainstoreage.com/news/wal-mart-end-monthly-sales-reports); Macy's from fiscal 2013 — [Chain Store Age](https://chainstoreage.com/news/macys-stops-reporting-monthly-results); Target from fiscal 2013 — [Chain Store Age](https://chainstoreage.com/news/target-stop-reporting-monthly-sales); Rite Aid with the February 2016 results — [Benzinga, copy of the release](https://www.benzinga.com/article/6797404). [S]
- Monthly reporters in 2019 were Costco, Buckle and Cato; the latter two are not in the sample. [S] — [Coresight, June 2019](https://coresight.com/research/june-2019-us-same-store-sales-costcos-comps-beat-consensus-buckles-mens-segment/)
- **Transcripts**: Alpha Vantage from 2010 Q1, not marked premium. [A] — [docs](https://www.alphavantage.co/documentation/) API Ninjas: 5 years on the Developer plan, from 2005 on higher plans. [S] — [API Ninjas](https://api-ninjas.com/apis/earningscalltranscript) Business Quant: in Max, $69/month. [P] — [pricing](https://businessquant.com/pricing) Finnhub: sold separately. [P] — [pricing](https://finnhub.io/pricing)

### Inferences
- `research/outcomes/data/announcements.csv` has about four item-2.02 filings per firm and year for all 38 firms, Costco included. So no firm furnished monthly sales under that item from 2016 on. Costco's monthly releases must be collected from its investor site or another 8-K item, not from the present index.
- A value found only in a call is weaker than one in the release: it is not "stated in every quarterly release" as Y1 requires. Mark its origin in a separate column.

### Gaps
- Walgreens and Ross still reported monthly around 2011 [S]; their end dates were not found. The filing index gives no sign of it from 2016, but releases outside item 2.02 cannot be excluded.
- Transcript coverage of the eight delisted firms and the terms for quoting are unverified.

## Ranked shortlist

| Rank | Source | For | Cost | In the public repository |
| --- | --- | --- | --- | --- |
| 1 | SEC exhibit 99.1, own extraction with a manual check | Y1, Y2 | Free, own time | Values with accession number: yes |
| 2 | SEC `companyfacts` / Financial Statement Data Sets | Y3 | Free | Yes |
| 3 | Sharadar Prices, direct, annual plan (full history $299, 10 years $199) | Y4, delisted firms | $199 to $299 once | Script, hash and three-day returns; no prices, no daily returns |
| 4 | Kenneth French daily factors, fetched at run time | Y4, market leg | Free | No factor file; results yes |
| 5 | Costco monthly releases | Secondary Y2 series | Free | Collected values with link: yes |
| 6 | Norgate Platinum | Fallback for rank 3 | $346.50 for 6 months | Derived only; delete raw data afterwards |
| 7 | Finnhub Estimate-1 | Optional consensus | $75/month, billed quarterly | Ask first; not shown to be point-in-time |
| 8 | Business Quant Pro or Max | Cross-check of ranks 1 and 2 | $29 or $69/month, billed annually | No, until terms are read |
| – | I/B/E/S, FactSet, CRSP | Best quality | Only through a university partner | Licence-bound |

Not recommended: Yahoo (automated collection barred), Stooq (no terms found), EODHD for published results unless it agrees in writing.

**Before paying:** ask Sharadar one question, whether a public, unpaid, single-person study may publish announcement returns per firm-quarter under the personal licence. The derived-works clause points to yes; the word "publication" in its list of prohibited professional uses is the reason to ask.

## What could not be verified

1. Price coverage of SFS, BIG, WBA, RAD, JCP, BBBY, HOME and MIK at any provider (needs an account).
2. Whether any sample firm ever tagged comparable sales with a custom XBRL tag.
3. The complete list of firms that state comparable transactions each quarter.
4. Full terms of Tiingo, FMP, Stooq and Business Quant; Tiingo's delisted coverage from its own pages.
5. Massive's cheaper stock tiers and whether its prices are adjusted for dividends.
6. Current prices of FactSet, LSEG, Visible Alpha, Zacks, Estimize, CRSP/WRDS and FinancialFilings.
7. Whether Finnhub, Alpha Vantage or FMP store consensus as it stood before each report.
8. When Walgreens and Ross ended monthly reporting.
9. Items marked [A] or [S] were not re-read word for word; check them at the source before they enter the specification.

**Exposure note for section 1 of the specification:** search summaries unavoidably displayed a few recent comparable-sales figures of Costco (monthly releases of January and September 2026) and one old monthly figure of Walgreens (apparently 2012). They were not recorded or used. No price, return or estimate of a sample firm was looked at.
