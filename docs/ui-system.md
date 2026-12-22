# UI system

The renderer is built from one set of components, so every page, dialog and
map card looks and behaves the same. Before adding UI, map each need to a
component below. A new building block is the exception and needs a reason.

## Pages

| Page           | Route          | Question it answers                                                     |
| -------------- | -------------- | ----------------------------------------------------------------------- |
| Map            | `/`            | Where are the stores, and how full was each lot in its latest image?    |
| Occupancy      | `/occupancy`   | How did fill change per chain and quarter, and what is still uncounted? |
| Lots vs. price | `/share-price` | Does the change in fill go together with the reaction to the report?    |
| Settings       | `/settings`    | `?section=general`, `images`, `prices`, `ai` or `data`                  |

A store and a chain-quarter open as dialogs over the page
(`stores/StoreDialog`, `prices/QuarterDialog`), so the way back is always
one step. `layout/AppDialogs` holds every dialog that more than one page can
open; `store/viewStore` says which one is open.

Every state has a view of its own: no watchlist (`common/StartScreen`), what
is missing up to a first result (`layout/Checklist`), detector missing and
running jobs (`layout/StatusBars`), held-out quarters withheld, and the
synthetic example. A chain without a result names the real obstacle and the
button that leads on (`prices/NextSteps`, from `ChainRow.limits`); what is
there, such as the price line, stays visible. A job that failed stays at its
step of the checklist with "Try again".

Every page starts at its top. On Lots vs. price at 1280 × 800 the verdict and
both panels with their time axis fit without scrolling: one row of controls,
one card with the result, then the chart. A setting never changes the chosen
chain; a setting that does not apply is disabled and says why.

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
| One of several described options       | `RadioGroup`                                                                |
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
  without its interval and the number of quarters.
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
- **The newest quarter** has two short lines under the verdict: lots, share
  and market in a named window, then the stores and capture dates. The full
  sentences are in the quarter's dialog.
- **All chains:** the text says that chains are compared within a calendar
  quarter and how many would show a link by chance alone.
- **Only the report window has a coefficient.** Run-up, drift and the
  quarter's own return show their values and say that they are not tested.
- **Not used:** "significant", p-values, forecasts, "buy", "sell", "signal"
  as a recommendation, a trend line in the scatter, red and green for
  returns, a ranking of chains by coefficient, a correlation of levels.
- **"Exploratory. Not investment advice."** is always visible on the page
  Lots vs. price, together with the state of the specification.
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
- **Thin quarters** (5 to 29 stores compared) appear only on request, never
  in an estimate, and hollow: in charts and, with the same mark, in tables.
  The minimum of 30 stores and the 30 m² per space are
  shown, not offered as settings.
- **Hindsight:** while images count that were published after the report, the
  verdict itself says "in hindsight" and in how many quarters the figures
  were known before; a badge repeats it. The quarter dialog says it per
  comparison and per image, the sources line gives the usual delay.
- **"Known" names its day.** It depends on the window: before the report,
  or at the quarter's end for the run-up (`whenKnown`).
- **Expectations before effort:** adding stores says how many comparisons the
  free images are likely to give (`lib/imageryDensity.ts`, from
  `research/imagery_density/`), marked as an estimate, and how long counting
  takes, as a range of the test runs. When not all chosen stores fit, it says
  how many each chain gets before anything is added, and offers the one chain
  that is likely to reach enough comparisons. No chain is ticked beforehand.
- **Whose lot it is comes before the count.** An outline from OpenStreetMap
  often covers a whole strip of shops. "Does this lot belong to this store
  alone?" is a step of the checklist and the first question beside the image
  with the outline (`stores/StoreLotPanel`); a shared lot is left out, or its
  own part drawn. A store whose lot the map speaks against
  (`lot.mayBeShared`) is left out until somebody answers; confirming the
  outline does not answer it. Every place that shows the store says so. The
  step is done when those are answered; looking at the others is optional.
- **What a job cannot do stays in the checklist** as work by hand, with the
  button that opens the right store: a lot that OpenStreetMap does not have
  is drawn, and reading outlines is not offered for it again.
- **An almost empty image** at either end of a series counts only once the
  user says that the store was there (`stores/SceneReviewForm`).
- **Counted, but not in the figures** is a state of its own: with the main
  reason, never "not counted yet". A store's own fill is then labeled as not
  in the chain's figures (`StoreOccupancy.leftOut`).
- **A job that failed at stores** names them and the reason ("Why?",
  `layout/JobFailures`); each name opens the store where it can be mended.
- **A chart without a point is not an empty axis:** it says how many stores
  are needed and how many there are.
- **An image left out by the app** shows its reason, never the choice "use:
  yes". A store opens with the newest image that is used.
- **Held-out quarters** are withheld until the user confirms opening them.
  They have a mark of their own (a diamond) and never enter the coefficient.
- **Example data** is synthetic: a banner on every page, "Example data"
  across every chart and its picture, fictional names, no map underneath.
- **Limits next to figures:** detector not validated on US satellite images,
  not adjusted for weekday and holidays, own lot not confirmed.
- **Exports** leave out images that are for the pilot only (Esri) unless the
  user includes them, and say how many were withheld. Tables never contain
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
- Long work runs as a job in the main process; `store/jobStore` follows it,
  so a page can be left at any time.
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

| English         | German        | French            |
| --------------- | ------------- | ----------------- |
| Watchlist       | Watchlist     | Liste de suivi    |
| Store           | Filiale       | Magasin           |
| Chain           | Handelskette  | Enseigne          |
| Lot outline     | Umriss        | Contour           |
| Capacity        | Kapazität     | Capacité          |
| Fill rate       | Auslastung    | Taux d’occupation |
| Change          | Veränderung   | Variation         |
| Report          | Bericht       | Rapport           |
| Held-out period | Prüfzeitraum  | Période réservée  |
| Example data    | Beispieldaten | Données d’exemple |

## Checking a change

Look at it in English and German, light and dark, at 1280 × 800 and
1600 × 1000, with the assistant open and closed, with the example and with
an empty watchlist. `npm run lint` checks accessibility rules in the code;
see [Accessibility](accessibility.md) for the rest.
