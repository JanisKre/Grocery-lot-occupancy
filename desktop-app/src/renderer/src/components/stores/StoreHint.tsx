import type { TFunction } from "i18next";
import { Loader2, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  estimateReasonOf,
  lotEstimated,
  lotUnanswered,
} from "@shared/analysis/admissibility";
import type { ScanProgress } from "@shared/image-series";
import type { Job, Store, StoreOccupancy } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { useOnline } from "@renderer/hooks/use-online";
import { num } from "@renderer/lib/format";
import { phaseText } from "@renderer/lib/jobText";
import { errorReason } from "@renderer/lib/notify";
import { startAnalysis, useAnalyse } from "@renderer/lib/useAnalyse";
import { useOccupancy } from "@renderer/lib/useOccupancy";
import { useJobStore, useRunningJob } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore, type StoreAim } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/** What the app is doing at this store right now; null: nothing. */
function workingText(
  t: TFunction,
  storeId: string,
  job: Job | null,
  scan: ScanProgress | undefined,
): string | null {
  if (job?.current?.storeId === storeId) return phaseText(t, job);
  if (scan?.state === "discovering") return t("series.looking");
  if (scan?.state === "scanning")
    return t("jobs.images", {
      done: num(Math.min(scan.done + 1, scan.total)),
      total: num(scan.total),
    });
  return null;
}

type Hint =
  /** Nothing is counted: the one button that does all of it. */
  | { text: string; analyse: "start" | "again" | "waits" | "offline" }
  /** Only a person can say or draw it. */
  | { text: string; label: string; tab: "time" | "lot"; aim?: StoreAim }
  /** The map is asked again, or the lot drawn; the more useful one first. */
  | { text: string; first: "ask" | "draw"; both: boolean };

/** What is still open at a store, the first thing first; null: nothing. */
function hintOf(
  t: TFunction,
  store: Store,
  occupancy: StoreOccupancy | undefined,
  {
    failure,
    waits,
    online,
    modelMissing,
  }: {
    failure: string | undefined;
    waits: boolean;
    online: boolean;
    modelMissing: boolean;
  },
): Hint | null {
  if (occupancy?.counted) {
    if (store.ownLot === false)
      return { text: t("hint.shared"), label: t("hint.change"), tab: "lot" };
    const estimate = estimateReasonOf(store);
    if (estimate === "no-map-answer")
      return { text: t("hint.mapSilent"), first: "ask", both: true };
    if (estimate)
      return { text: t("hint.estimated"), first: "draw", both: true };
    if (occupancy.awaitsMap)
      return {
        text: t("hint.noBuildings", {
          count: occupancy.withoutBuildings,
          formatted: num(occupancy.withoutBuildings),
        }),
        first: "ask",
        both: false,
      };
    if (lotUnanswered(store))
      return { text: t("hint.ownLot"), label: t("hint.answer"), tab: "lot" };
    if (occupancy.toConfirm > 0)
      return {
        text: t("hint.absent", {
          count: occupancy.toConfirm,
          formatted: num(occupancy.toConfirm),
        }),
        label: t("hint.look"),
        tab: "time",
        aim: "confirm",
      };
    return null;
  }
  if (!store.lot && store.lotLookup)
    return { text: t("hint.unmapped"), first: "draw", both: true };
  if (waits) return { text: t("hint.waits"), analyse: "waits" };
  if (!online) return { text: t("hint.offline"), analyse: "offline" };
  if (failure != null)
    return {
      text: t("hint.failed", { reason: errorReason(failure) }),
      analyse: "again",
    };
  return {
    text: [
      t(
        store.lot && !lotEstimated(store)
          ? "hint.notCounted"
          : "hint.notStarted",
      ),
      modelMissing && t("hint.modelFirst"),
    ]
      .filter(Boolean)
      .join(" "),
    analyse: "start",
  };
}

/** One line on what is open at the store, and the one button for it. */
export function StoreHint({
  store,
}: Readonly<{ store: Store }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
  const occupancy = useOccupancy();
  const { last } = useAnalyse();
  const job = useRunningJob("analyse");
  const scan = useJobStore((s) => s.scans[store.id]);
  const openStore = useViewStore((s) => s.openStore);
  const model = useSettingsStore((s) => s.model);
  const online = useOnline();
  if (synthetic || occupancy.loading) return null;

  const row = "flex min-h-11 items-center gap-3 border-b px-4 py-1.5 text-sm";
  const working = workingText(t, store.id, job, scan);
  if (working)
    return (
      <p className={row} role="status">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
        {t("hint.working", { step: working })}
      </p>
    );
  const hint = hintOf(t, store, occupancy.byStore.get(store.id), {
    failure: last?.failures.find((f) => f.storeId === store.id)?.error,
    waits: job != null,
    online,
    modelMissing: model?.available === false,
  });
  if (!hint) return null;
  const ask = (
    <Button
      key="ask"
      size="sm"
      variant={"first" in hint && hint.first === "ask" ? "default" : "outline"}
      disabled={job != null || !online}
      onClick={() => startAnalysis([store.id])}
    >
      {t("hint.askMap")}
    </Button>
  );
  const draw = (
    <Button
      key="draw"
      size="sm"
      variant={"first" in hint && hint.first === "draw" ? "default" : "outline"}
      onClick={() => openStore(store.id, "lot", "draw")}
    >
      {t("lot.draw")}
    </Button>
  );
  return (
    <div className={row} data-testid="store-hint">
      <p className="min-w-0 flex-1">{hint.text}</p>
      {"analyse" in hint ? (
        (hint.analyse === "start" || hint.analyse === "again") && (
          <Button size="sm" onClick={() => startAnalysis([store.id])}>
            <Play />
            {t(hint.analyse === "again" ? "common.retry" : "hint.analyse")}
          </Button>
        )
      ) : "first" in hint ? (
        <div className="flex flex-wrap justify-end gap-1.5">
          {hint.first === "ask" ? ask : draw}
          {hint.both && (hint.first === "ask" ? draw : ask)}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={() => openStore(store.id, hint.tab, hint.aim)}
        >
          {hint.label}
        </Button>
      )}
    </div>
  );
}
