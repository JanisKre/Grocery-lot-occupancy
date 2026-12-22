import { Check, Circle, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { lotUnanswered } from "@shared/analysis/admissibility";
import type { Job, StoreOccupancy } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { num } from "@renderer/lib/format";
import { lotsToCheck, needsLookup } from "@renderer/lib/lotCheck";
import { errorReason, notify } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import {
  useFailedJob,
  useJobStore,
  useRunningJob,
} from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import { JobFailures } from "./JobFailures";

interface Step {
  id: "stores" | "outlines" | "lots" | "model" | "scan" | "prices";
  done: boolean;
  note: string;
  /** What failed the last time. */
  problem?: string;
  failedJob?: Job | null;
  run: () => void;
  blocked?: boolean;
  /** What only a person can do, whether or not the step is done. */
  byHand?: { text: string; label: string; run: () => void };
}

/**
 * From a list of stores to a first result in six steps, with what is done
 * and the button for what is next. Real watchlists only; it goes away when
 * everything is done or the user closes it.
 */
export function Checklist({
  byStore,
}: Readonly<{
  byStore: ReadonlyMap<string, StoreOccupancy>;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const watchlist = useWatchlistStore((s) => s.active);
  const key = useWatchlistKey();
  const { settings, model, update } = useSettingsStore();
  const start = useJobStore((s) => s.start);
  const running = useRunningJob() != null;
  const { set: setView, openStore } = useViewStore();
  const failed = {
    outlines: useFailedJob("outlines"),
    scan: useFailedJob("scan"),
  };
  const wanted =
    watchlist && !watchlist.synthetic && !settings?.checklistDismissed;
  const prices = useQuery(wanted ? key : null, () => window.api.priceStatus());
  if (!wanted || !settings || !prices.data) return null;

  const { stores } = watchlist;
  const total = stores.length;
  const outlines = stores.filter((s) => s.lot).length;
  const unmapped = stores.filter((s) => !s.lot && s.lotLookup);
  // The lots known to be shared are not counted.
  const countable = stores.filter((s) => s.lot && s.ownLot !== false);
  const counted = countable.filter(
    (s) => (byStore.get(s.id)?.counted ?? 0) > 0,
  ).length;
  const waiting = stores.filter((s) => byStore.get(s.id)?.toConfirm);
  const images = waiting.reduce(
    (sum, s) => sum + byStore.get(s.id)!.toConfirm,
    0,
  );
  const toCheck = lotsToCheck(stores);
  const flagged = toCheck.filter(lotUnanswered).length;
  const unflagged = toCheck.length - flagged;
  const tickers = [
    ...new Set(stores.flatMap((s) => (s.ticker ? [s.ticker] : []))),
  ];
  const priced = tickers.filter((ticker) =>
    prices.data?.series.some((p) => p.role === "chain" && p.symbol === ticker),
  );
  const job = (kind: "outlines" | "scan") => (): void =>
    void start(kind).catch((error: unknown) => notify.failed(error));
  const of = (done: number, all: number): string =>
    t("checklist.of", { done: num(done), total: num(all) });

  const problem = (last: Job | null): string | undefined =>
    last == null
      ? undefined
      : last.state === "failed"
        ? t("checklist.failed", { reason: errorReason(last.error) })
        : t("checklist.failedStores", {
            count: last.failed,
            formatted: num(last.failed),
          });

  const steps: Step[] = [
    {
      id: "stores",
      done: total > 0,
      note: num(total),
      run: () => setView({ addStores: "chains" }),
    },
    {
      id: "outlines",
      // A lot the map does not know is drawn by hand, or its store stays out.
      done: outlines > 0 && !stores.some(needsLookup),
      note: of(outlines, total),
      byHand:
        unmapped.length > 0
          ? {
              text: t("checklist.outlines.unmapped", {
                count: unmapped.length,
                formatted: num(unmapped.length),
              }),
              label: t("lot.draw"),
              run: () => openStore(unmapped[0].id, "lot", "draw"),
            }
          : undefined,
      problem: problem(failed.outlines),
      failedJob: failed.outlines,
      run: job("outlines"),
      blocked: running || !stores.some(needsLookup),
    },
    {
      id: "lots",
      // Thousands of lots cannot all be looked at: the step asks for those
      // that are left out until then and calls the others optional.
      done: outlines > 0 && flagged === 0,
      note:
        outlines === 0
          ? t("series.needsOutline")
          : [
              flagged > 0 &&
                t("checklist.lots.flagged", {
                  count: flagged,
                  formatted: num(flagged),
                }),
              unflagged > 0 &&
                t("checklist.lots.rest", {
                  count: unflagged,
                  formatted: num(unflagged),
                }),
            ]
              .filter(Boolean)
              .join(", "),
      run: () => openStore(toCheck[0].id, "lot"),
      blocked: flagged === 0,
    },
    {
      id: "model",
      done: model?.available ?? false,
      note: "",
      run: () => setView({ modelWizardOpen: true }),
    },
    {
      id: "scan",
      done: outlines > 0 && counted >= countable.length && images === 0,
      note:
        outlines > 0 ? of(counted, countable.length) : t("series.needsOutline"),
      byHand:
        images > 0
          ? {
              text: t("checklist.scan.absent", {
                count: images,
                formatted: num(images),
              }),
              label: t("checklist.scan.look"),
              run: () => openStore(waiting[0].id, "time", "confirm"),
            }
          : undefined,
      problem: problem(failed.scan),
      failedJob: failed.scan,
      run: job("scan"),
      blocked:
        running ||
        !model?.available ||
        outlines === 0 ||
        counted >= countable.length,
    },
    {
      id: "prices",
      done: tickers.length > 0 && priced.length === tickers.length,
      note: of(priced.length, tickers.length),
      run: () => void navigate("/settings?section=prices"),
    },
  ];
  if (steps.every((step) => step.done)) return null;
  const next = steps.find((step) => !step.done);
  // Where nothing is left for the app to do, the person's part leads on.
  const byHandOnly = (step: Step): boolean =>
    step.byHand != null && (step.done || (step.blocked === true && !running));

  return (
    <section
      aria-labelledby="checklist-title"
      className="rounded-lg border bg-card p-4"
    >
      <div className="flex items-center gap-2">
        <h2 id="checklist-title" className="flex-1 text-sm font-semibold">
          {t("checklist.title")}
        </h2>
        <HintButton
          variant="ghost"
          size="icon-xs"
          aria-label={t("checklist.dismiss")}
          onClick={() =>
            void update({ checklistDismissed: true }).catch(notify.failed)
          }
        >
          <X />
        </HintButton>
      </div>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {steps.map((step, index) => (
          <li key={step.id} className="flex flex-col gap-1.5 text-sm">
            <span className="flex items-center gap-1.5 font-medium">
              {step.done ? (
                <Check className="size-4 text-primary" aria-hidden />
              ) : (
                <Circle className="size-4 text-muted-foreground" aria-hidden />
              )}
              {num(index + 1)}. {t(`checklist.${step.id}.title`)}
              {step.done && (
                <span className="sr-only">{t("checklist.done")}</span>
              )}
            </span>
            <span className="flex-1 text-xs text-muted-foreground">
              {t(`checklist.${step.id}.text`)}
              {step.note && <span className="tabular block">{step.note}</span>}
              {step.byHand && (
                <span className="block font-medium text-foreground">
                  {step.byHand.text}
                </span>
              )}
              {!step.done && step.problem && (
                <span className="block font-medium text-destructive">
                  {step.problem}{" "}
                  {step.failedJob && <JobFailures job={step.failedJob} />}
                </span>
              )}
            </span>
            {!step.done && !byHandOnly(step) && (
              <Button
                size="xs"
                variant={step === next ? "default" : "outline"}
                className="self-start"
                disabled={step.blocked}
                onClick={step.run}
              >
                {step.problem
                  ? t("common.retry")
                  : t(`checklist.${step.id}.action`)}
              </Button>
            )}
            {step.byHand && (
              <Button
                size="xs"
                variant={
                  step === next && byHandOnly(step) ? "default" : "outline"
                }
                className="self-start"
                onClick={step.byHand.run}
              >
                {step.byHand.label}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
