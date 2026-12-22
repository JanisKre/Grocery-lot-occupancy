import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
import sharp from "sharp";

/**
 * The outside world of an analysis, without network: Esri's image archive,
 * OpenStreetMap and a vehicle detector. Requests are answered inside the
 * app's main process, so the app's own code runs from the request on.
 */

/** The archive's versions, oldest first, each with an image of its own. */
export const ARCHIVE = [
  { release: 1001, published: "2019-03-06", captured: "2018-06-11" },
  { release: 1002, published: "2020-04-08", captured: "2019-06-12" },
  { release: 1003, published: "2021-05-05", captured: "2020-06-13" },
  { release: 1004, published: "2022-06-08", captured: "2021-06-14" },
] as const;

/** Grey noise: a plain colour would pass for a missing image. */
async function noise(seed: number): Promise<string> {
  let state = seed;
  const pixels = Buffer.from(
    Array.from({ length: 256 * 256 }, () => {
      state = (state * 48_271) % 2_147_483_647;
      return 90 + (state % 80);
    }),
  );
  const raw = { width: 256, height: 256, channels: 1 } as const;
  return (await sharp(pixels, { raw }).jpeg().toBuffer()).toString("base64");
}

// --- Protocol buffers, for the map tiles and the detector ------------------

const varint = (value: number): Buffer => {
  const bytes: number[] = [];
  for (let rest = value; ; rest = Math.floor(rest / 128)) {
    if (rest < 128) return Buffer.from([...bytes, rest]);
    bytes.push((rest % 128) + 128);
  }
};
/** A protobuf field: a number, or bytes with their length. */
const field = (id: number, value: number | string | Buffer): Buffer => {
  if (typeof value === "number")
    return Buffer.concat([varint(id * 8), varint(value)]);
  const bytes = Buffer.from(value as string);
  return Buffer.concat([varint(id * 8 + 2), varint(bytes.length), bytes]);
};
const message = (...fields: Buffer[]): Buffer => Buffer.concat(fields);

// --- OpenStreetMap ---------------------------------------------------------

/**
 * What OpenStreetMap answers. Overpass always fails the way its public
 * servers do when overloaded; the map tiles decide:
 * - "silent": they fail as well,
 * - "unmapped": there are buildings everywhere, but no parking lot,
 * - "lot": each of the first two invented stores has a building and its lot.
 */
export type MapAnswer = "silent" | "unmapped" | "lot";

const TILE_UNITS = 4096;
/** The tiles of the first two invented stores and where in them they lie. */
const STORE_TILES = [
  { tile: "3686/6290", at: [1638, 3285] },
  { tile: "3688/6290", at: [2767, 3285] },
];

type Rect = readonly [x: number, y: number, width: number, height: number];

/** A layer of a vector tile with one tag for all its rectangles. */
function layer(name: string, kind: string | null, rects: Rect[]): Buffer {
  const packed = (values: number[]): Buffer =>
    Buffer.concat(values.map(varint));
  const zigzag = (n: number): number => (n < 0 ? -2 * n - 1 : 2 * n);
  const features = rects.map(([x, y, width, height]) => {
    const moves = [width, 0, 0, height, -width, 0].map(zigzag);
    return message(
      ...(kind ? [field(2, packed([0, 0]))] : []),
      field(3, 3), // a polygon
      field(4, packed([9, zigzag(x), zigzag(y), 26, ...moves, 15])),
    );
  });
  return field(
    3,
    message(
      field(1, name),
      ...features.map((feature) => field(2, feature)),
      ...(kind ? [field(3, "kind"), field(4, field(1, kind))] : []),
      field(5, TILE_UNITS),
      field(15, 2),
    ),
  );
}

/** Buildings a few hundred metres apart, so that one is near every store. */
const UNMAPPED = layer(
  "buildings",
  null,
  [0, 1, 2, 3].flatMap((column) =>
    [0, 1, 2, 3].map((row): Rect => [
      400 + column * 1000,
      400 + row * 1000,
      40,
      40,
    ]),
  ),
);

/** A store of 60 m by 47 m, and 100 m by 56 m of parking to its south. */
const lotTile = ([x, y]: readonly number[]): Buffer =>
  message(
    layer("buildings", null, [[x - 64, y - 50, 128, 100]]),
    layer("sites", "parking", [[x - 107, y + 60, 214, 120]]),
  );

/**
 * Answers the app's requests to the image archive and to OpenStreetMap; a
 * second call changes the answers.
 */
