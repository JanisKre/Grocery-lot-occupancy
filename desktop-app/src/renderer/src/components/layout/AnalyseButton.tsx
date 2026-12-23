import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Button } from "@renderer/components/ui/button";
import { useOnline } from "@renderer/hooks/use-online";
import { num } from "@renderer/lib/format";
import { countingTimeText } from "@renderer/lib/imageryDensity";
import { startAnalysis, useAnalyse } from "@renderer/lib/useAnalyse";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { cn } from "@renderer/lib/utils";

/**
 * The one action for a list of real stores: find the lots, fetch the images
 * and count the cars, store by store. While it runs the bar under the header
 * takes its place; with nothing left to do it is gone.
 */
export function AnalyseButton({
  quiet = false,
  leads = false,
  compact = false,
  className,
}: Readonly<{
  /** Another button leads on this page. */
  quiet?: boolean;
  /** Nothing else leads on: the main button even to try again. */
  leads?: boolean;
  /** In a toolbar: what it takes is behind the ⓘ. */
  compact?: boolean;
  className?: string;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
  const { begun, open, running, again, last } = useAnalyse();
  const online = useOnline();
  // After a failure the bar under the header says why and tries again.
  if (synthetic || running || open === 0 || last?.state === "failed")
    return null;
  const effort = `${t("analyse.scope", { count: open, formatted: num(open) })} ${countingTimeText(t, open)}`;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}
    >
      <Button
        size="sm"
        variant={quiet || (again && !leads) ? "outline" : "default"}
        disabled={!online}
        onClick={() => startAnalysis()}
      >
        <Play />
        {t(
          again ? "analyse.again" : begun ? "analyse.resume" : "analyse.start",
          { count: open },
        )}
      </Button>
      {compact && online ? (
        <InfoButton label={t("analyse.start")}>
          <p>{effort}</p>
        </InfoButton>
      ) : (
        <span className="text-xs text-muted-foreground">
          {online ? effort : t("analyse.offline")}
        </span>
      )}
    </div>
  );
}
