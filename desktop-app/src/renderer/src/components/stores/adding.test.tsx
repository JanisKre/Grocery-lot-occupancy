// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notify } from "@renderer/lib/notify";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
  ImportIssueSchema,
  type Catalogue,
  type ImportResult,
  ExclusionReason,
} from "@shared/types";
import type { SeriesScene } from "@shared/image-series";
import { exampleInput } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useJobStore } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { AddChains } from "./AddChains";
import { AddFromFile } from "./AddFromFile";
import { MergedStoresDialog } from "./MergedStoresDialog";
import { SceneReviewForm } from "./SceneReviewForm";

beforeEach(() => {
  useWatchlistStore.setState({ list: [], active: null, revision: 0 });
  useJobStore.setState({ jobs: {} });
});

describe("AddFromFile", () => {
  it("puts every problem of a file into words", async () => {
    const { code, severity } = ImportIssueSchema.shape;
    const result: ImportResult = {
      rows: [],
      totalRows: 20,
      duplicateRows: 0,
      columns: [{ name: "Shop", field: "name", hint: "text" }],
      issues: code.options.flatMap((of, i) =>
        severity.options.map((as) => ({ row: i + 2, code: of, severity: as })),
      ),
    };
    const { container } = renderWithProviders(<AddFromFile />, {
      api: { parseCsv: async () => result },
    });
    const file = new File(["Shop\nA"], "stores.csv");
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [file] },
    });
    const lines = await screen.findAllByRole("listitem");
    expect(lines).toHaveLength(code.options.length * severity.options.length);
    expect(
      screen.getByText("1 row without a name (row 2): left out"),
    ).toBeTruthy();
    // A text that is missing shows as its key: "file.issue.…".
    expect(container.textContent).not.toMatch(/\bfile\.\w/);
  });
});

describe("stores that are there already", () => {
  const place = { name: "Kroger", address: "1 Main St", lat: 39, lon: -84 };
  const merged = [
    { ...place, address: null, lat: 39.001, index: 1, of: place },
  ];
  const row = {
    row: 2,
    name: "Kroger",
    chain: "Kroger",
    ticker: "KR",
    lat: 39,
    lon: -84,
  };
  const result = {
    rows: [row, { ...row, row: 3, lat: 39.001 }],
    totalRows: 3,
    duplicateRows: 1,
    repeats: [{ row: 4, of: 2 }],
    columns: [],
    issues: [],
  } as unknown as ImportResult;
  const list = { id: "new", name: "My stores", stores: [] } as never;
  const load = async (
    addStores: () => Promise<never>,
  ): Promise<ReturnType<typeof renderWithProviders>["api"]> => {
    const { api, container } = renderWithProviders(<AddFromFile />, {
      api: {
        parseCsv: async () => result,
        createWatchlist: async () => list,
        listWatchlists: async () => [],
        addStores,
        startJob: async () => ({ id: "j", state: "running" }) as never,
      },
    });
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [new File(["x"], "stores.csv")] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Which ones?" }));
    expect(screen.getByText("row 4 repeats row 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add and count cars" }));
    return api;
  };

  it("are named on request, in a new watchlist too", async () => {
    const warning = vi.spyOn(notify, "warning").mockReturnValue();
    const api = await load(
      async () => ({ added: [{ id: "a" }], duplicates: 1, merged }) as never,
    );
    await waitFor(() => expect(warning).toHaveBeenCalledOnce());
    expect(api.createWatchlist).toHaveBeenCalledWith(
      expect.objectContaining({ stores: [] }),
    );
    // The analysis follows without another click.
    expect(api.startJob).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "analyse", watchlistId: "new" }),
    );
    const [title, options] = warning.mock.calls[0];
    expect(title).toBe("1 store added");
    expect(options).toMatchObject({ duration: Infinity });
    options!.action!.onClick();
    const shown = useViewStore.getState().merged!;
    expect(shown).toEqual({ stores: merged, total: 1 });
    renderWithProviders(<MergedStoresDialog {...shown} total={3} />);
    expect(screen.getByText("1 Main St")).toBeTruthy();
    expect(screen.getByText("111 m")).toBeTruthy();
    expect(screen.getByText("and 2 more")).toBeTruthy();
  });

  it("leave no empty watchlist when adding fails", async () => {
    const failed = vi.spyOn(notify, "failed").mockReturnValue();
    const api = await load(async () => {
      throw new Error("WATCHLIST_FULL: x");
    });
    await waitFor(() => expect(failed).toHaveBeenCalledOnce());
    expect(api.startJob).not.toHaveBeenCalled();
    expect(api.deleteWatchlist).toHaveBeenCalledWith({ watchlistId: "new" });
    expect(useWatchlistStore.getState().active).toBeNull();
  });
});

