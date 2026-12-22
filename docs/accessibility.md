# Accessibility

Target: **WCAG 2.2 level AA**, the web baseline of EN 301 549 V4.1.1 (the
European ICT accessibility standard, which also covers desktop software).
This page records what is in place, how it is checked, and what is still
open. It is not a conformance report (ACR/VPAT); one needs a manual audit
first.

## In place

- Built on Radix UI primitives: dialogs, menus, tabs, selects, switches and
  checkboxes have keyboard support, focus management and ARIA roles.
- Every icon-only button has an accessible name; visible text is part of the
  name where both exist (WCAG 2.5.3).
- Visible focus rings (`focus-visible`) on all interactive elements.
- `<html lang>` follows the interface language (en/de/fr), so screen readers
  pick the right pronunciation.
- **Charts** are focusable. The arrow keys, Home and End move between
  quarters or images, Enter opens the point, and the value is read out as a
  sentence. Every chart can be shown as a table with the same figures.
- **Colour is never the only cue:** a thin quarter is hollow, a held-out
  quarter a diamond, a satellite image a square; the fill of a lot is given
  as a number in the list, the tooltip and the marker's name. Returns are not
  coloured by sign.
- **Map:** every marker has the store, its fill and the date as its name, and
  the list next to the map offers the same selection and details.
- **Outline of a lot:** every corner is a numbered button. The arrow keys move
  it (with Shift farther), Delete removes it, and Enter on the point between
  two corners adds one (`stores/LotMap`).
- **Windows contrast themes** (forced colours): the open tab, the chosen
  toggle and the current page in the sidebar use the system highlight
  colour; map markers and legend swatches keep their colours, because the
  colour is the information there.
- **Reduce motion** (OS setting) ends CSS animations and transitions at once
  and turns off Leaflet's zoom, fade and marker animations (WCAG 2.3.3).
- **Live regions:** running jobs, loading figures, update status and the
  detector notice are `role="status"`; failures and invalid input are
  `role="alert"` (WCAG 4.1.3). Notices are the shared `Alert` component,
  which sets the role from its tone.

## How it is checked

- **Lint:** `eslint-plugin-jsx-a11y` (recommended rules) on every renderer
  component, part of `npm run lint`. Exceptions are documented in
  `desktop-app/eslint.config.js`.
- **Unit tests:** the keyboard use of the charts
  (`components/charts/ChainChart.test.tsx`) and the names of controls, which
  the component tests look up by role and name.
- **axe-core:** `desktop-app/e2e/axe.ts` is the helper for end-to-end tests.
  It reports every serious or critical violation of the WCAG 2.0, 2.1 and
  2.2 A and AA rules.
- **One exception in the axe run:** overlapping map markers can leave less
  than 24 px of free target area. WCAG 2.5.8 exempts a target whose function
  another control on the page offers; every store is also in the list next
  to the map.

Automated tools find roughly a third to a half of all WCAG issues. They do
not judge keyboard flows, reading order or whether names make sense.

## Reviewed in December 2026

In Chrome, with the renderer on sample data and without the main process:

- **axe-core** on every page, settings section and the main dialogs in light
  and dark, with the example, a watchlist without prices, one without the
  detector, a running job and no watchlist (64 views): no violation left.
- **200% zoom** (640 × 400 CSS px, a 1280 × 800 window): no page scrolls
  sideways and no control lies outside the window; the sidebar folds into
  its button. Checked by measuring the layout and looking at the pages.

## Known gaps

- **Drawing an outline** on the map needs a pointer. The outline
  that the app suggests from OpenStreetMap can be taken over without one.
- **Pictures of charts** have no text alternative in the file; the export as
  a table has the figures.
- **Screen readers:** no structured test with NVDA, JAWS or VoiceOver yet.
- **Windows contrast themes** have not been tried on a Windows machine.

A manual audit against EN 301 549 (screen reader, keyboard-only walk-through
of every flow, contrast themes on Windows) is the next step before an
Accessibility Conformance Report can be published.
