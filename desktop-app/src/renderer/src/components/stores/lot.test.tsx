// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { lotUnanswered } from "@shared/analysis/admissibility";
import type { LotCandidates } from "@shared/ipc-schema/lots";
import type { Store, StorePatch } from "@shared/types";
import { exampleInput } from "@renderer/test/exampleApi";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { lotsToCheck, needsLotCheck, toAnswer } from "@renderer/lib/lotCheck";
import { NO_DRAFT, StoreLotPanel, type LotDraft } from "./StoreLotPanel";

const base = exampleInput().stores[0];
const store = (change: Partial<Store>): Store => ({
  ...base,
  source: "catalogue",
  ownLot: undefined,
  lot: { ...base.lot!, source: "osm", needsCheck: true },
  ...change,
});

const flaggedLot = {
  ...base.lot!,
  source: "osm" as const,
  needsCheck: true,
  mayBeShared: ["shops-in-building" as const],
};

describe("lotCheck", () => {
  it("asks until the lot is known to be shared, or own and well drawn", () => {
    expect(needsLotCheck(store({}))).toBe(true);
    expect(needsLotCheck(store({ ownLot: true }))).toBe(true);
    expect(needsLotCheck(store({ ownLot: false }))).toBe(false);
    expect(needsLotCheck(store({ lot: undefined }))).toBe(false);
    const drawn = { ...base.lot!, needsCheck: false };
    expect(needsLotCheck(store({ lot: drawn }))).toBe(true);
    expect(needsLotCheck(store({ lot: drawn, ownLot: true }))).toBe(false);
    expect(lotsToCheck([store({ ownLot: false }), store({})])).toHaveLength(1);
  });

  it("puts the lots that are probably shared first, until answered", () => {
    const plain = store({ id: "plain" });
    const shared = store({ id: "shared", lot: flaggedLot });
    expect(lotsToCheck([plain, shared]).map((s) => s.id)).toEqual([
      "shared",
      "plain",
    ]);
    expect(lotUnanswered({ ...shared, ownLot: true })).toBe(false);
  });
});

