import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { TILE_IMAGE_MAX_PIXELS, openTileImage } from "./tile-image";

const picture = (
  width: number,
  height: number,
  format: "png" | "jpeg" | "webp" | "gif" | "tiff",
): Promise<Buffer> =>
  sharp({
    create: { width, height, channels: 3, background: { r: 9, g: 9, b: 9 } },
  })
    .toFormat(format)
    .toBuffer();

describe("images from the network", () => {
  it.each(["png", "jpeg", "webp"] as const)("opens %s", async (format) => {
    const info = await openTileImage(await picture(8, 4, format)).metadata();
    expect([info.width, info.height]).toEqual([8, 4]);
  });

  it.each(["gif", "tiff"] as const)("refuses %s", async (format) => {
    const bytes = await picture(8, 4, format);
    expect(() => openTileImage(bytes)).toThrow(/PNG, JPEG or WebP/);
  });

  it("refuses SVG and text", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>';
    expect(() => openTileImage(Buffer.from(svg))).toThrow();
    expect(() => openTileImage(Buffer.from("<html>busy</html>"))).toThrow();
  });

  it("refuses a picture with more pixels than any block has", async () => {
    const side = Math.sqrt(TILE_IMAGE_MAX_PIXELS) + 1;
    const huge = await picture(side, side, "png");
    await expect(openTileImage(huge).raw().toBuffer()).rejects.toThrow(
      /pixel limit/i,
    );
  });
});
