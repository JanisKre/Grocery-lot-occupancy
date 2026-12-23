import { create } from "zustand";
import { errorCode } from "@shared/errors";
import {
  DEFAULT_MARKET_SYMBOL,
  type PriceProvider,
  type PriceRole,
  type PriceSeriesInfo,
  type Watchlist,
} from "@shared/types";
import i18n from "@renderer/i18n";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { num } from "./format";
import { errorReason, notify } from "./notify";

/** The providers by name, and where a key is to be had. */
export const PRICE_PROVIDERS: Record<
  PriceProvider,
  { name: string; keyUrl: string }
> = {
  twelvedata: {
    name: "Twelve Data",
    keyUrl: "https://twelvedata.com/register",
  },
  eodhd: { name: "EODHD", keyUrl: "https://eodhd.com/register" },
};

export interface PriceItem {
  symbol: string;
  role: PriceRole;
}

/** Everything the figures of a list need: its chains and the market. */
export function priceItems(
  watchlist: Watchlist | null,
  series: readonly PriceSeriesInfo[],
): PriceItem[] {
  const own = watchlist?.synthetic ? [] : (watchlist?.stores ?? []);
  const tickers = new Set(own.flatMap((s) => s.ticker ?? []));
  return [
    {
      symbol:
        series.find((s) => s.role === "market")?.symbol ??
        DEFAULT_MARKET_SYMBOL,
      role: "market",
    },
    ...[...tickers]
      .sort()
      .map((symbol) => ({ symbol, role: "chain" as const })),
  ];
}

/** Whether prices are being loaded; one run at a time. */
export const usePriceLoad = create<{ running: boolean }>(() => ({
  running: false,
}));

const TOAST = "price-load";

/**
 * Loads one series after the other and says how far it is, whichever page is
 * open. A ticker the provider does not have is named at the end; anything
 * else that fails would fail for the rest too and stops the run.
 */
export async function loadPrices(items: readonly PriceItem[]): Promise<void> {
  if (usePriceLoad.getState().running || items.length === 0) return;
  usePriceLoad.setState({ running: true });
  const t = i18n.t.bind(i18n);
  const unknown: string[] = [];
  let done = 0;
  try {
    for (const [index, { symbol, role }] of items.entries()) {
      notify.progress(
        t("prices.loading", {
          symbol,
          at: num(index + 1),
          total: num(items.length),
        }),
        {
          id: TOAST,
          // The free plan of the provider answers 8 requests a minute.
          description: items.length > 8 ? t("prices.loadingSlow") : undefined,
        },
      );
      try {
        await window.api.fetchPrices({ symbol, role });
      } catch (error) {
        if (errorCode(error) === "PRICE_SYMBOL_UNKNOWN") {
          unknown.push(symbol);
          continue;
        }
        notify.error(t("prices.fetchFailed", { symbol }), {
          id: TOAST,
          description: `${errorReason(error)} ${t("prices.fetchedBefore", { count: done })}`,
        });
        return;
      }
      done += 1;
      useWatchlistStore.getState().touch();
    }
    if (unknown.length > 0)
      notify.warning(t("prices.fetched", { count: done }), {
        id: TOAST,
        description: t("prices.notListed", { symbols: unknown.join(", ") }),
        duration: 20_000,
      });
    else notify.success(t("prices.fetched", { count: done }), { id: TOAST });
  } finally {
    usePriceLoad.setState({ running: false });
  }
}
