import sharp from "sharp";
import { appError } from "@shared/errors";
import { isPilotOnly } from "@shared/imagery-sources";
import { isLoopbackUrl } from "@shared/llm-config";
import { parseSceneOpinion, type SceneOpinion } from "@shared/scene-quality";
import type { Store } from "@shared/types";
import { listScenes } from "../../db/image-series.repo";
import { storeRadiusM } from "../image-series/scan.service";
import { captureImage } from "../imagery/tiles.service";
import {
  chatCompleteStream,
  resolveProvider,
  type LlmImage,
} from "./llm-client";

/**
 * A second look at one image by an AI model that takes pictures: is the
 * parking lot under snow, cloud or shadow, a building site, or as usual?
 * The user asks for it image by image. The answer is one word of a fixed
 * list, is shown as a proposal and stored nowhere; it leaves no image out
 * and changes no count.
 *
 * A pilot-only image (Esri) is shown to a model on this computer only: its
 * pixels must not go to a third party.
 */

const PROMPT_ID = "sceneOpinion@1";
/** One word, with room for a model that reasons first. */
const MAX_TOKENS = 40;
/** Longest side of the picture sent, pixels. */
const MAX_SIDE = 1_024;

const QUESTION = `This is an aerial or satellite image of a store and its parking lot, taken from straight above. Vehicles on the lot are to be counted in it. Say what, if anything, would spoil such a count. Answer with exactly one word from this list and nothing else:
normal (the lot is visible and nothing is in the way)
snow (snow covers the lot)
cloud (cloud or haze hides the lot)
shadow (deep shadow hides much of the lot)
construction (the lot or store is a building site)
not-a-lot (no parking lot is visible)
unclear (you cannot tell)`;

async function jpegOf(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<LlmImage> {
  const jpeg = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#808080" })
    .jpeg({ quality: 80 })
    .toBuffer();
  return { mediaType: "image/jpeg", base64: jpeg.toString("base64") };
}

export interface OpinionDeps {
  capture: typeof captureImage;
  ask: typeof chatCompleteStream;
}

export async function sceneOpinion(
  watchlistId: string,
  store: Pick<Store, "id" | "lat" | "lon" | "lot" | "boundaryPeriods">,
  key: string,
  deps: OpinionDeps = { capture: captureImage, ask: chatCompleteStream },
): Promise<SceneOpinion> {
  const scene = listScenes({ watchlistId, storeId: store.id }).find(
    (s) => s.key === key,
  );
  if (!scene) throw appError("NOT_FOUND", "no such image of this store");
  // Fails first when no model is set up, before any image is loaded.
  const provider = resolveProvider();
  if (isPilotOnly(scene.image) && !isLoopbackUrl(provider.baseUrl))
    throw appError(
      "AI_IMAGE_LOCAL_ONLY",
      "a pilot-only image goes to a model on this computer only",
    );
  const capture = await deps.capture(
    scene.image,
    store.lat,
    store.lon,
    scene.radiusM ?? storeRadiusM(store),
  );
  if (capture.validTileCount === 0)
    throw new Error("No tile of the image could be loaded");
  const image = await jpegOf(capture.rgba, capture.width, capture.height);
  const stream = deps.ask(
    [{ role: "user", content: QUESTION, image }],
    undefined,
    MAX_TOKENS,
    { promptId: PROMPT_ID },
  );
  let answer = "";
  for (;;) {
    const step = await stream.next();
    if (step.done)
      return { verdict: parseSceneOpinion(answer), model: step.value.model };
    answer += step.value;
  }
}
