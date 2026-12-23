# UI system

The renderer is built from one set of components, so every page, dialog and
map card looks and behaves the same. Before adding UI, map each need to a
component below. A new building block is the exception and needs a reason.

## Pages

The app answers one question: are a retailer's parking lots fuller than a
year ago, and does its share then rise when it reports the quarter? Somebody
who has never heard of it must see within ten seconds what is compared with
what, and what to press next.

| Page     | Route       | What it shows                                                          |
| -------- | ----------- | ---------------------------------------------------------------------- |
| Result   | `/`         | The question for one chain, the answer, the newest quarter, the chart  |
| Stores   | `/stores`   | Every store as map or table; a chosen one from above, with every image |
| Settings | `/settings` | `?section=general`, `images`, `prices`, `ai` or `data`                 |

**Result** (`link/LinkPage`) gives the answer first and everything else on
request:

1. the question in one short line, with the chain beside it; the last entry
   of that list is "All chains";
2. the answer: a headline of a few words and one sentence
   (`prices/VerdictPanel`), or what stands in its way;
3. with an answer, the newest quarter that has both figures
   (`link/LatestQuarter`): how much fuller the lots were, and how the share
   did against the market. It names its date and says if the answer does not
   use it. Without an answer, three rows instead (`link/Steps`): count cars,
   compare with a year ago, add share prices. Each is ticked off or says what
   is missing, with the button for it;
4. fill and share price on one time axis; what it shows and over how many
   years is behind "Chart options";
5. "Details and calculation", closed at first: settings, export, statistics,
   what these quarters can show at all (`Reach`), what is left out and why
   (`link/useNextSteps`), held-out period, scatter, three folds, every
   quarter, sources. "See why" beside the answer opens it.

The three folds are closed until somebody asks: each step from the lot to the
share price (`outcomes/OutcomeLinks`), the cross-checks
(`prices/CrossChecks`) and the regions of the compared stores
(`prices/Regions`). The cross-checks are left out without an answer to check,
the regions while no store's state is known.

Cars that are counted but may not be used are named as such, with the main
reason, never as "not counted". If somebody changed how the figures are
worked out, one line under the answer says so and leads back to the default.

While no quarter has 30 stores the chart opens with **single images**: a dot
per usable image, at its fill less what is usual at that store
(`charts/ImageChart`). It says that it is not a result. How the figures are
worked out (window, images used, measure of fill, thin quarters) is behind
one button in the details (`prices/AnalysisControls`), since the page answers without it.

**Stores** (`stores/StoresPage`): a click on a store shows at once its lot from
above and the strip of all dated images (`stores/StoreView`). Neither needs an
outline or a count; dates that take longer follow. One line above the image
says what is open, with one button (`stores/StoreHint`). It covers every
state: not analysed, lot found but not counted, at work, waiting in a run,
failed with the reason, no lot on the map, assumed area, shared lot, offline.
The arrow keys step through the images. An open store has the page to itself;
"Back to all stores" leads to the map or table. The example has no real
places, so it opens with a store instead of an empty map.

**Chains** are managed in one dialog, reached from both pages
(`stores/ChainsDialog`): what is stored of each, and removing one with all its
stores after a question that names what is lost. Its share prices stay unless
the box is ticked, since every list uses them.

**Share prices** are loaded with one button for every chain that has none, and
the market (`prices/PriceImportDialog`, `lib/loadPrices`). Without a key the
dialog asks for one and then loads; a file is folded away below. A toast
follows the run on every page.

A chain-quarter and the details of a store open as dialogs over the page
(`prices/QuarterDialog`, `stores/StoreDialog`). `layout/AppDialogs` holds every
dialog that more than one page can open; `store/viewStore` says which one is
open.

**One action.** "Count cars" (`layout/AnalyseButton`) finds the lots, gets
the images, loads the detector the first time and counts, for the whole list.
"Add and count cars" starts it right after stores were added. While it runs, one
bar on every page says store, image and remaining time (`layout/StatusBars`);
stopping loses nothing, and a store counted half-way stays open
(`lib/useAnalyse`). What only a person can answer is one quiet line, not a
step that blocks.

While there is no answer, the first page has one main button at any time:
counting, then the first thing missing in the order of the three rows, then
"Add stores". Every other button there is `outline`. With an answer there is
no main button: nothing has to be done.

The header holds only the store list and the assistant, if one is set up.
Search is in the store list's menu and on ⌘K, the theme in the settings.

**Nothing is shown empty.** Either there is something to see, or one sentence
and one button. No axes without a point, no panel without data.

Without a store list, `common/StartScreen` asks the question, shows the four
steps as small pictures and offers the example first, then real stores, and a
trial with 30 Walmart stores as a link. The banner of the example leads to
real stores from every page.

