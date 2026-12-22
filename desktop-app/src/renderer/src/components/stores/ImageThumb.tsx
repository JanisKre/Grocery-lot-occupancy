import type { ImageryCandidate } from "@shared/imagery-sources";
import { imageLayer } from "@renderer/components/map/baseLayers";
import { useSettingsStore } from "@renderer/store/settingsStore";

/** Drawn at half size, so that the whole lot fits and stays sharp. */
const TILE = 128;
const WIDTH = 112;
const HEIGHT = 64;
/** About 220 m across: the store and its lot. */
const ZOOM = 17;

/** The image's own tiles around a place, small. */
export function ImageThumb({
  image,
  lat,
  lon,
}: Readonly<{
  image: ImageryCandidate;
  lat: number;
  lon: number;
}>): React.JSX.Element | null {
  const settings = useSettingsStore((s) => s.settings);
  // An own tile source may want other placeholders than these three.
  const layer = image.kind === "custom" ? null : imageLayer(image, settings);
  if (!layer) return null;
  const z = Math.min(ZOOM, layer.maxNativeZoom);
  const world = TILE * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  const left = ((lon + 180) / 360) * world - WIDTH / 2;
  const top =
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world -
    HEIGHT / 2;
  const tiles: Array<[number, number]> = [];
  for (let x = Math.floor(left / TILE); x * TILE < left + WIDTH; x++)
    for (let y = Math.floor(top / TILE); y * TILE < top + HEIGHT; y++)
      tiles.push([x, y]);
  return (
    <>
      {tiles.map(([x, y]) => (
        <img
          key={`${x} ${y}`}
          src={layer.url
            .replace("{z}", String(z))
            .replace("{x}", String(x))
            .replace("{y}", String(y))}
          alt=""
          loading="lazy"
          draggable={false}
          width={TILE}
          height={TILE}
          className="absolute max-w-none"
          style={{ left: x * TILE - left, top: y * TILE - top }}
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      ))}
    </>
  );
}
