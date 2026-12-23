import {
  analysisApi,
  exampleInput,
  exampleWatchlist,
} from "@renderer/test/exampleApi";
import type { Watchlist } from "@shared/types";

type Api = Window["api"];

export const DEMO_WATCHLIST: Watchlist = exampleWatchlist(exampleInput());

/**
 * The preload API of the demo: the app's own analysis, worked out in the
 * browser from its synthetic example. Whatever needs the computer (files,
 * network, detector) calls `unavailable`, which tells the visitor so, and
 * ends as if the user had cancelled, or fails with the same words.
 */
export function demoApi(unavailable: () => string): Api {
  const input = exampleInput();
  const answers: Partial<Api> = {
    ...analysisApi(input),
    getSeries: async ({ storeId }) => ({
      scenes: [...(input.scenes.get(storeId) ?? [])],
      discoveredAt: input.now,
      scan: null,
    }),
    // The example draws its cars and has no boxes to show.
    sceneBoxes: async () => null,
    captureView: async () => {
      unavailable();
      return { ok: false, path: null };
    },
    exportTable: async () => {
      unavailable();
      return { path: null, rows: 0, withheld: 0 };
    },
  };
  return new Proxy(answers as Api, {
    get(target, key) {
      if (key in target) return target[key as keyof Api];
      if (typeof key === "symbol" || key === "then") return undefined;
      // A subscription that never hears anything.
      if (/^on[A-Z]/.test(key)) return () => () => undefined;
      return async () => {
        throw new Error(unavailable());
      };
    },
  });
}
