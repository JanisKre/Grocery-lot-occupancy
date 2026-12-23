/**
 * Aerial survey or satellite scene. A change over time is only ever formed
 * inside one class (`sourceClassOf` in image-series.ts).
 */
export const SOURCE_CLASSES = ["orthophoto", "satellite"] as const;
export type SourceClass = (typeof SOURCE_CLASSES)[number];
