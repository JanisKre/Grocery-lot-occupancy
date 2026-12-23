import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  estimateReasonOf,
  lotEstimated,
  lotUnanswered,
} from "@shared/analysis/admissibility";
import type {
  ChainQuarter,
  ChainRow,
  EstimateLimit,
  PriceSeriesInfo,
} from "@shared/types";
import { num } from "@renderer/lib/format";
import { jumpsToCheck } from "@renderer/lib/priceJumps";
import { startAnalysis } from "@renderer/lib/useAnalyse";
import { useOccupancy } from "@renderer/lib/useOccupancy";
import { useRunningJob } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

const LIMIT_OF_GAP: Record<NonNullable<ChainRow["gap"]>, EstimateLimit> = {
  "no-ticker": "no-ticker",
  "no-fiscal-calendar": "no-fiscal-calendar",
  "no-outlines": "no-outlines",
  // Nothing counted, or nothing of it usable: "no usable image" is both.
  "no-images": "images-left-out",
  "no-pairs": "too-few-pairs",
  "no-prices": "no-prices",
};

/**
 * What a chain still needs, the first thing first. In a window without a
 * test the main process names no limits; the gap still says what is missing.
 */
export function chainLimits(row: ChainRow): EstimateLimit[] {
  if (row.limits.length > 0) return row.limits;
  return row.gap ? [LIMIT_OF_GAP[row.gap]] : [];
}

export interface NextStep {
  label: string;
  run: () => void;
  /** Not possible while an analysis runs. */
  disabled?: boolean;
}

/**
 * The way out of each thing a chain lacks, apart from the analysis itself,
 * at the step it belongs to, the more useful of two first; and what keeps
 * single quarters or stores out beside it.
 */
export function useNextSteps(
  row: ChainRow,
  quarters: readonly ChainQuarter[],
  market: PriceSeriesInfo | null,
  /** With an answer there are no steps: every way out goes beside its line. */
  answered: boolean,
): {
  steps: { cars: NextStep[]; change: NextStep[]; share: NextStep[] };
  leftOut: Array<{ text: string; steps: NextStep[] }>;
} {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { set, openStore } = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores);
  const { byStore } = useOccupancy();
  const running = useRunningJob("analyse") != null;
  const ticker = row.ticker ?? "";
  const limits = chainLimits(row);

  const own = stores?.filter((s) => s.ticker === row.ticker) ?? [];
  const silent = own.filter((s) => byStore.get(s.id)?.awaitsMap);
  const unmapped = own.filter((s) => estimateReasonOf(s) === "not-mapped");
  const unanswered = own.find(lotUnanswered);
  const answer: NextStep | undefined = unanswered && {
    label: t("next.lot-unanswered"),
    run: () => openStore(unanswered.id, "lot"),
  };
  const askMap = (of: typeof own): NextStep => ({
    label: t("hint.askMap"),
    run: () => startAnalysis(of.map((s) => s.id)),
    disabled: running,
  });
  const drawLot = (of: typeof own): NextStep[] => {
    const first = of.find(lotEstimated);
    return first
      ? [
          {
            label: t("lot.draw"),
            run: () => openStore(first.id, "lot", "draw"),
          },
        ]
      : [];
  };
  const ofUnmapped = [...drawLot(unmapped), askMap(unmapped)];
  // Without a click by hand first; then what one answer or one drawing does.
  const cars = (): NextStep[] => {
    if (silent.length > 0) return [askMap(silent), ...drawLot(silent)];
    if (answer) return [answer];
    if (unmapped.length > 0) return ofUnmapped;
    if (limits.includes("images-left-out"))
      return [
        {
          label: t("next.images-left-out"),
          run: () => {
            set({ storesView: "table", selectedStoreId: null });
            void navigate("/stores");
          },
        },
      ];
    return [];
  };

  const change = (): NextStep[] => {
    if (limits.includes("too-few-pairs"))
      return [
        {
          label: t("next.too-few-pairs"),
          run: () => set({ addStores: "chains" }),
        },
      ];
    if (limits.includes("not-known-in-time"))
      return [
        {
          label: t("next.not-known-in-time"),
          run: () => set({ knowledge: "hindsight" }),
        },
      ];
    return [];
  };

  const jumps = jumpsToCheck(row, market);
  const checkJumps: NextStep | undefined = jumps
    ? {
        label: t("jumps.open", { count: jumps.open }),
        run: () =>
          set({ priceJumps: { symbol: jumps.symbol, role: jumps.role } }),
      }
    : undefined;
  const undecided = quarters.findLast(
    (q) => q.announcementStatus === "pick" && !q.announcement,
  );
  const share = (): NextStep[] => {
    if (limits.includes("no-prices"))
      return [
        {
          label: t("next.no-prices"),
          run: () => set({ priceImport: { symbol: ticker, role: "chain" } }),
        },
      ];
    if (limits.includes("no-report") && undecided)
      return [
        {
          label: t("quarter.pickReport"),
          run: () =>
            set({ quarter: { ticker, periodEnd: undecided.periodEnd } }),
        },
      ];
    if (
      checkJumps &&
      (row.jumpQuarters > 0 || limits.includes("prices-incomplete"))
    )
      return [checkJumps];
    if (limits.includes("prices-incomplete"))
      return [
        {
          label: t("next.prices-incomplete"),
          run: () => void navigate("/settings?section=prices"),
        },
      ];
    return [];
  };

  const steps = { cars: cars(), change: change(), share: share() };
  const count = (n: number): { count: number; formatted: string } => ({
    count: n,
    formatted: num(n),
  });
  return {
    steps,
    // The way out stands at its step; here only where another one does.
    leftOut: [
      row.jumpQuarters > 0 && {
        text: t("jumps.quarters", count(row.jumpQuarters)),
        steps:
          checkJumps && (answered || !steps.share.includes(checkJumps))
            ? [checkJumps]
            : [],
      },
      silent.length > 0 && {
        text: t("stores.mapSilent", count(silent.length)),
        steps: answered ? [askMap(silent)] : [],
      },
      unmapped.length > 0 && {
        text: t("lot.estimatedStores", count(unmapped.length)),
        steps: answered || silent.length > 0 || answer ? ofUnmapped : [],
      },
      row.stores.lotUnanswered > 0 && {
        text: t("lot.unanswered", count(row.stores.lotUnanswered)),
        steps:
          answer && (answered || !steps.cars.includes(answer)) ? [answer] : [],
      },
    ].filter((line) => line !== false),
  };
}