Every page starts at its top. A setting never changes the chosen chain; a
setting that does not apply is disabled and says why.

## Components

Only shadcn/ui components from `desktop-app/src/renderer/src/components/ui/`
and lucide-react icons. No raw `<button>`, `<input>` (the hidden file input
of `common/FileDrop` aside), `<select>`, `<table>`, `<details>`, native date
fields, and no hand-made menus, chips, tabs or popovers.

| Need                                   | Component                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------- |
| Action                                 | `Button`; icon only: `HintButton` (tooltip and `aria-label`)                |
| Action that waits for the main process | `common/BusyButton`, or `lib/useBusy` for several buttons                   |
| One of 2 to 4 short options            | `ToggleGroup type="single" variant="outline"`                               |
| One of several described options       | `RadioGroup`; pictures in a row: `RadioGroupCard`                           |
| One of a longer list                   | `common/SelectField`                                                        |
| On or off, applied at once             | `Switch`                                                                    |
| Pick items in a list or form           | `Checkbox`                                                                  |
| Date                                   | `DatePicker` (ISO in and out)                                               |
| Views inside a page                    | `Tabs`                                                                      |
| Searchable list, switcher, suggestions | `Command` in a `Popover`; nothing but groups and items inside `CommandList` |
| Explanation on demand                  | `common/InfoButton` (the ⓘ)                                                 |
| Detail on demand                       | `common/Disclosure`, closed at first                                        |
| Ask before something irreversible      | `common/ConfirmDialog`                                                      |
| Ask for a name                         | `common/NameDialog`                                                         |
| A file from the user                   | `common/FileDrop`                                                           |
| Settings                               | `settings/SettingRow` (`SettingsSection`, `SettingRow`), `SecretField`      |
| Nothing here yet                       | `common/EmptyState` with the next step as its action                        |
| Lasting state or warning               | `Alert`                                                                     |
| Where figures come from                | `common/ProvenanceStrip`                                                    |
| Chart                                  | `charts/ChartFrame` around it, always                                       |

### Buttons

`default` is the main action, one per view; `outline` is secondary; `ghost`
and `link` are for toolbars and text; `destructive` deletes or overwrites.
Sizes come from `size` (`default`, `sm`, `xs`, `icon`, `icon-sm`, `icon-xs`,
`inline`), not from `className`. A disabled button says why in the text next
to it. `Button` is `type="button"`; the one that submits a form says
`type="submit"`.

### Explanations

The ⓘ next to a title holds the background: what it is, how it is
calculated, its limits. Under the title there is at most one short line. The
same explanation never appears twice on a page.

## Statements about figures

These rules keep the app from claiming more than the study can. The words
live in `lib/analysisText.ts` and the locale files; components do not write
sentences about results of their own.

- **The verdict comes from the main process** (`Estimate.verdict`): too few
  quarters, no clear link, or points to a link. No component derives one
  from `r`. The verdict stands first, in words. The coefficient never stands
  without its interval and the number of quarters; both are in the details.
- **Plain words in sentences**, technical terms behind the ⓘ: "share move
  around the report, minus the market", "stores compared with a year ago",
  "percentage points". No "CAR", "pairs" or "day 0" in what everyone reads.
- **A share move is given twice:** what the share did (`own`) and how it did
  against the market (`value`). The difference is never printed as the
  share's own move.
- **One number of quarters** (`Estimate.n`) everywhere. A quarter that is
  shown but not in the result says so, with the reason (`leftOut`).
- **Dates and counts of images** are those behind the figure
  (`pairImages`), never the bounds of the quarter.
- **The newest quarter** with enough stores stands under the answer: change,
  stores compared, share and market in a named window. It says that it is one
  quarter and, where so, that the answer does not use it. The full sentences
  are in the quarter's dialog.
- **All chains:** the text says that chains are compared within a calendar
  quarter and how many would show a link by chance alone.
- **Only the report window has a coefficient.** Run-up, drift and the
  quarter's own return show their values and say that they are not tested.
- **Not used:** "significant", p-values, forecasts, "buy", "sell", "signal"
  as a recommendation, a trend line in the scatter, red and green for
  returns, a ranking of chains by coefficient, a correlation of levels.
- **"Exploratory. Not investment advice."** is always visible under the
  answer, together with the state of the specification.
- **A missing value is an en dash with its reason**, never a zero and never
  just empty. It sorts last in both directions.
- **A share move is only called "minus the market" when it is**
  (`marketAdjusted`). Without a market series the label says "not
  market-adjusted".
