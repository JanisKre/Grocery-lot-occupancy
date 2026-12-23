// Not from @shared/constants, which loads the app's schemas with it.
export const APP_NAME = "Grocery Lot Occupancy";
export const REPOSITORY = "https://github.com/JanisKre/Grocery-lot-occupancy";
const file = (path: string): string => `${REPOSITORY}/blob/main/${path}`;

export const LINKS = {
  specification: file("research/SPECIFICATION.md"),
  density: file("research/imagery_density/README.md"),
  radar: file("research/sentinel1_pilot/README.md"),
  detector: file("docs/detection-benchmark.md"),
  license: file("LICENSE"),
  openStreetMap: "https://www.openstreetmap.org/copyright",
  allThePlaces: "https://www.alltheplaces.xyz/",
} as const;
