// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { ImageSeries, SeriesScene } from "@shared/image-series";
import type { ImageryTimeline } from "@shared/imagery-wayback";
import type { EstimateReason, Job, Store, StoreOccupancy } from "@shared/types";
import { exampleInput, exampleWatchlist } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useJobStore } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { StoreView } from "./StoreView";
import { mergeImages } from "./useStoreImages";

// Leaflet draws nothing in jsdom; what matters here is around the map.
vi.mock("./LotMap", () => ({
  LotMap: ({ layer }: { layer: { url: string } | null }) => (
    <div data-testid="map">{layer?.url}</div>
  ),
}));

const input = exampleInput({ synthetic: false });
const plain: Store = {
  ...input.stores[0],
  source: "catalogue",
  lot: undefined,
  lotLookup: undefined,
  ownLot: undefined,
};
const [scene] = input.scenes.get(plain.id)!;
const outlined: Store = { ...plain, lot: input.stores[0].lot };

const candidate = (
  release: number,
  capturedAt: string | null,
): ImageryCandidate => ({
  id: `wayback:${release}:z19`,
  kind: "esri-wayback",
  label: "Wayback",
  capturedAt,
  dateSource: capturedAt ? "esri-wayback-metadata" : "none",
  publishedAt: null,
  resolutionM: capturedAt ? 0.3 : null,
  zoom: 19,
  attribution: "Esri",
  wayback: { release, publishedAt: `20${release}-06-01` },
});
const timeline = (
  candidates: ImageryCandidate[],
  pendingIds?: string[],
): ImageryTimeline => ({ candidates, zoom: 19, truncated: false, pendingIds });
const series = (scenes: SeriesScene[]): ImageSeries => ({
  scenes,
  discoveredAt: null,
  scan: null,
});

function mount(
  store: Store,
  {
    occupancy = {},
    api = {},
  }: {
    occupancy?: Partial<StoreOccupancy>;
    api?: Partial<Window["api"]>;
  } = {},
): ReturnType<typeof renderWithProviders> {
  useWatchlistStore.setState({
    active: { ...exampleWatchlist(input), stores: [store] },
    revision: 0,
  });
  return renderWithProviders(<StoreView store={store} onClose={vi.fn()} />, {
    api: {
      getSeries: async () => series([]),
      imageryTimeline: async () =>
        timeline([candidate(24, "2024-05-14"), candidate(20, "2020-05-14")]),
      storeOccupancy: async () => [
        {
          storeId: store.id,
          counted: 0,
          images: 0,
          toConfirm: 0,
          ...occupancy,
        } as StoreOccupancy,
      ],
      startJob: async () => ({ id: "j", state: "running" }) as never,
      ...api,
    },
  });
}

beforeEach(() => {
  useViewStore.setState(useViewStore.getInitialState(), true);
  useJobStore.setState({ jobs: {}, scans: {} });
  useSettingsStore.setState({ model: { available: true } as never });
});

