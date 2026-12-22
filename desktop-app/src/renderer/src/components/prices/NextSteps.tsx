import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { lotUnanswered } from "@shared/analysis/admissibility";
import type {
  ChainQuarter,
  ChainRow,
  EstimateLimit,
  PriceSeriesInfo,
} from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { num } from "@renderer/lib/format";
import { needsLookup } from "@renderer/lib/lotCheck";
import { notify } from "@renderer/lib/notify";
import { jumpsToCheck } from "@renderer/lib/priceJumps";
import { useJobStore, useRunningJob } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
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

/** The way out of each limit as a button; the first one stands out. */
export function NextSteps({
  row,
  quarters,
  market,
}: Readonly<{
  row: ChainRow;
  quarters: readonly ChainQuarter[];
  market: PriceSeriesInfo | null;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const ticker = row.ticker ?? "";
  const jumps = jumpsToCheck(row, market);
  const checkJumps = (): void => {
    if (jumps) set({ priceJumps: { symbol: jumps.symbol, role: jumps.role } });
  };
  const undecided = quarters.findLast(
    (q) => q.announcementStatus === "pick" && !q.announcement,
  );
  const navigate = useNavigate();
  const { set, openStore } = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores);
  const own = (stores ?? []).filter((s) => s.ticker === row.ticker);
  const toDraw = own.some(needsLookup) ? null : own.find((s) => !s.lot);
  const unanswered = own.find(lotUnanswered);
  const start = useJobStore((s) => s.start);
  const running = useRunningJob() != null;
  const modelReady = useSettingsStore((s) => s.model?.available ?? false);
  const job = (kind: "outlines" | "scan"): void =>
    void start(kind).catch((error: unknown) => notify.failed(error));

  const actions: Partial<
    Record<EstimateLimit, { label?: string; job?: boolean; run: () => void }>
  > = {
    "no-outlines": toDraw
      ? {
          label: t("next.draw"),
          run: () => openStore(toDraw.id, "lot", "draw"),
        }
      : { job: true, run: () => job("outlines") },
    "not-counted": modelReady
      ? { job: true, run: () => void navigate("/occupancy") }
      : {
          label: t("next.no-model"),
          run: () => set({ modelWizardOpen: true }),
        },
    "images-left-out": { run: () => void navigate("/occupancy") },
    "too-few-pairs": { run: () => set({ addStores: "chains" }) },
    "not-known-in-time": { run: () => set({ knowledge: "hindsight" }) },
    "no-prices": {
      run: () => set({ priceImport: { symbol: ticker, role: "chain" } }),
    },
    "no-report": undecided && {
      label: t("quarter.pickReport"),
      run: () => set({ quarter: { ticker, periodEnd: undecided.periodEnd } }),
    },
    "prices-incomplete": jumps
      ? { label: t("jumps.open", { count: jumps.open }), run: checkJumps }
      : { run: () => void navigate("/settings?section=prices") },
  };
  const steps = chainLimits(row).flatMap((limit) => {
    const action = actions[limit];
    return action ? [{ limit, ...action }] : [];
  });
  // What keeps quarters or stores out, beside or instead of a limit.
  const leftOut: Array<{ text: string; label?: string; run?: () => void }> = [];
  if (row.jumpQuarters > 0)
    leftOut.push({
      text: t("jumps.quarters", {
        count: row.jumpQuarters,
        formatted: num(row.jumpQuarters),
      }),
      ...(jumps &&
        !steps.some((step) => step.limit === "prices-incomplete") && {
          label: t("jumps.open", { count: jumps.open }),
          run: checkJumps,
        }),
    });
  if (row.stores.lotUnanswered > 0)
    leftOut.push({
      text: t("lot.unanswered", {
        count: row.stores.lotUnanswered,
        formatted: num(row.stores.lotUnanswered),
      }),
      ...(unanswered && {
        label: t("store.checkOutline"),
        run: () => openStore(unanswered.id, "lot"),
      }),
    });
  const waiting = running && steps.some((step) => step.job);
  return (
    <>
      {steps.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 text-sm"
          data-testid="next-steps"
        >
          <span className="font-medium">{t("next.label")}</span>
          {steps.map((step, index) => (
            <Button
              key={step.limit}
              size="xs"
              variant={index === 0 ? "default" : "outline"}
              disabled={step.job && running}
              onClick={step.run}
            >
              {step.label ?? t(`next.${step.limit}`)}
            </Button>
          ))}
          {waiting && (
            <span className="text-xs text-muted-foreground">
              {t("next.running")}
            </span>
          )}
        </div>
      )}
      {leftOut.length > 0 && (
        <ul className="space-y-1 text-sm" data-testid="left-out">
          {leftOut.map(({ text, label, run }) => (
            <li key={text} className="flex flex-wrap items-center gap-2">
              {text}
              {run && (
                <Button size="xs" variant="outline" onClick={run}>
                  {label}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