describe("StoreLotPanel", () => {
  const save = vi.fn(async (_patch: StorePatch) => true);
  const panel = (
    of: Store,
    draft: LotDraft = NO_DRAFT,
    setDraft = vi.fn(),
  ): {
    setDraft: typeof setDraft;
    onNext: ReturnType<typeof vi.fn>;
    unmount: () => void;
  } => {
    const onNext = vi.fn();
    const { unmount } = renderWithProviders(
      <StoreLotPanel
        store={of}
        draft={draft}
        setDraft={setDraft}
        save={save}
        loadCandidates={vi.fn()}
        readOnly={false}
        toCheck={2}
        onNext={onNext}
      />,
    );
    return { setDraft, onNext, unmount };
  };

  it("asks for the own lot before the outline and leads to the next", () => {
    const { onNext } = panel(store({}));
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings[0].textContent).toBe(
      "Does this lot belong to this store alone?",
    );
    fireEvent.click(screen.getByRole("radio", { name: /^Yes/ }));
    expect(save).toHaveBeenLastCalledWith({ ownLot: true });
    fireEvent.click(screen.getByRole("button", { name: /Next lot.*2 left/ }));
    expect(onNext).toHaveBeenCalledOnce();
  });

  it("shows the spaces on the map beside the capacity, never as it", () => {
    const lot = {
      ...base.lot!,
      source: "osm" as const,
      areaSqm: 3_000,
      mappedSpaces: [
        { origin: "capacity-tag" as const, spaces: 100, date: "2026-12-23" },
        { origin: "counted" as const, spaces: 90, date: "2026-12-23" },
      ],
    };
    const view = panel(store({ lot }));
    expect(screen.getByText("Spaces on the map")).toBeTruthy();
    expect(screen.getByText(/100 spaces, the same as/)).toBeTruthy();
    expect(screen.getByText(/90 spaces, .10% against/)).toBeTruthy();
    expect(screen.getByText("about 100 spaces")).toBeTruthy();
    view.unmount();
    panel(store({}));
    expect(screen.queryByText("Spaces on the map")).toBeNull();
  });

  it("says why a lot is probably shared", () => {
    panel(store({ lot: flaggedLot }));
    expect(screen.getByText("Probably shared with other shops")).toBeTruthy();
    expect(screen.getByText(/building holds several shops/)).toBeTruthy();
    expect(screen.getByText(/enters no figure until you answer/)).toBeTruthy();
  });

  it("keeps the question open after the outline is confirmed", () => {
    panel(store({ lot: { ...flaggedLot, needsCheck: false } }));
    expect(screen.getByText(/The question above is still open/)).toBeTruthy();
  });

  it("asks the map first about an area it did not answer for", () => {
    const lot = {
      ...base.lot!,
      source: "estimated" as const,
      estimateReason: "no-map-answer" as const,
      needsCheck: true,
    };
    panel(store({ lot }));
    expect(screen.getByText(/^The map did not answer/)).toBeTruthy();
    const variant = (name: string): string | undefined =>
      screen.getByRole("button", { name }).dataset.variant;
    expect(variant("Ask the map again")).toBe("default");
    expect(variant("Draw the lot")).toBe("outline");
    expect(toAnswer(store({ lot }), undefined)).toBeNull();
    expect(
      toAnswer(
        store({ lot: { ...lot, estimateReason: "not-mapped" } }),
        undefined,
      ),
    ).toEqual({ tab: "lot", aim: "draw" });
  });

  it("lets an assumed area only be drawn, never confirmed", () => {
    const assumed = store({
      lot: {
        ...base.lot!,
        source: "estimated",
        estimateReason: "not-mapped",
        needsCheck: true,
      },
    });
    const { setDraft, unmount } = panel(assumed);
    expect(
      screen.queryByRole("button", { name: "Outline is right" }),
    ).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Earlier outlines")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Draw the lot" }));
    expect(setDraft).toHaveBeenLastCalledWith({ ...NO_DRAFT, tool: "draw" });
    fireEvent.click(
      screen.getByRole("button", { name: "Start from the assumed area" }),
    );
    const draft: LotDraft = setDraft.mock.lastCall![0];
    expect(draft).toMatchObject({ tool: "edit", polygon: base.lot!.polygon });
    unmount();

    const saveButton = (): HTMLButtonElement =>
      screen.getByRole("button", { name: "Save outline" });
    const unchanged = panel(assumed, draft);
    expect(saveButton().disabled).toBe(true);
    unchanged.unmount();
    const polygon = structuredClone(base.lot!.polygon);
    (polygon.coordinates[0][1] as number[])[0] += 0.0001;
    panel(assumed, { ...draft, polygon });
    expect(saveButton().disabled).toBe(false);
  });

  it("warns while the suggested areas are picked, not for others", () => {
    const candidate = {
      osm: "way/1",
      polygon: base.lot!.polygon,
      suggested: true,
    } as LotCandidates["candidates"][number];
    const draft: LotDraft = {
      ...NO_DRAFT,
      tool: "pick",
      candidates: {
        building: null,
        candidates: [candidate],
        mayBeShared: ["too-large"],
        attribution: "x",
      },
      picked: new Set(["way/1"]),
    };
    const view = panel(store({ lot: undefined }), draft);
    expect(screen.getByText(/Unusually large lot/)).toBeTruthy();
    view.unmount();
    panel(store({ lot: undefined }), { ...draft, picked: new Set() });
    expect(screen.queryByText(/Unusually large lot/)).toBeNull();
  });

  it("offers to draw the own part of a shared lot, which is then its own", async () => {
    const { setDraft } = panel(store({ ownLot: false }));
    expect(
      screen.queryByRole("button", { name: "Outline is right" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /only this store/ }));
    const draft: LotDraft = {
      ...setDraft.mock.calls[0][0],
      polygon: base.lot!.polygon,
    };
    expect(draft.tool).toBe("draw");
    panel(store({ ownLot: false }), draft);
    fireEvent.click(screen.getByRole("button", { name: "Save outline" }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({
        lot: { polygon: base.lot!.polygon },
        ownLot: true,
      }),
    );
  });
});