- **Large moves** (above 25% in a day) are asked about one by one
  (`prices/PriceJumpsDialog`). Until confirmed as real they keep the share
  moves they touch out, and the page says how many quarters that costs. A
  move that contains a confirmed one is marked "large move confirmed by you"
  in table, tooltip and dialog; the dialog leads back to undo it
  (`lib/priceJumps.ts`). Of the held-out period only the number of large
  moves is told, never their days or sizes.
- **Changes** are in percentage points (pp), **levels** in percent of the
  capacity, and may exceed 100%. Values carry ± 1 standard error.
- **Thin quarters** (5 to 29 stores compared) are drawn hollow, in charts and
  with the same mark in tables, and are never in an estimate. They can be
  hidden. In what everyone reads they are "quarters with few stores".
  The minimum of 30 stores and the 30 m² per space are
  shown, not offered as settings.
- **Hindsight:** while images count that were published after the report, the
  verdict itself says "in hindsight" and in how many quarters the figures
  were known before; a badge repeats it. The quarter dialog says it per
  comparison and per image, the sources line gives the usual delay.
- **The measure of fill is named when it is not the default.** The default is
  fill as counted. Adjusted for the day, or against other chains' lots in the
  same image, the verdict says so in a sentence of its own (`verdictText`),
  and so do the quarter's dialog, the export and the picture's footer.
  Against the neighbors a level is a difference in points, never a "fill
  rate" in percent (`shownMetric`). Single images are always as counted.
- **What the quarters can show** is said without the result: the weakest link
  that would be found four times out of five, and how many quarters weaker
  ones take. Over several chains the text adds that it takes more.
- **A cross-check stands beside what to expect of it.** Fill a quarter later
  is not expected to show nothing: fill moves slowly, so it should be weaker
  than the answer. A check never replaces the verdict, and none is called
  passed or failed.
- **A quarter's change** has its 95% interval and the change under other
  weights in the quarter's dialog, not in the table.
- **"Known" names its day.** It depends on the window: before the report,
  or at the quarter's end for the run-up (`whenKnown`).
- **Expectations before effort:** adding stores says how many comparisons the
  free images are likely to give (`lib/imageryDensity.ts`, from
  `research/imagery_density/`), marked as an estimate, and how long counting
  takes, as a range of the test runs. A list with fewer stores of a chain than
  one quarter needs says so before the analysis. When not all chosen stores fit, it says
  how many each chain gets before anything is added, and offers the one chain
  that is likely to reach enough comparisons. A choice that
  will probably give no answer says so beside the button. No chain is ticked
  beforehand.
- **Whose lot it is comes before the count.** An outline from OpenStreetMap
  often covers a whole strip of shops. "Does this lot belong to this store
  alone?" is the first question beside the image with the outline
  (`stores/StoreLotPanel`); a shared lot is left out, or its
  own part drawn. A store whose lot the map speaks against
  (`lot.mayBeShared`) is left out until somebody answers; confirming the
  outline does not answer it. Every place that shows the store says so. Looking
  at the others is optional.
- **An assumed area is not a lot.** Where no parking area could be read, the
  app counts in the ground around the building (`lot.source` "estimated"). It
  is drawn dashed and shows vehicles only: no capacity, no fill, no part in
  any figure, until the lot is found or drawn. It cannot be confirmed: it is
  drawn anew or from its shape, and saving waits for a change.
- **No answer is not "there is none".** "The map knows no parking lot here"
  only where the map said so (`estimateReasonOf` "not-mapped"): drawing leads,
  "Ask the map again" is second. Where it did not answer, asking again leads.
  The same button stands where only the building outlines are missing
  (`StoreOccupancy.awaitsMap`): in the store view, in the table, and once for
  all of them on both pages. It starts the analysis with those stores.
- **An almost empty image** at either end of a series counts only once the
  user says that the store was there (`stores/SceneReviewForm`).
- **Counted, but not in the figures** is a state of its own: with the main
  reason, never "not counted yet". A store's own fill is then labeled as not
  in the chain's figures (`StoreOccupancy.leftOut`).
- **A job that failed at stores** names them and the reason ("Why?",
  `layout/JobFailures`); each name opens the store where it can be mended.
- **A job that stopped as a whole**, such as for want of the car detection,
  leaves a line under the header with the reason and what to do
  (`layout/StatusBars`, `FailedBar`) until the next one starts.
- **An image left out by the app** shows its reason, never the choice "use:
  yes". A store opens with the newest image that is used.
- **Held-out quarters** are withheld until the user confirms opening them.
  They have a mark of their own (a diamond) and never enter the coefficient.
- **Example data** is synthetic: a banner on every page, "Example data"
  across every chart and its picture, fictional names, no map underneath.
