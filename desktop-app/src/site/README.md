# Project website

The page at <https://janiskre.github.io/Grocery-lot-occupancy/>, in English,
German and French. It starts in English; a visitor's choice is kept. It is not
part of the Electron app.

- `App.tsx`, `texts.ts`: the page and all its texts. Figures come from
  `README.md`, `research/` and `docs/`; change them there first.
- `demo/`: the live demos. Each frame on the page loads `demo/?scene=…`, one of
  four scenes made of the app's own components (`demo/scenes.tsx`).
- `demo/api.ts`: stands in for the preload API. The app's analysis
  (`src/shared/analysis`) works out every figure in the browser from the
  synthetic example. No file, network or detector is involved, and what needs
  one says so.
- `public/og.png`: the picture shown when somebody shares the link.

The demos show invented chains only. No Esri image and no count made on one
may appear here (`docs/wayback-archive.md`).

Run from `desktop-app/`:

```bash
npm run dev:site
npm run build:site
npm run preview:site
```

## Publishing

`.github/workflows/pages.yml` builds the site on every pull request that
touches it, and publishes it from `main`. Because the demos are the app's
interface, a change to the renderer publishes them again.

Needed once, in the repository settings: Pages → Build and deployment →
Source: **GitHub Actions**.
