import sharp, { type Sharp } from "sharp";

/**
 * Opening an image that came over the network (a tile, a block of tiles).
 *
 * Such bytes are foreign input. Two limits apply before any pixel is
 * decoded: the format must be PNG, JPEG or WebP (what tile services send;
 * libvips would otherwise also run its SVG, TIFF, GIF or HEIF readers on
 * whatever a server answers), and the picture may hold at most
 * `TILE_IMAGE_MAX_PIXELS` (a few megabytes can declare hundreds of
 * megapixels, which take gigabytes to decode).
 */

/** 4,096 × 4,096: four times the largest block the app asks for. */
export const TILE_IMAGE_MAX_PIXELS = 4096 * 4096;

function isTileFormat(bytes: Uint8Array): boolean {
  const starts = (...head: number[]): boolean =>
    head.every((byte, i) => bytes[i] === byte);
  return (
    starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) || // PNG
    starts(0xff, 0xd8, 0xff) || // JPEG
    // "RIFF" …size… "WEBP"
    (starts(0x52, 0x49, 0x46, 0x46) &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50)
  );
}

/** A sharp pipeline over `bytes`; throws when they are no PNG, JPEG or WebP. */
export function openTileImage(bytes: Buffer): Sharp {
  if (!isTileFormat(bytes)) throw new Error("Not a PNG, JPEG or WebP image");
  return sharp(bytes, { limitInputPixels: TILE_IMAGE_MAX_PIXELS });
}