describe("StoreView", () => {
  it("shows every dated image at once and steps through them", async () => {
    mount(plain);
    expect(await screen.findByText(/^2 images from above/)).toBeTruthy();
    const shown = (): string | null =>
      screen.getByTestId("shown-image").textContent;
    expect(shown()).toMatch(/^May 14, 2024/);
    expect(screen.getByTestId("map").textContent).toContain("/24/");
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(shown()).toMatch(/^May 14, 2020/);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(shown()).toMatch(/^May 14, 2020/);
    fireEvent.click(screen.getByRole("button", { name: "Newer image" }));
    expect(shown()).toMatch(/^May 14, 2024/);
    fireEvent.click(screen.getByRole("radio", { name: /May 14, 2020/ }));
    expect(shown()).toMatch(/^May 14, 2020/);
  });

  it("asks again while dates are missing", async () => {
    const answers = [
      timeline([candidate(24, null)], ["wayback:24:z19"]),
      timeline([candidate(24, "2024-05-14")]),
    ];
    const { api } = mount(plain, {
      api: { imageryTimeline: async () => answers.shift()! },
    });
    expect((await screen.findAllByText(/May 14, 2024/)).length).toBeGreaterThan(
      0,
    );
    expect(api.imageryTimeline).toHaveBeenCalledTimes(2);
  });

  it("starts the analysis of a store with one button", async () => {
    useSettingsStore.setState({ model: { available: false } as never });
    const { api } = mount(plain);
    expect(await screen.findByText(/loads the car detection/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Analyse this store" }));
    await waitFor(() =>
      expect(api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse", storeIds: [plain.id] }),
      ),
    );
  });

  it("says why there is no image and offers another try", async () => {
    const { api } = mount(plain, {
      api: {
        imageryTimeline: async () => {
          throw new Error("HTTP_TIMEOUT: x");
        },
      },
    });
    expect(
      await screen.findByText(/^The image archive does not answer/),
    ).toBeTruthy();
    expect(screen.getByText("Today’s aerial image")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.imageryTimeline).toHaveBeenCalledTimes(2));
  });
});

describe("StoreHint", () => {
  const job = {
    id: "j",
    kind: "analyse",
    watchlistId: "w1",
    state: "done",
    total: 9,
    done: 9,
    failed: 1,
    skipped: {},
    startedAt: "2026-12-22T10:00:00.000Z",
    current: null,
    failures: [
      { storeId: plain.id, name: plain.name, error: "OSM_UNAVAILABLE: x" },
    ],
  } as unknown as Job;
  const shared = {
    ...outlined,
    lot: {
      ...outlined.lot!,
      source: "osm" as const,
      needsCheck: true,
      mayBeShared: ["too-large" as const],
    },
  };

  const estimate = (estimateReason: EstimateReason): Store => ({
    ...outlined,
    lot: { ...outlined.lot!, source: "estimated", estimateReason },
  });

  it("asks the map again where it did not answer, or has the lot drawn", async () => {
    const buttons = async (): Promise<Array<string | null>> =>
      [
        ...(await screen.findByTestId("store-hint")).querySelectorAll("button"),
      ].map((b) => `${b.textContent}: ${b.dataset.variant}`);
    const silent = mount(estimate("no-map-answer"), {
      occupancy: { counted: 3, awaitsMap: true },
    });
    expect(await buttons()).toEqual([
      "Ask the map again: default",
      "Draw the lot: outline",
    ]);
    const hint = screen.getByTestId("store-hint");
    expect(hint.textContent).toMatch(/^The map did not answer/);
    expect(hint.textContent).not.toMatch(/knows no parking lot/);
    fireEvent.click(screen.getByRole("button", { name: "Ask the map again" }));
    await waitFor(() =>
      expect(silent.api.startJob).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "analyse", storeIds: [plain.id] }),
      ),
    );
    silent.unmount();
    useJobStore.setState({ jobs: {} });
    mount(estimate("not-mapped"), { occupancy: { counted: 3 } });
    expect(await buttons()).toEqual([
      "Draw the lot: default",
      "Ask the map again: outline",
    ]);
  });

  it("says that the buildings of a drawn lot are missing", async () => {
    mount(
      { ...outlined, lot: { ...outlined.lot!, source: "manual" } },
      { occupancy: { counted: 3, awaitsMap: true, withoutBuildings: 3 } },
    );
    const hint = await screen.findByTestId("store-hint");
    expect(hint.textContent).toMatch(
      /which buildings stand here, so 3 counted images cannot be used/,
    );
    expect(hint.querySelectorAll("button")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Ask the map again" }),
    ).toBeTruthy();
  });

  it.each<[string, Store, Partial<StoreOccupancy>, RegExp, string]>([
    ["found", outlined, {}, /lot is found/, "Analyse this store"],
    [
      "unmapped",
      { ...plain, lotLookup: { date: "2026-12-22", found: false } },
      {},
      /knows no parking lot/,
      "Draw the lot",
    ],
    [
      "shared",
      { ...outlined, ownLot: false },
      { counted: 3 },
      /shared/,
      "Change",
    ],
    ["unanswered", shared, { counted: 3 }, /this store alone/, "Answer"],
    [
      "assumed area",
      estimate("not-mapped"),
      { counted: 3 },
      /knows no parking lot here.*in an assumed area/,
      "Draw the lot",
    ],
    [
      "almost empty",
      { ...outlined, ownLot: true },
      { counted: 3, toConfirm: 2 },
      /^2 almost empty/,
      "Look at the image",
    ],
  ])("has one line and one button: %s", async (...row) => {
    const [, store, occupancy, text, button] = row;
    mount(store, { occupancy });
    expect((await screen.findByTestId("store-hint")).textContent).toMatch(text);
    fireEvent.click(screen.getByRole("button", { name: button }));
  });

  it("gives the reason a store failed, and waits its turn in a run", async () => {
    useJobStore.setState({ jobs: { j: job } });
    const { unmount } = mount(plain);
    expect((await screen.findByTestId("store-hint")).textContent).toMatch(
      /^That did not work here\. .*OpenStreetMap/,
    );
    unmount();
    const current = { storeId: plain.id, name: "x", phase: "outline" as const };
    const run = { ...job, state: "running" as const };
    useJobStore.setState({ jobs: { j: run } });
    const waiting = mount(plain);
    expect((await screen.findByTestId("store-hint")).textContent).toMatch(
      /has yet to reach this store/,
    );
    waiting.unmount();
    useJobStore.setState({ jobs: { j: { ...run, current } } });
    mount(plain);
    expect(await screen.findByText(/finding the parking lot$/)).toBeTruthy();
  });

  it("asks for nothing offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    mount(plain);
    expect(await screen.findByText(/^You are offline/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Analyse/ })).toBeNull();
    online.mockRestore();
  });

  it("is silent once everything is done", async () => {
    mount({ ...outlined, ownLot: true }, { occupancy: { counted: 3 } });
    await screen.findByText(/^2 images from above/);
    expect(screen.queryByTestId("store-hint")).toBeNull();
  });
});

describe("mergeImages", () => {
  it("puts the counted images among those of the archive, oldest first", () => {
    const day = scene.image.capturedAt!;
    const merged = mergeImages(
      series([scene]),
      timeline(
        [candidate(24, null), candidate(10, "2010-01-01")],
        ["wayback:24:z19"],
      ),
      outlined,
    );
    expect(merged.map((m) => m.point != null)).toEqual(
      day < "2024-06-01" ? [false, true, false] : [false, false, true],
    );
    expect(merged.find((m) => m.pending)?.image.wayback?.release).toBe(24);
    expect(mergeImages(null, null, plain)).toEqual([]);
  });
});
