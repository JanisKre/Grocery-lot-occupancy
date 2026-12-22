---
name: ui-system
description: Build or change renderer UI (pages, dialogs, charts, settings, texts) with the app's one shadcn/ui system.
---

# UI system

Read `docs/ui-system.md` before changing anything in
`desktop-app/src/renderer/src/components/`. In short:

- Only shadcn/ui components from `components/ui/`; no raw `<button>`,
  `<details>`, native date fields, hand-made menus, chips or tabs. Reuse
  what is in `components/common/` before building something new.
- One `default` button per view; sizes only through `size`, never
  `className`. Icon-only buttons are `HintButton`.
- One ⓘ for background, at most one helper line. Disabled controls say why.
- A setting saves when it changes, without a toast. Explicit actions: one
  `notify` toast. Destructive: `ConfirmDialog`. Errors through
  `errorReason`, never raw codes.
- Sentences about results come from `lib/analysisText.ts` and the locale
  files; the verdict comes from the main process. No "significant", no
  "buy" or "sell", no fitted line, no red and green for returns.
- A missing value is an en dash with its reason, never a zero.
- Every chart sits in `ChartFrame` (title, unit, table, picture, watermark).
- Dates and numbers through `lib/format`. Every string in en/de/fr; US
  spelling, German "du", terms from the doc's table; plurals with `_one`
  and `_other`.
- Check in the running app in EN and DE, light and dark, with the example
  and with an empty watchlist; `npm run test:e2e` runs axe.
