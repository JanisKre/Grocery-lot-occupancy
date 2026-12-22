import {
  Car,
  ChartLine,
  ChevronRight,
  Images,
  Scale,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import type { ChainAnalysis, ChainQuarter, ReturnWindow } from "@shared/types";
import { AnalyseButton } from "@renderer/components/layout/AnalyseButton";
import { Button } from "@renderer/components/ui/button";
import { returnText } from "@renderer/lib/analysisText";
import { latestShown, usualFill } from "@renderer/lib/analysisView";
import {
  isoDate,
  num,
  percent,
  points,
  signedPercent,
  size,
} from "@renderer/lib/format";
import { useAnalyse } from "@renderer/lib/useAnalyse";
import type { ChainCounts } from "@renderer/lib/useChainCounts";
import { useViewStore } from "@renderer/store/viewStore";
import { chainLimits, type NextStep, type useNextSteps } from "./useNextSteps";

interface TileProps {
  icon: LucideIcon;
  title: string;
  /** The figure, or in a few words that there is none yet. */
  figure: string;
  /** There is no figure yet. */
  open?: boolean;
  note: React.ReactNode;
  action?: React.ReactNode;
}

/** One link of the chain: what is measured, how much, what is missing. */
function Tile({
  icon: Icon,
  title,
  figure,
  open = false,
  note,
  action,
  last = false,
}: Readonly<TileProps & { last?: boolean }>): React.JSX.Element {
  return (
    <li
      className="relative flex flex-col gap-0.5 rounded-lg border bg-card px-4 py-3"
      data-open={open || undefined}
    >
      <h3 className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {title}
      </h3>
      <p
        className={
          open ? "text-base font-medium" : "tabular text-2xl font-semibold"
        }
      >
        {figure}
      </p>
      <div className="flex-1 text-xs text-muted-foreground">{note}</div>
      {action && <div className="pt-1.5">{action}</div>}
      {!last && (
        <span
          aria-hidden
          className="absolute top-1/2 -right-[1.375rem] z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground md:flex"
        >
          <ChevronRight className="size-4" />
        </span>
      )}
    </li>
  );
}

/** The quarter with the most stores compared, while none has enough. */
function bestQuarter(quarters: readonly ChainQuarter[]): number {
  return Math.max(0, ...quarters.map((q) => q.change.n));
}

/**
 * The reasoning as four tiles: images, cars, fuller than a year ago, the
 * share after the report. Each has its figure or says what is missing, with
 * the one thing to press.
 */
export function Tiles({
  analysis,
  window: returnWindow,
  counts,
  steps,
  onOpenQuarter,
}: Readonly<{
  analysis: ChainAnalysis;
  window: ReturnWindow;
  counts: ChainCounts;
  steps: ReturnType<typeof useNextSteps>["steps"];
  onOpenQuarter: (periodEnd: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const { open: unfinished, again, running } = useAnalyse();
  const { row, quarters, prices, images, provenance } = analysis;
  const { stores: own, images: found, counted } = counts;
  const usual = usualFill(images);
  const latest = latestShown(quarters);
  const change = latest?.change.value ?? null;
  const best = bestQuarter(quarters);
  const { own: move, value: against, marketAdjusted } = latest?.return ?? {};
  const working = running != null || (unfinished > 0 && !again);
  const addStores: NextStep = {
    label: t("next.too-few-pairs"),
    run: () => setView({ addStores: "chains" }),
  };

  const cars = counted > 0 ? steps.cars : [];
  const compare = provenance.synthetic
    ? []
    : change != null
      ? []
      : own < MIN_PAIRS
        ? // Fewer stores than one quarter needs: no analysis makes up for it.
          [addStores]
        : // More stores help only once those there are done.
          working
          ? []
          : steps.change;
  // One button leads on: the analysis before everything else, then the first
  // thing missing. With nothing missing, more stores make the answer firmer.
  const open = [...cars, ...compare, ...steps.share];
  const leads = provenance.synthetic || working ? undefined : open[0];
  const againLeads = !working && unfinished > 0 && !leads;
  const more =
    provenance.synthetic || working || leads || againLeads ? [] : [addStores];
  const buttons = (list: readonly NextStep[]): React.ReactNode =>
    list.length > 0 ? (
      <div className="flex flex-wrap gap-1.5">
        {list.map((step) => (
          <Button
            key={step.label}
            size="sm"
            variant={step === leads || step === more[0] ? "default" : "outline"}
            className="h-auto min-h-8 whitespace-normal"
            disabled={step.disabled}
            onClick={step.run}
          >
            {step.label}
          </Button>
        ))}
      </div>
    ) : null;

  const tiles: TileProps[] = [
    {
      icon: Images,
      title: t("tile.images.title"),
      open: found === 0,
      figure: found > 0 ? num(found) : t("tile.images.none"),
      note:
        found > 0
          ? t("tile.images.note", {
              count: own,
              n: num(counts.pictured),
              formatted: num(own),
            })
          : t(running ? "tile.images.soon" : "tile.images.noneNote", {
              count: own,
              formatted: num(own),
            }),
      action: <AnalyseButton leads={againLeads} />,
    },
    {
      icon: Car,
      title: t("tile.cars.title"),
      open: counted === 0,
      figure: counted > 0 ? num(counts.vehicles) : t("tile.cars.none"),
      note:
        usual != null
          ? t("tile.cars.note", {
              count: counted,
              formatted: num(counted),
              usual: percent(usual),
            })
          : counted > 0
            ? t("tile.cars.unusableNote", {
                count: counted,
                formatted: num(counted),
              })
            : t("tile.cars.noneNote"),
      action: buttons(cars),
    },
    {
      icon: Scale,
      title: t("tile.change.title"),
      open: change == null,
      figure:
        change != null
          ? points(change)
          : t("tile.change.none", { n: num(best), needed: num(MIN_PAIRS) }),
      note:
        latest && change != null ? (
          <>
            {t(
              change > 0.05
                ? "tile.change.fuller"
                : change < -0.05
                  ? "tile.change.emptier"
                  : "tile.change.same",
              {
                date: isoDate(latest.periodEnd),
                stores: num(latest.change.n),
              },
            )}{" "}
            <Button
              variant="link"
              size="inline"
              className="text-xs"
              onClick={() => onOpenQuarter(latest.periodEnd)}
            >
              {t("latest.open")}
            </Button>
          </>
        ) : chainLimits(row).includes("not-known-in-time") ? (
          t("limit.not-known-in-time")
        ) : (
          t(
            own < MIN_PAIRS ? "tile.change.fewStores" : "tile.change.noneNote",
            {
              count: own,
              formatted: num(own),
              needed: num(MIN_PAIRS),
            },
          )
        ),
      action: buttons([...compare, ...more]),
    },
    {
      icon: ChartLine,
      title: t(`tile.share.title.${returnWindow}`),
      open: move == null,
      figure:
        move != null
          ? signedPercent(move)
          : t(
              row.prices == null && !prices
                ? "tile.share.none"
                : latest
                  ? "tile.share.noMove"
                  : "tile.share.ready",
            ),
      note:
        latest && move != null && against != null
          ? t("tile.share.ofQuarter", {
              date: isoDate(latest.periodEnd),
              text: marketAdjusted
                ? t(
                    against > 0.05
                      ? "tile.share.ahead"
                      : against < -0.05
                        ? "tile.share.behind"
                        : "tile.share.level",
                    {
                      market: signedPercent(move - against),
                      value: size(Math.abs(against)),
                    },
                  )
                : t("tile.share.alone"),
            })
          : row.prices == null && !prices
            ? t("tile.share.noneNote", { chain: row.chain })
            : latest
              ? returnText(t, latest.return)
              : t("tile.share.readyNote", { needed: num(MIN_PAIRS) }),
      action: buttons(steps.share),
    },
  ];

  return (
    <ol
      className="grid gap-4 sm:grid-cols-2 md:grid-cols-4"
      aria-label={t("tile.label")}
      data-testid="tiles"
      data-synthetic={provenance.synthetic || undefined}
    >
      {tiles.map((tile, index) => (
        <Tile key={tile.title} {...tile} last={index === tiles.length - 1} />
      ))}
    </ol>
  );
}
