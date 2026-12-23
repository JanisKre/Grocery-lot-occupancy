import { KM_PER_DEGREE, haversineKm } from "../geo";

/**
 * Scene-adjusted fill (research/SPECIFICATION.md, section 4, "Two further
 * measures"): an image's fill less the mean fill of other chains' stores in
 * the same scene. The same as `scene_adjusted` in research/measurement/fill.py.
 */

export const SCENE_RADIUS_KM = 15;

export interface SceneImage {
  firm: string;
  /** Capture date and provider family (`sceneKey`). */
  scene: string;
  lat: number;
  lon: number;
  fill: number;
}

export interface SceneAdjusted {
  value: number;
  /** Indexes of the images it is held against. */
  peers: number[];
}

/** One entry per image, in input order; null without such a store. */
export function sceneAdjusted(
  images: readonly SceneImage[],
  radiusKm: number = SCENE_RADIUS_KM,
): Array<SceneAdjusted | null> {
  const scenes = new Map<string, number[]>();
  images.forEach((image, i) => {
    const list = scenes.get(image.scene);
    if (list) list.push(i);
    else scenes.set(image.scene, [i]);
  });
  const out: Array<SceneAdjusted | null> = images.map(() => null);
  // Slightly wider than the radius; the distance itself decides.
  const reach = (1.02 * radiusKm) / KM_PER_DEGREE;
  for (const list of scenes.values()) {
    const byLat = [...list].sort((a, b) => images[a].lat - images[b].lat);
    let first = 0;
    for (const i of byLat) {
      const own = images[i];
      while (images[byLat[first]].lat < own.lat - reach) first++;
      const peers: number[] = [];
      for (let at = first; at < byLat.length; at++) {
        const other = images[byLat[at]];
        if (other.lat > own.lat + reach) break;
        if (
          other.firm !== own.firm &&
          haversineKm(own.lat, own.lon, other.lat, other.lon) <= radiusKm
        )
          peers.push(byLat[at]);
      }
      if (peers.length === 0) continue;
      peers.sort((a, b) => a - b);
      const mean = peers.reduce((s, p) => s + images[p].fill, 0) / peers.length;
      out[i] = { value: own.fill - mean, peers };
    }
  }
  return out;
}
