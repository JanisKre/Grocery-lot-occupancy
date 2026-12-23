import { useId, useState } from "react";
import { FlagTriangleRight, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_EFFECT_STORES } from "@shared/analysis/day-effects";
import {
  FILL_BASES,
  RETURN_WINDOWS,
  type FillBasis,
  type Store,
  type StudyStatus,
} from "@shared/types";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { SelectField } from "@renderer/components/common/SelectField";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Label } from "@renderer/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import { Switch } from "@renderer/components/ui/switch";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { num } from "@renderer/lib/format";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/**
 * The measures of fill a store list cannot have: a usual weekday takes ten
 * stores, a comparison within an image a second listed chain.
 */
function measuresOff(stores: readonly Store[]): FillBasis[] {
  const listed = stores.filter((s) => s.ticker);
  return [
    ...(listed.length < MIN_EFFECT_STORES ? (["day-adjusted"] as const) : []),
    ...(new Set(listed.map((s) => s.ticker)).size < 2
      ? (["scene-adjusted"] as const)
      : []),
  ];
}

/** Fill as counted, less what the day explains, or against the neighbors. */
function MeasureChoice(): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const { measure, set } = useViewStore();
  const stores = useWatchlistStore((s) => s.active?.stores) ?? [];
  const off = measuresOff(stores);
  return (
    <div className="space-y-1.5">
      <p className="font-medium">{t("measure.title")}</p>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={measure}
        aria-label={t("measure.title")}
        aria-describedby={id}
        onValueChange={(value) => {
          const next = FILL_BASES.find((basis) => basis === value);
          if (next) set({ measure: next });
        }}
      >
        {FILL_BASES.map((basis) => (
          <ToggleGroupItem
            key={basis}
            value={basis}
            className="px-3"
            disabled={off.includes(basis)}
          >
            {t(`measure.option.${basis}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p id={id} className="text-xs text-muted-foreground">
        {[
          t(`measure.help.${measure}`),
          ...off.map((basis) =>
            t(`measure.off.${basis}`, { n: num(MIN_EFFECT_STORES) }),
          ),
        ].join(" ")}
      </p>
    </div>
  );
}

/**
 * How the figures are worked out: which share move, which images, which fill,
 * which quarters. Behind one button, since the page answers without it.
 */
export function AnalysisControls(): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const { showThin, set } = useViewStore();
  const { window: returnWindow, knowledge } = useAnalysisSettings();
  const knownOff = returnWindow === "quarter";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <SlidersHorizontal />
          {t("controls.title")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[29rem] max-w-[calc(100vw-1rem)] space-y-4 p-4 text-sm"
        aria-label={t("controls.title")}
      >
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-window`}>{t("controls.window")}</Label>
          <SelectField
            id={`${id}-window`}
            value={returnWindow}
            className="w-full"
            options={RETURN_WINDOWS.map((value) => ({
              value,
              label: t(`analysis.window.${value}`),
            }))}
            onChange={(value) => set({ window: value })}
          />
          <p className="text-xs text-muted-foreground">
            {t(`analysis.windowHelp.${returnWindow}`)}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="font-medium">{t("controls.knowledge")}</p>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={knowledge}
            aria-label={t("controls.knowledge")}
            aria-describedby={`${id}-known`}
            onValueChange={(value) => {
              if (value === "hindsight" || value === "known")
                set({ knowledge: value });
            }}
          >
            <ToggleGroupItem value="hindsight" className="px-3">
              {t("controls.hindsight")}
            </ToggleGroupItem>
            <ToggleGroupItem value="known" className="px-3" disabled={knownOff}>
              {t(`controls.known.${returnWindow}`)}
            </ToggleGroupItem>
          </ToggleGroup>
          <p id={`${id}-known`} className="text-xs text-muted-foreground">
            {t(
              knownOff
                ? "controls.knownOff"
                : knowledge === "known"
                  ? "controls.knownHelp"
                  : "controls.hindsightHelp",
            )}
          </p>
        </div>
        <MeasureChoice />
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Switch
              id={`${id}-thin`}
              checked={showThin}
              aria-describedby={`${id}-thin-help`}
              onCheckedChange={(next) => set({ showThin: next })}
            />
            <Label htmlFor={`${id}-thin`}>{t("controls.showThin")}</Label>
          </div>
          <p id={`${id}-thin-help`} className="text-xs text-muted-foreground">
            {t("controls.showThinHelp")}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The held-out period of the shown chains: how many quarters are withheld,
 * and the way to open it, which is asked for and recorded for good.
 */
export function HeldOutNotice({
  tickers,
  withheld,
  study,
  onOpened,
}: Readonly<{
  /** Chains with withheld quarters. */
  tickers: readonly string[];
  withheld: number;
  study: StudyStatus | null;
  onOpened: () => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const includeHeldOut = useViewStore((s) => s.includeHeldOut);
  const setView = useViewStore((s) => s.set);
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
  const [asking, setAsking] = useState(false);
  if (synthetic) return null;

  if (includeHeldOut && withheld === 0)
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="warning">{t("heldOut.shown")}</Badge>
        <Button
          variant="link"
          size="xs"
          className="px-0"
          onClick={() => setView({ includeHeldOut: false })}
        >
          {t("heldOut.hide")}
        </Button>
      </div>
    );
  if (withheld === 0) return null;

  const opened = tickers.every((ticker) => study?.opened.includes(ticker));
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <FlagTriangleRight
        className="size-3.5 text-muted-foreground"
        aria-hidden
      />
      <span data-testid="held-out-count">
        {t("heldOut.withheld", { count: withheld, formatted: num(withheld) })}
      </span>
      <Button
        variant="outline"
        size="xs"
        onClick={() =>
          opened ? setView({ includeHeldOut: true }) : setAsking(true)
        }
      >
        {t("heldOut.show")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("heldOut.confirmTitle")}
        description={
          <>
            {t("heldOut.confirmText")}{" "}
            {t("heldOut.confirmChains", { chains: tickers.join(", ") })}
          </>
        }
        action={t("heldOut.confirmAction")}
        onConfirm={async () => {
          const { opened } = await window.api.openHeldOut([...tickers]);
          // The app asks once more in a dialog of its own; declined there,
          // nothing was opened.
          if (!tickers.every((ticker) => opened.includes(ticker))) return;
          setView({ includeHeldOut: true });
          onOpened();
        }}
      />
    </div>
  );
}