describe("AddChains", () => {
  const chain = (ticker: string, stores: number): Catalogue["chains"][0] => ({
    ticker,
    chain: `Chain ${ticker}`,
    segment: "food_consumables",
    grocery: true,
    delistedIn: null,
    stores,
    banners: [],
    states: {},
    withoutState: stores,
  });
  const catalogue: Catalogue = {
    chains: [chain("WMT", 6000), chain("AAA", 15_000)],
    retrievedOn: "2026-12-21",
    attribution: "OpenStreetMap",
  };

  it("says before adding what does not fit, chain by chain", async () => {
    const { api } = renderWithProviders(<AddChains />, {
      api: {
        catalogue: async () => catalogue,
        sampleCatalogue: async () => ({
          stores: [],
          chains: [],
          truncated: true,
        }),
      },
    });
    // The name of a chain is all it takes to find it.
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: "aaa" } });
    expect(screen.queryByRole("checkbox", { name: /Chain WMT/ })).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
    // A sample of a chain is counted without giving an answer: said before.
    const walmart = await screen.findByRole("checkbox", { name: /Chain WMT/ });
    fireEvent.click(walmart);
    expect(screen.getByTestId("no-answer-expected")).toBeTruthy();
    fireEvent.click(walmart);
    // Nothing is chosen for the user; the one that may be enough is offered.
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Choose all Chain WMT stores",
      }),
    );
    expect(screen.getByText(/Takes about 3 to 12 days/)).toBeTruthy();
    // All stores of a large chain may give an answer; a sample does not.
    expect(screen.queryByTestId("no-answer-expected")).toBeNull();
    expect(screen.queryByTestId("cut")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Chain AAA/ }));
    expect(
      screen.getByText("Only 10,000 of the 21,000 chosen stores fit"),
    ).toBeTruthy();
    expect(screen.getByText(/^5,000 of 6,000 stores/)).toBeTruthy();
    expect(screen.getByText(/^5,000 of 15,000 stores/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Only Chain WMT" }));
    expect(screen.queryByTestId("cut")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Chain AAA/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add and count cars" }));
    expect(api.sampleCatalogue).toHaveBeenCalledWith(
      expect.objectContaining({ perChain: null, room: 10_000 }),
    );
  });
});

describe("SceneReviewForm", () => {
  const { stores, scenes } = exampleInput();
  const scene: SeriesScene = scenes.get(stores[0].id)![0];
  const form = (
    excluded: ExclusionReason | null,
    asksPresence = false,
  ): React.JSX.Element => (
    <SceneReviewForm
      watchlistId="w1"
      storeId={stores[0].id}
      scene={scene}
      excluded={excluded}
      asksPresence={asksPresence}
      onSaved={() => undefined}
    />
  );

  it("asks whether to use an image only if it can be used", () => {
    const { unmount } = renderWithProviders(form(null));
    expect(screen.getByLabelText("Use this image?")).toBeTruthy();
    unmount();
    renderWithProviders(form("too-coarse"));
    expect(screen.queryByLabelText("Use this image?")).toBeNull();
    expect(screen.getByText("Image too coarse")).toBeTruthy();
    expect(screen.getByLabelText("My count")).toBeTruthy();
  });

  it("proposes a look for snow, and shows what the AI model says when asked", async () => {
    const white = { white: 0.7, dark: 0, contrast: 30 };
    const { api, unmount } = renderWithProviders(
      <SceneReviewForm
        watchlistId="w1"
        storeId={stores[0].id}
        scene={{ ...scene, quality: white }}
        excluded={null}
        onSaved={() => undefined}
      />,
      {
        api: {
          sceneOpinion: vi.fn(async () => ({
            verdict: "snow" as const,
            model: "vision-1",
          })),
        },
      },
    );
    expect(screen.getByTestId("scene-hint").textContent).toContain("snow");
    fireEvent.click(screen.getByRole("button", { name: "Ask the AI model" }));
    await waitFor(() =>
      expect(screen.getByTestId("scene-opinion").textContent).toBe(
        "vision-1 says: snow on the lot. You decide.",
      ),
    );
    expect(api.reviewScene).not.toHaveBeenCalled();
    unmount();
    // No proposal for an image the app already leaves out.
    renderWithProviders(form("too-coarse"));
    expect(screen.queryByTestId("scene-hint")).toBeNull();
  });

  it("asks of an almost empty image whether the store was there", async () => {
    const { api } = renderWithProviders(form("store-maybe-absent", true));
    expect(screen.getByText("Was the store already here?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, it was here" }));
    await waitFor(() =>
      expect(api.reviewScene).toHaveBeenLastCalledWith(
        expect.objectContaining({ review: { storePresent: true } }),
      ),
    );
    const notYet = screen.getByRole<HTMLButtonElement>("button", {
      name: "Not open yet",
    });
    await waitFor(() => expect(notYet.disabled).toBe(false));
    fireEvent.click(notYet);
    await waitFor(() =>
      expect(api.reviewScene).toHaveBeenLastCalledWith(
        expect.objectContaining({ review: { excluded: "not-open-yet" } }),
      ),
    );
  });

  it("keeps that answer when something else is saved, until undone", async () => {
    const review = { storePresent: true as const, reviewedAt: "2026-12-22" };
    const { api } = renderWithProviders(
      <SceneReviewForm
        watchlistId="w1"
        storeId={stores[0].id}
        scene={{ ...scene, review }}
        excluded={null}
        onSaved={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText("My count"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.reviewScene).toHaveBeenLastCalledWith(
        expect.objectContaining({
          review: { storePresent: true, handCount: 3 },
        }),
      ),
    );
    const undo = screen.getByRole<HTMLButtonElement>("button", {
      name: "Undo",
    });
    await waitFor(() => expect(undo.disabled).toBe(false));
    fireEvent.click(undo);
    await waitFor(() =>
      expect(api.reviewScene).toHaveBeenLastCalledWith(
        expect.objectContaining({ review: { handCount: 3 } }),
      ),
    );
  });
});
