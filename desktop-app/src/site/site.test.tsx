// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import i18n from "@renderer/i18n";
import "@renderer/test/renderWithProviders"; // the browser parts jsdom lacks
import { ThemeProvider } from "@renderer/components/theme/ThemeProvider";
import { TooltipProvider } from "@renderer/components/ui/tooltip";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { App } from "./App";
import { DEMO_WATCHLIST, demoApi } from "./demo/api";
import { DemoScene } from "./demo/scenes";
import { initialLanguage, LANGUAGES, storeLanguage } from "./language";
import {
  demoUrl,
  MAX_HEIGHT,
  readDemoMessage,
  readDemoQuery,
} from "./protocol";
import { TEXTS } from "./texts";

/** Paths of all texts, so that no language lacks one of a list. */
function shape(value: unknown, path = ""): string[] {
  if (typeof value === "string") return value.trim() ? [path] : [];
  return Object.entries(value as object).flatMap(([key, child]) =>
    shape(child, `${path}.${key}`),
  );
}

describe("website", () => {
  beforeEach(() => localStorage.clear());

  it.each(LANGUAGES)("has every text in %s", (lang) => {
    expect(shape(TEXTS[lang])).toEqual(shape(TEXTS.en));
  });

  it("starts in English whatever the browser speaks, and keeps a choice", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE", "de"]);
    expect(initialLanguage()).toBe("en");
    storeLanguage("fr");
    expect(initialLanguage()).toBe("fr");
  });

  it("changes language and colors, and the demos follow", () => {
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>,
    );
    const frames = (): string[] =>
      [...document.querySelectorAll("iframe")].map((f) => f.src);
    expect(frames()).toHaveLength(4);
    fireEvent.click(screen.getByRole("radio", { name: "Deutsch" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      TEXTS.de.title,
    );
    expect(document.documentElement.lang).toBe("de");
    fireEvent.click(screen.getByRole("button", { name: TEXTS.de.toDark }));
    for (const src of frames()) {
      expect(src).toContain("lang=de");
      expect(src).toContain("theme=dark");
    }
  });

  it("shows a demo at the height it asks for", () => {
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>,
    );
    const frame = document.querySelector("iframe")!;
    const send = (data: unknown): void =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data,
            origin: window.location.origin,
            source: frame.contentWindow,
          }),
        );
      });
    send({ type: "glo-demo-size", height: 500 });
    expect(frame.parentElement!.style.height).toBe("502px");
    expect(frame.className).toContain("opacity-0");
    send({ type: "glo-demo-ready" });
    expect(frame.className).not.toContain("opacity-0");
  });
});

describe("what page and demo say to each other", () => {
  it("reads back an address, and falls back to the defaults", () => {
    const { search } = new URL(demoUrl("link", "fr", "dark"), "https://x.test");
    expect(readDemoQuery(search)).toEqual({
      scene: "link",
      lang: "fr",
      dark: true,
    });
    expect(readDemoQuery("?scene=nope&lang=xx")).toEqual({
      scene: "app",
      lang: "en",
      dark: false,
    });
  });

  it("takes known messages only and limits the height", () => {
    expect(readDemoMessage({ type: "glo-demo-size", height: 1e6 })).toEqual({
      type: "glo-demo-size",
      height: MAX_HEIGHT,
    });
    for (const other of [null, "text", {}, { type: "glo-demo-size" }])
      expect(readDemoMessage(other)).toBeNull();
  });
});

describe("demo", () => {
  const unavailable = vi.fn(() => "not here");

  beforeEach(async () => {
    unavailable.mockClear();
    useViewStore.setState(useViewStore.getInitialState());
    useWatchlistStore.setState({ list: [], active: DEMO_WATCHLIST });
    await i18n.changeLanguage("en");
  });

  function show(scene: React.ComponentProps<typeof DemoScene>["scene"]): void {
    window.api = demoApi(unavailable);
    render(
      <TooltipProvider>
        <DemoScene scene={scene} />
      </TooltipProvider>,
    );
  }

  it("answers the result page and leads to the stores", async () => {
    show("app");
    expect(await screen.findByRole("region", { name: "Answer" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Stores" }));
    expect(await screen.findByTestId("store-view")).toBeTruthy();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it("steps through the images of one store", async () => {
    show("count");
    const caption = await screen.findByTestId("shown-image");
    const newest = caption.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Older image" }));
    await waitFor(() =>
      expect(screen.getByTestId("shown-image").textContent).not.toBe(newest),
    );
    // Alone in its frame there is no list to go back to.
    expect(
      screen.queryByRole("button", { name: i18n.t("stores.backToAll") }),
    ).toBeNull();
  });

  it("compares without a share price, and opens a quarter", async () => {
    show("compare");
    expect(
      await screen.findByText("Northfield Market: parking lots"),
    ).toBeTruthy();
    act(() =>
      useViewStore.setState({
        quarter: { ticker: "EX1", periodEnd: "2024-01-31" },
      }),
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it("never shows the coefficient without the advice line", async () => {
    show("link");
    expect(await screen.findByText(/95% interval/)).toBeTruthy();
    expect(screen.getByText(/Not investment advice/)).toBeTruthy();
  });

  it("says what works in the app only", async () => {
    const api = demoApi(unavailable);
    expect(
      await api.exportTable({} as Parameters<typeof api.exportTable>[0]),
    ).toMatchObject({ path: null });
    await expect(api.catalogue()).rejects.toThrow("not here");
    expect(unavailable).toHaveBeenCalledTimes(2);
    expect(api.onJobEvent(() => undefined)).toBeTypeOf("function");
  });
});
