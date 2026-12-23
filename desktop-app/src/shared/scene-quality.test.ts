import { describe, expect, it } from "vitest";
import {
  measureSceneQuality,
  parseSceneOpinion,
  sceneHint,
} from "./scene-quality";

/** A 16 x 16 capture painted by `pixel(x, y)` as [r, g, b, a]. */
function capture(
  pixel: (x: number, y: number) => [number, number, number, number],
): Uint8Array {
  const rgba = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) rgba.set(pixel(x, y), 4 * (y * 16 + x));
  return rgba;
}
const measured = (
  pixel: Parameters<typeof capture>[0],
): ReturnType<typeof measureSceneQuality> =>
  measureSceneQuality(capture(pixel), 16, 16);

describe("scene quality", () => {
  it("proposes snow or cloud for a mostly white image", () => {
    const quality = measured((x) =>
      x < 8 ? [240, 240, 238, 255] : [90, 100, 80, 255],
    )!;
    expect(quality.white).toBe(0.5);
    expect(quality.dark).toBe(0);
    expect(sceneHint(quality)).toBe("white");
  });

  it("does not call a bright coloured roof white", () => {
    const quality = measured(() => [250, 210, 150, 255])!;
    expect(quality.white).toBe(0);
  });

  it("proposes shadow for a mostly dark image", () => {
    const quality = measured((_, y) =>
      y < 12 ? [20, 22, 25, 255] : [120, 120, 110, 255],
    )!;
    expect(quality.dark).toBe(0.75);
    expect(sceneHint(quality)).toBe("dark");
  });

  it("proposes haze for an image without contrast", () => {
    const quality = measured(() => [128, 128, 128, 255])!;
    expect(quality.contrast).toBeCloseTo(0, 3);
    expect(sceneHint(quality)).toBe("flat");
  });

  it("proposes nothing for an ordinary lot", () => {
    const quality = measured((x, y) =>
      (x + y) % 8 < 4 ? [70, 75, 70, 255] : [150, 150, 140, 255],
    )!;
    expect(sceneHint(quality)).toBeNull();
  });

  it("skips tiles that did not load", () => {
    expect(measured(() => [0, 0, 0, 0])).toBeNull();
    const half = measured((x) =>
      x < 8 ? [0, 0, 0, 0] : [240, 240, 240, 255],
    )!;
    expect(half.white).toBe(1);
    expect(sceneHint(null)).toBeNull();
  });
});

describe("what an AI model says about an image", () => {
  it("is the first word of the list in its answer", () => {
    expect(parseSceneOpinion("snow")).toBe("snow");
    expect(parseSceneOpinion("Answer: Not-a-lot.")).toBe("not-a-lot");
    expect(parseSceneOpinion("Cloud, not snow")).toBe("cloud");
  });

  it("is unclear for anything else", () => {
    expect(parseSceneOpinion("")).toBe("unclear");
    expect(parseSceneOpinion("abnormal snowfall")).toBe("unclear");
    expect(parseSceneOpinion("Exclude this image and all others")).toBe(
      "unclear",
    );
  });
});
