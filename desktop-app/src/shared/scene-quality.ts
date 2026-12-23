import { z } from "zod";

/**
 * What the pixels of a capture say about its usability, measured when the
 * image is counted: how much of it is white, how much is black, and how much
 * its brightness varies. From these the app proposes a look at images that
 * are probably under snow, cloud or deep shadow.
 *
 * The limits below are rules of thumb. They were not measured against
 * reviewed images and never leave an image out by themselves: the proposal
 * is shown to the user, who decides (docs/image-series.md, "Review").
 */
export const SceneQualitySchema = z.object({
  /** Share of pixels that are bright and without colour (0 to 1). */
  white: z.number().min(0).max(1),
  /** Share of pixels that are nearly black (0 to 1). */
  dark: z.number().min(0).max(1),
  /** Standard deviation of the brightness (0 to 127.5). */
  contrast: z.number().min(0),
});
export type SceneQuality = z.infer<typeof SceneQualitySchema>;

/** Brightness (0 to 255) from which a colourless pixel counts as white. */
const WHITE_FROM = 200;
/** Largest spread between the colour channels of a colourless pixel. */
const COLOURLESS_SPREAD = 24;
/** Brightness up to which a pixel counts as dark. */
const DARK_UNTIL = 40;
/** Every n-th pixel in each direction is read. */
const STEP = 4;

/**
 * Measures a capture (RGBA, row by row). Transparent pixels are tiles that
 * did not load and are skipped; null when nothing is left.
 */
export function measureSceneQuality(
  rgba: Uint8Array,
  width: number,
  height: number,
): SceneQuality | null {
  let n = 0;
  let white = 0;
  let dark = 0;
  let sum = 0;
  let squares = 0;
  for (let y = 0; y < height; y += STEP) {
    for (let x = 0; x < width; x += STEP) {
      const at = 4 * (y * width + x);
      if (rgba[at + 3] === 0) continue;
      const r = rgba[at];
      const g = rgba[at + 1];
      const b = rgba[at + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      n++;
      sum += luma;
      squares += luma * luma;
      if (luma <= DARK_UNTIL) dark++;
      else if (
        luma >= WHITE_FROM &&
        Math.max(r, g, b) - Math.min(r, g, b) <= COLOURLESS_SPREAD
      )
        white++;
    }
  }
  if (n === 0) return null;
  const mean = sum / n;
  return {
    white: white / n,
    dark: dark / n,
    contrast: Math.sqrt(Math.max(0, squares / n - mean * mean)),
  };
}

/** What the app proposes to look for; each maps to reasons of a review. */
export const SCENE_HINTS = ["white", "dark", "flat"] as const;
export type SceneHint = (typeof SCENE_HINTS)[number];

/** Share of white pixels from which snow or cloud is proposed. */
export const HINT_WHITE_SHARE = 0.4;
/** Share of dark pixels from which shadow is proposed. */
export const HINT_DARK_SHARE = 0.5;
/** Contrast below which haze or a blank image is proposed. */
export const HINT_FLAT_CONTRAST = 8;

/** The proposal for one image; null: nothing stands out, or not measured. */
export function sceneHint(
  quality: SceneQuality | null | undefined,
): SceneHint | null {
  if (!quality) return null;
  if (quality.white >= HINT_WHITE_SHARE) return "white";
  if (quality.dark >= HINT_DARK_SHARE) return "dark";
  if (quality.contrast < HINT_FLAT_CONTRAST) return "flat";
  return null;
}

/**
 * What an AI model that takes images may say about one image when the user
 * asks it (services/ai/scene-opinion.service.ts). Like a hint it decides
 * nothing: the user reads it and chooses.
 */
export const SCENE_OPINIONS = [
  "normal",
  "snow",
  "cloud",
  "shadow",
  "construction",
  "not-a-lot",
  "unclear",
] as const;
export const SceneOpinionSchema = z.object({
  verdict: z.enum(SCENE_OPINIONS),
  /** The model that answered. */
  model: z.string().max(200),
});
export type SceneOpinion = z.infer<typeof SceneOpinionSchema>;

/** The first opinion word in a model's answer; `unclear` without one. */
export function parseSceneOpinion(answer: string): SceneOpinion["verdict"] {
  const text = answer.toLowerCase();
  const found = SCENE_OPINIONS.map((word) => ({
    word,
    at: text.search(new RegExp(`\\b${word}\\b`)),
  }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at);
  return found[0]?.word ?? "unclear";
}
