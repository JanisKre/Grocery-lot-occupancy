import { useState } from "react";
import { FlagTriangleRight, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { RETURN_WINDOWS, type StudyStatus } from "@shared/types";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { SelectField } from "@renderer/components/common/SelectField";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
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

/** Which share move, which images, which quarters: part of the page's row. */
export function AnalysisControls(): React.JSX.Element {
  const { t } = useTranslation();
  const { showThin, set } = useViewStore();
  const { window: returnWindow, knowledge } = useAnalysisSettings();
  const knownOff = returnWindow === "quarter";
  return (
    <>
      <SelectField
        label={t("controls.window")}
        value={returnWindow}
        className="min-w-40"
        options={RETURN_WINDOWS.map((value) => ({
          value,
          label: t(`analysis.window.${value}`),
        }))}
        onChange={(value) => set({ window: value })}
      />
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={knowledge}
        aria-label={t("controls.knowledge")}
        aria-describedby={knownOff ? "known-off" : undefined}
        onValueChange={(value) => {
          if (value === "hindsight" || value === "known")
            set({ knowledge: value });
        }}
      >
        <ToggleGroupItem value="hindsight" className="px-2">
          {t("controls.hindsight")}
        </ToggleGroupItem>
        <ToggleGroupItem value="known" className="px-2" disabled={knownOff}>
          {t(`controls.known.${returnWindow}`)}
        </ToggleGroupItem>
      </ToggleGroup>
      <InfoButton
        label={`${t("controls.window")}, ${t("controls.knowledge")}`}
        align="end"
      >
        {RETURN_WINDOWS.map((value) => (
          <p key={value}>
            <span className="font-medium">
              {t(`analysis.window.${value}`)}:
            </span>{" "}
            {t(`analysis.windowHelp.${value}`)}
          </p>
        ))}
        <p className="border-t pt-2">{t("controls.hindsightHelp")}</p>
        <p>{t("controls.knownHelp")}</p>
      </InfoButton>
      <Popover>
        <PopoverTrigger asChild>
          {/* Icon only: the row has to fit one line at 1280 px. */}
          <HintButton
            variant="outline"
            size="icon-sm"
            aria-label={t("controls.options")}
          >
            <SlidersHorizontal />
          </HintButton>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 space-y-2 p-3">
          <div className="flex items-center gap-2">
            <Switch
              id="show-thin"
              checked={showThin}
              aria-describedby="show-thin-help"
              onCheckedChange={(next) => set({ showThin: next })}
            />
            <Label htmlFor="show-thin">{t("controls.showThin")}</Label>
          </div>
          <p id="show-thin-help" className="text-xs text-muted-foreground">
            {t("controls.showThinHelp")}
          </p>
        </PopoverContent>
      </Popover>
    </>
  );
}

/** Why "Known before" cannot be chosen, under the row. */
export function KnownOffNote(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { window: returnWindow } = useAnalysisSettings();
  if (returnWindow !== "quarter") return null;
  return (
    <p id="known-off" className="text-xs text-muted-foreground">
      {t("controls.knownOff")}
    </p>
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
          await window.api.openHeldOut([...tickers]);
          setView({ includeHeldOut: true });
          onOpened();
        }}
      />
    </div>
  );
}