- **Limits next to figures:** detector not validated on US satellite images,
  not adjusted for weekday and holidays, own lot not confirmed. The first
  stays in sight on the closed details; the others are inside.
- **Exports** leave out images that are for the pilot only (Esri) unless the
  user includes them, and say how many were withheld. They hold the measure
  of fill the page shows and name it in a column; the request always carries
  it. Rows per store and per image are as counted, and the dialog says so. Tables never contain
  prices; backups and pictures of the price chart do, and the texts say so.

See [Share price](share-price.md) for how the figures are computed.

## Charts

- Two measures of different scale are two panels on one time axis, never two
  y-axes in one panel.
- `ChartFrame` gives each chart its title, unit, legend, the same figures as
  a table, a picture for export and the example's watermark. For the picture
  it marks its card (`PICTURE_ATTRIBUTE`); the main process pictures the card
  alone and prints below it what the `picture` prop says is shown. A table
  wider than the window gets the room it needs for its picture.
  Controls inside the card are hidden with `group-data-picture/card:hidden`;
  what a picture leaves out is said in it ("9 of 12 chains shown").
- Charts over quarters or images are focusable: the arrow keys, Home and End
  move between points, Enter opens the point, and `aria-valuetext` reads it
  out (`charts/use-point-cursor.ts`). The SVG itself is hidden from screen
  readers.
- A report without a close on its day has its mark at the time axis.
- Marks are the same everywhere (`charts/marks.tsx`, legend in
  `charts/MarkLegend.tsx`): filled circle, hollow for a thin quarter, diamond
  for the held-out period. A gap stays a gap; a line only connects
  neighbouring quarters.
- A colour class follows the rounded figure beside it (`lib/fillScale.ts`).
- Colours are tokens: `--chart-1` for occupancy, `--chart-2` for the share
  price, `--fill-1` to `--fill-4` for the fill of a lot (one hue; a fuller
  lot stands out more, in light and in dark). Colour is never the only cue.

## Saving and feedback

- A setting is saved when it is changed; no toast. Text fields have a "Save"
  button. An outline is saved with its own button.
- Explicit actions (import, export, delete) answer with one toast through
  `lib/notify`, which sets how long it stays. Only the message that stores
  were not added, because the same ones are there already, stays until it is
  closed: "Which ones?" names each with the store it was taken for.
- Errors from the main process become a sentence: pass the error to
  `notify.failed` or `errorReason()`, never `String(error)`. A new code in
  `shared/errors.ts` needs a text in all three languages.
- Keys are typed into `SecretField`, go to the main process and are never
  shown again.

## State

- Data belongs to the main process. `lib/useQuery` asks for it; the key
  names the question. `useWatchlistKey()` changes whenever stores, counts or
  prices changed.
- Stores are changed with patches (`updateStore`), never by sending a whole
  watchlist back.
- Long work runs as one job in the main process (`analyse`);
  `store/jobStore` follows it, so a page can be left at any time.
- Pages and dialogs are loaded on first use: Leaflet and the charts are not
  part of the start.

## Typography, colour, icons

- `text-xs`, `text-sm`, `text-base`; key figures `text-lg` or `text-xl`. No
  arbitrary sizes such as `text-[11px]`.
- Theme tokens only (`styles/theme.css`). Primary is teal, warnings amber.
- Numbers in columns use the class `tabular`.
- Icons are `size-4`, `size-3.5` in dense rows.

## Language

Every text exists in English, German and French
(`desktop-app/src/renderer/src/locales/`); a test checks that the files have
the same keys and placeholders. US spelling; German "du", French "vous".
Plurals use `_one` and `_other`. Numbers and dates go through
`lib/format.ts`; report times are given in Eastern time (ET). Sentences are
short: at most one idea, no filler.

| English         | German        | French               |
| --------------- | ------------- | -------------------- |
| Result          | Ergebnis      | Résultat             |
| Count cars      | Autos zählen  | Compter les voitures |
| Store list      | Liste         | Liste de magasins    |
| Store           | Filiale       | Magasin              |
| Chain           | Handelskette  | Enseigne             |
| Lot outline     | Umriss        | Contour              |
| Capacity        | Kapazität     | Capacité             |
| Fill rate       | Auslastung    | Taux d’occupation    |
| Change          | Veränderung   | Variation            |
| Report          | Bericht       | Rapport              |
| Held-out period | Prüfzeitraum  | Période réservée     |
| Example data    | Beispieldaten | Données d’exemple    |

## Checking a change

Look at it in English and German, light and dark, at 1280 × 800 and
1000 × 700, with the assistant open and closed, with the example, with
no watchlist, and with a few real stores in every state of `StoreHint`. `npm run lint` checks accessibility rules in the code;
see [Accessibility](accessibility.md) for the rest.
