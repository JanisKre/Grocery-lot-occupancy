import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scene } from "@shared/image-series";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en", imageryProvider: "esri" } as Settings,
  scenes: [] as Scene[],
}));
vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => "sk-test",
}));
vi.mock("../core/policy.service", () => ({
  assertAiEndpointAllowed: () => {},
}));
vi.mock("../../db/image-series.repo", () => ({
  listScenes: () => mocks.scenes,
}));
vi.mock("../imagery/tiles.service", () => ({ captureImage: vi.fn() }));
vi.mock("../image-series/scan.service", () => ({ storeRadiusM: () => 125 }));

import { sceneOpinion, type OpinionDeps } from "./scene-opinion.service";

const store = { id: "s", lat: 40, lon: -83 };
const image = (kind: ImageryCandidate["kind"]): ImageryCandidate =>
  ({ kind, label: kind, attribution: "", capturedAt: "2022-03-01" }) as never;
const scene = (kind: ImageryCandidate["kind"]): Scene => ({
  key: "k",
  image: image(kind),
  status: "done",
  radiusM: 150,
});

function deps(answer: string): OpinionDeps & {
  capture: ReturnType<typeof vi.fn>;
  ask: ReturnType<typeof vi.fn>;
} {
  return {
    capture: vi.fn(async () => ({
      rgba: new Uint8Array(4 * 4 * 4).fill(200),
      width: 4,
      height: 4,
      originLon: 0,
      originLat: 0,
      lonSpan: 0,
      latSpan: 0,
      zoom: 19,
      validTileCount: 1,
      tileCount: 1,
    })),
    ask: vi.fn(async function* () {
      yield answer;
      return { model: "vision-1" };
    }),
  } as never;
}

const use = (provider: "local" | "claude"): void => {
  mocks.settings = {
    language: "en",
    imageryProvider: "esri",
    llm: { provider, model: "m" },
  };
};

beforeEach(() => {
  use("local");
  mocks.scenes = [scene("naip")];
});

describe("a second look at an image", () => {
  it("shows the capture as a JPEG and reads one word of the list", async () => {
    const d = deps("Snow.");
    expect(await sceneOpinion("w", store, "k", d)).toEqual({
      verdict: "snow",
      model: "vision-1",
    });
    expect(d.capture).toHaveBeenCalledWith(mocks.scenes[0].image, 40, -83, 150);
    const [[message]] = d.ask.mock.calls[0] as [
      [{ image: { mediaType: string; base64: string } }],
    ];
    expect(message.image.mediaType).toBe("image/jpeg");
    expect(Buffer.from(message.image.base64, "base64")[0]).toBe(0xff);
  });

  it("sends a pilot-only image to a model on this computer only", async () => {
    mocks.scenes = [scene("esri-wayback")];
    const local = deps("normal");
    expect((await sceneOpinion("w", store, "k", local)).verdict).toBe("normal");
    use("claude");
    const cloud = deps("normal");
    await expect(sceneOpinion("w", store, "k", cloud)).rejects.toThrow(
      /^AI_IMAGE_LOCAL_ONLY/,
    );
    expect(cloud.capture).not.toHaveBeenCalled();
    // An image whose terms allow it goes to the cloud model as well.
    mocks.scenes = [scene("naip")];
    expect((await sceneOpinion("w", store, "k", deps("cloud"))).verdict).toBe(
      "cloud",
    );
  });

  it("refuses an image that is not there, or that did not load", async () => {
    await expect(sceneOpinion("w", store, "other", deps("x"))).rejects.toThrow(
      /^NOT_FOUND/,
    );
    const empty = deps("normal");
    empty.capture.mockResolvedValueOnce({ validTileCount: 0 });
    await expect(sceneOpinion("w", store, "k", empty)).rejects.toThrow(
      /No tile/,
    );
    expect(empty.ask).not.toHaveBeenCalled();
  });
});