export async function answerRequests(
  app: ElectronApplication,
  map: MapAnswer = "unmapped",
): Promise<void> {
  const images = Object.fromEntries(
    await Promise.all(
      ARCHIVE.map(async ({ release }) => [release, await noise(release)]),
    ),
  ) as Record<string, string>;
  const lots = Object.fromEntries(
    STORE_TILES.map(({ tile, at }) => [tile, lotTile(at).toString("base64")]),
  );
  const tiles = {
    silent: null,
    unmapped: { other: UNMAPPED.toString("base64"), lots: {} },
    lot: { other: UNMAPPED.toString("base64"), lots },
  }[map] as { other: string; lots: Record<string, string> } | null;
  await app.evaluate(
    ({ session }, { archive, images, tiles }) => {
      const json = (body: unknown): Response =>
        new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      const answer = (address: string): Response => {
        const { hostname, pathname, searchParams } = new URL(address);
        const metadata = "metadata.maptiles.arcgis.com";
        if (pathname.endsWith("/waybackconfig.json"))
          return json(
            Object.fromEntries(
              archive.map(({ release, published }) => [
                release,
                {
                  itemTitle: `World Imagery (Wayback ${published})`,
                  metadataLayerUrl: `https://${metadata}/arcgis/rest/services/World_Imagery_Metadata_${release}/MapServer`,
                },
              ]),
            ),
          );
        const held = /\/tilemap\/(\d+)\//.exec(pathname)?.[1];
        if (held) return json({ data: [1], select: [Number(held)] });
        const described = /_(\d+)\/MapServer\/identify$/.exec(pathname)?.[1];
        const version = archive.find(
          ({ release }) => String(release) === described,
        );
        if (hostname === metadata && version)
          return json({
            results: [
              {
                layerId: Number(searchParams.get("layers")?.split(":")[1]),
                attributes: {
                  SRC_DATE: version.captured.replaceAll("-", ""),
                  NICE_DESC: "Maxar",
                  NICE_NAME: "Vivid",
                  SRC_DESC: "WV03",
                  SRC_RES: "0.3",
                  SAMP_RES: "0.3",
                  SRC_ACC: "5",
                },
              },
            ],
          });
        const image = images[/\/tile\/(\d+)\//.exec(pathname)?.[1] ?? ""];
        if (image)
          return new Response(Buffer.from(image, "base64"), {
            headers: { "content-type": "image/jpeg" },
          });
        const tile = /\/14\/(\d+\/\d+)\.mvt$/.exec(pathname)?.[1];
        if (hostname === "vector.openstreetmap.org" && tile && tiles)
          return new Response(
            Buffer.from(tiles.lots[tile] ?? tiles.other, "base64"),
          );
        if (hostname.endsWith("overpass-api.de"))
          return new Response("<html>runtime error: open64</html>", {
            headers: { "content-type": "text/html" },
          });
        return new Response("Bad gateway", { status: 502 });
      };
      const { protocol } = session.defaultSession;
      if (protocol.isProtocolHandled("https")) protocol.unhandle("https");
      protocol.handle("https", ({ url }) => answer(url));
    },
    { archive: ARCHIVE, images, tiles },
  );
}

// --- A detector that always sees the same vehicles -------------------------

const WINDOW_PX = 160;
const METRES_PER_PX = 0.3;
/** Centres in the window; far enough apart to stay two vehicles. */
const CARS = [
  [50, 60],
  [110, 100],
];

/**
 * Puts a detector into the profile: an ONNX file without a network, whose
 * answer to every window is the same two cars of 4.5 m by 1.8 m. Real
 * weights are neither in the repository nor on the build servers.
 */
export function installDetector(userData: string): void {
  const rows = [
    CARS.map(([x]) => x),
    CARS.map(([, y]) => y),
    CARS.map(() => 4.5 / METRES_PER_PX),
    CARS.map(() => 1.8 / METRES_PER_PX),
    CARS.map(() => 0.9),
  ];
  const FLOAT = 1;
  const tensorInfo = (name: string, dims: number[]): Buffer => {
    const shape = message(...dims.map((n) => field(1, field(1, n))));
    const type = field(1, message(field(1, FLOAT), field(2, shape)));
    return message(field(1, name), field(2, type));
  };
  const dims = [1, rows.length, CARS.length];
  const answer = message(
    ...dims.map((n) => field(1, n)),
    field(2, FLOAT),
    field(8, "answer"),
    field(9, Buffer.from(new Float32Array(rows.flat()).buffer)),
  );
  const node = message(
    field(1, "answer"),
    field(2, "cars"),
    field(4, "Identity"),
  );
  const graph = message(
    field(1, node),
    field(2, "invented"),
    field(5, answer),
    field(11, tensorInfo("image", [1, 3, WINDOW_PX, WINDOW_PX])),
    field(12, tensorInfo("cars", dims)),
  );
  const model = message(
    field(1, 8), // IR version
    field(7, graph),
    field(8, field(2, 13)), // operator set
  );
  const folder = join(userData, "models");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "lot_vehicles.onnx"), model);
  writeFileSync(
    join(folder, "lot_vehicles.json"),
    JSON.stringify({
      schemaVersion: 1,
      name: "invented",
      version: "e2e",
      task: "detect",
      imgsz: WINDOW_PX,
      gsdM: METRES_PER_PX,
      classes: { 0: "vehicle" },
      vehicleClasses: { 0: "car" },
      sha256: createHash("sha256").update(model).digest("hex"),
    }),
  );
}
