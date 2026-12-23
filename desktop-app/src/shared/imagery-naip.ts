import { z } from "zod";
import { nativeZoom, type ImageryCandidate } from "./imagery-sources";

/**
 * NAIP, the aerial survey of the US Department of Agriculture, from the USGS
 * service "USGSNAIPPlus" (The National Map). Public domain. Its catalogue
 * states flight day and resolution of every single image, and each candidate
 * here is one such image, never the service's mosaic of several flights.
 * The same source as training/fetch_tiles.py. Methodology:
 * docs/imagery-sources.md.
 */

export const NAIP_HOST = "imagery.nationalmap.gov";
const SERVICE = `https://${NAIP_HOST}/arcgis/rest/services/USGSNAIPPlus/ImageServer`;
export const NAIP_ATTRIBUTION =
  "USGS, USDA, The National Map: Orthoimagery (NAIP)";
export const NAIP_LICENCE = "Public domain (USGS/USDA)";

export type NaipImage = NonNullable<ImageryCandidate["naip"]>;
/** Web Mercator: [minX, minY, maxX, maxY]. */
export type Bbox = readonly [number, number, number, number];

/** The square of `radiusM` ground metres around a place, in Web Mercator. */
export function bboxAround(lat: number, lon: number, radiusM: number): Bbox {
  const R = 6378137;
  const phi = (lat * Math.PI) / 180;
  const x = (R * lon * Math.PI) / 180;
  const y = R * Math.log(Math.tan(Math.PI / 4 + phi / 2));
  const half = radiusM / Math.cos(phi);
  return [x - half, y - half, x + half, y + half];
}

/** Asks the catalogue for the single images that touch a square. */
export function buildNaipCatalogueUrl(bbox: Bbox): string {
  const params = new URLSearchParams({
    where: "Category=1", // single images, not the service's overviews
    geometry: bbox.map((v) => v.toFixed(2)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "3857",
    outSR: "3857",
    spatialRel: "esriSpatialRelIntersects",
    outFields:
      "OBJECTID,Name,State,agency,vendor,acquisition_date,resolution_value,resolution_units",
    returnGeometry: "true",
    f: "json",
  });
  return `${SERVICE}/query?${params.toString()}`;
}

/** Everything of an export request but its extent and size. */
function exportParams({ objectId, name }: NaipImage): string {
  return new URLSearchParams({
    bboxSR: "3857",
    imageSR: "3857",
    // PNG with transparent pixels where the image has no data, else JPEG.
    format: "jpgpng",
    bandIds: "0,1,2",
    interpolation: "RSP_CubicConvolution",
    // The number alone could mean another image after the service is rebuilt;
    // with a name that does not fit it, the answer is empty.
    mosaicRule: JSON.stringify({
      mosaicMethod: "esriMosaicLockRaster",
      lockRasterIds: [objectId],
      where: `Name='${name}'`,
    }),
    f: "image",
  }).toString();
}

/** A rectangle of one catalogue image. */
export function buildNaipExportUrl(
  image: NaipImage,
  bbox: Bbox,
  [width, height]: readonly [number, number],
): string {
  return `${SERVICE}/exportImage?bbox=${bbox.join(",")}&size=${width},${height}&${exportParams(image)}`;
}

/** The same image as map tiles. */
export function naipTileTemplate(image: NaipImage): string {
  return `${SERVICE}/exportImage?bbox={bbox-epsg-3857}&size=256,256&${exportParams(image)}`;
}

const FeatureSchema = z.object({
  attributes: z.object({
    OBJECTID: z.number().int().nonnegative(),
    Name: z.string(),
    State: z.string().nullish(),
    agency: z.string().nullish(),
    vendor: z.string().nullish(),
    acquisition_date: z.number(),
    resolution_value: z.number().positive(),
    resolution_units: z.literal("METER"),
  }),
  geometry: z.object({
    rings: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1),
  }),
});

const AnswerSchema = z.object({ features: z.array(z.unknown()) });

function inside(
  ring: ReadonlyArray<readonly [number, number]>,
  x: number,
  y: number,
): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      hit = !hit;
  }
  return hit;
}

/** Whether an image's footprint holds the whole square. */
function covers(
  rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  [minX, minY, maxX, maxY]: Bbox,
): boolean {
  return (
    rings.length === 1 &&
    [minX, maxX].every((x) => [minY, maxY].every((y) => inside(rings[0], x, y)))
  );
}

/**
 * The flights that show a whole square, newest first, one image per day.
 * An image that states no day or resolution, or covers only a part, is left
 * out. Throws when the answer is not the catalogue's.
 */
export function parseNaipCatalogue(
  json: unknown,
  bbox: Bbox,
  lat: number,
): ImageryCandidate[] {
  const { features } = AnswerSchema.parse(json);
  const images = features.flatMap((entry): ImageryCandidate[] => {
    const parsed = FeatureSchema.safeParse(entry);
    if (!parsed.success || !covers(parsed.data.geometry.rings, bbox)) return [];
    const a = parsed.data.attributes;
    // The service also carries other surveys; only this one is NAIP.
    if (a.agency !== "USDA" || !/^[A-Za-z0-9_-]{1,100}$/.test(a.Name))
      return [];
    const flown = new Date(a.acquisition_date);
    if (Number.isNaN(flown.getTime())) return [];
    const day = flown.toISOString().slice(0, 10);
    return [
      {
        id: `naip:${a.Name}`,
        kind: "naip",
        label: `NAIP ${day.slice(0, 4)} (USGS)`,
        capturedAt: day,
        dateSource: "usgs-catalogue",
        // The catalogue does not say since when an image is public.
        publishedAt: null,
        resolutionM: a.resolution_value,
        zoom: nativeZoom(a.resolution_value, lat),
        attribution: NAIP_ATTRIBUTION,
        licence: NAIP_LICENCE,
        naip: {
          objectId: a.OBJECTID,
          name: a.Name,
          state: a.State?.slice(0, 10) ?? null,
          vendor: a.vendor?.slice(0, 40) ?? null,
        },
      },
    ];
  });
  images.sort(
    (a, b) =>
      b.capturedAt!.localeCompare(a.capturedAt!) ||
      a.resolutionM! - b.resolutionM! ||
      a.id.localeCompare(b.id),
  );
  return images.filter(
    (image, i) => image.capturedAt !== images[i - 1]?.capturedAt,
  );
}
