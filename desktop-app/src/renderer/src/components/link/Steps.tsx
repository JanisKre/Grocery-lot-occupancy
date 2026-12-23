import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type { ChainAnalysis, ChainQuarter } from "@shared/types";
import { AnalyseButton } from "@renderer/components/layout/AnalyseButton";
import { Button } from "@renderer/components/ui/button";
import { num } from "@renderer/lib/format";
import { useAnalyse } from "@renderer/lib/useAnalyse";
import type { ChainCounts } from "@renderer/lib/useChainCounts";
import { cn } from "@renderer/lib/utils";
import { useViewStore } from "@renderer/store/viewStore";
import { chainLimits, type NextStep, type useNextSteps } from "./useNextSteps";

interface StepProps {
  title: string;
  /** Nothing is missing here. */
  done: boolean;
  note: string;
  action?: React.ReactNode;
}

/** One thing the answer needs: done, or what is missing and what to press. */
function Step({
  number,
  title,
  done,
  note,
  action,
}: Readonly<StepProps & { number: number }>): React.JSX.Element {
  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
      data-open={!done || undefined}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
          done && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {done ? <Check className="size-4" /> : num(number)}
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="tabular text-sm text-muted-foreground">{note}</p>
      </div>
      {action}
    </li>
  );
}

/** The quarter with the most stores compared, while none has enough. */
function bestQuarter(quarters: readonly ChainQuarter[]): number {
  return Math.max(0, ...quarters.map((q) => q.change.n));
}

/**
 * While there is no answer: the three things it needs, in order, with one
 * main button for the first that is missing.
 */
export function Steps({
  analysis,
  counts,
  steps,
}: Readonly<{
  analysis: ChainAnalysis;
  counts: ChainCounts;
  steps: ReturnType<typeof useNextSteps>["steps"];
}>): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const { open: unfinished, again, running, last } = useAnalyse();
  const { row, quarters, prices, provenance } = analysis;
  const { stores: own, counted } = counts;
  const { synthetic } = provenance;
  const compared = quarters.some((q) => q.change.value != null);
  const comparable = quarters.filter((q) => q.change.value != null).length;
  const best = bestQuarter(quarters);
  const priced = row.prices != null || prices != null;
  // The chosen measure of fill itself can be what leaves the images out.
  const byMeasure = (["no-scene-peer", "day-effect-unknown"] as const).find(
    (reason) => (provenance.excluded[reason] ?? 0) > 0,
  );
  const working = running != null || (unfinished > 0 && !again);
  const addStores: NextStep = {
    label: t("next.too-few-pairs"),
    run: () => setView({ addStores: "chains" }),
  };

  const cars = counted > 0 ? steps.cars : [];
  const compare = synthetic
    ? []
    : !compared && own < MIN_PAIRS
      ? // Fewer stores than one quarter needs: no analysis makes up for it.
        [addStores]
      : // More stores help only once those there are done.
        working
        ? []
        : steps.change;
  // One button leads on: the counting before everything else, then the first
  // thing missing. With nothing missing, more stores lead to an answer.
  const missing = [...cars, ...compare, ...steps.share];
  const leads = synthetic || working ? undefined : missing[0];
  const againLeads = !working && unfinished > 0 && !leads;
  const more =
    synthetic || working || leads || againLeads || last?.state === "failed"
      ? []
      : [addStores];
  const buttons = (list: readonly NextStep[]): React.ReactNode =>
    list.length > 0 ? (
      <div className="flex flex-wrap gap-1.5">
        {list.map((step) => (
          <Button
            key={step.label}
            size="sm"
            variant={step === leads || step === more[0] ? "default" : "outline"}
            disabled={step.disabled}
            onClick={step.run}
          >
            {step.label}
          </Button>
        ))}
      </div>
    ) : null;

  const items: StepProps[] = [
    {
      title: t("tile.cars.title"),
      done: counted > 0 && cars.length === 0 && !working,
      note:
        counted === 0
          ? t(running ? "tile.cars.soon" : "tile.cars.noneNote")
          : [
              t("tile.cars.images", {
                cars: num(counts.vehicles),
                images: num(counted),
                count: counted,
              }),
              cars.length > 0 &&
                t("tile.cars.unusableNote", {
                  count: counted,
                }),
            ]
              .filter(Boolean)
              .join(". "),
      action: (
        <>
          <AnalyseButton leads={againLeads} />
          {buttons(cars)}
        </>
      ),
    },
    {
      title: t("tile.change.title"),
      done: compared && compare.length === 0 && more.length === 0,
      note: compared
        ? t("tile.change.some", {
            count: comparable,
            formatted: num(comparable),
          })
        : chainLimits(row).includes("not-known-in-time")
          ? t("limit.not-known-in-time")
          : counted === 0 && own >= MIN_PAIRS
            ? t("tile.change.later")
            : byMeasure
              ? t("measure.leavesOut", {
                  n: num(best),
                  needed: num(MIN_PAIRS),
                  reason: t(`exclusion.${byMeasure}`),
                })
              : `${t("tile.change.none", { n: num(best), needed: num(MIN_PAIRS) })} ${t(
                  own < MIN_PAIRS
                    ? "tile.change.fewStores"
                    : "tile.change.noneNote",
                  { count: own, formatted: num(own), needed: num(MIN_PAIRS) },
                )}`,
      action: buttons([...compare, ...more]),
    },
    {
      title: t("tile.share.title"),
      done: priced && steps.share.length === 0,
      note: priced
        ? t("tile.share.ready")
        : t("tile.share.noneNote", { chain: row.chain }),
      action: buttons(steps.share),
    },
  ];

  return (
    <ol
      className="divide-y rounded-lg border bg-card px-4"
      aria-label={t("tile.label")}
      data-testid="steps"
    >
      {items.map((item, index) => (
        <Step key={item.title} number={index + 1} {...item} />
      ))}
    </ol>
  );
}
