import { FlaskConical, Loader2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Job } from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Button } from "@renderer/components/ui/button";
import { Progress } from "@renderer/components/ui/progress";
import { num } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { startAnalysis, useAnalyse } from "@renderer/lib/useAnalyse";
import { phaseText, remainingText } from "@renderer/lib/jobText";
import { useJobStore } from "@renderer/store/jobStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { JobFailures } from "./JobFailures";

/** One line under the header, on every page. */
function Bar({
  tone = "plain",
  children,
  ...props
}: React.ComponentProps<"div"> & {
  tone?: "plain" | "warning";
}): React.JSX.Element {
  return (
    <div
      className={
        tone === "warning"
          ? "flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/40 bg-warning/15 px-4 py-1.5 text-sm"
          : "flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-4 py-1.5 text-sm"
      }
      {...props}
    >
      {children}
    </div>
  );
}

/** Nothing on any page of the example is measured; one button leads out. */
export function ExampleBar(): React.JSX.Element | null {
  const { t } = useTranslation();
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
  const setView = useViewStore((s) => s.set);
  if (!synthetic) return null;
  return (
    <Bar tone="warning" role="note" data-testid="example-bar">
      <FlaskConical className="size-4 shrink-0" aria-hidden />
      <span className="font-medium">{t("example.title")}</span>
      <span>{t("example.text")}</span>
      <InfoButton label={t("example.title")}>
        <p>{t("example.help")}</p>
        <p>{t("example.helpLink")}</p>
      </InfoButton>
      <Button
        size="xs"
        variant="outline"
        className="ml-auto"
        onClick={() => setView({ addStores: "chains" })}
      >
        {t("example.start")}
      </Button>
    </Bar>
  );
}

function JobBar({ job }: Readonly<{ job: Job }>): React.JSX.Element {
  const { t } = useTranslation();
  const cancel = useJobStore((s) => s.cancel);
  const heardAt = useJobStore((s) => s.heardAt[job.id]);
  const { current } = job;
  const left = remainingText(t, job, heardAt);
  return (
    <Bar data-testid="job-bar">
      <Loader2
        className="size-4 shrink-0 animate-spin text-primary"
        aria-hidden
      />
      <span className="tabular font-medium">
        {current?.phase === "model"
          ? t("jobs.preparing")
          : t("jobs.storeOf", {
              n: num(Math.min(job.done + 1, job.total)),
              total: num(job.total),
            })}
      </span>
      <Progress
        className="h-2 w-32"
        value={job.total > 0 ? (100 * job.done) / job.total : 0}
        aria-label={t("jobs.analyse.title")}
      />
      <span className="tabular min-w-0 truncate text-muted-foreground">
        {[current?.phase !== "model" && current?.name, phaseText(t, job)]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {job.failed > 0 && (
        <span className="text-destructive">
          {t("jobs.failed", { count: job.failed, formatted: num(job.failed) })}{" "}
          <JobFailures job={job} />
        </span>
      )}
      <span className="ml-auto flex items-center gap-3">
        {left && <span className="text-muted-foreground">{left}</span>}
        <Button
          size="xs"
          variant="outline"
          onClick={() => void cancel(job.id).catch(notify.failed)}
        >
          {t("common.stop")}
        </Button>
      </span>
    </Bar>
  );
}

/**
 * An analysis that stopped as a whole, such as for want of the car detection:
 * what failed and what to do, until the next one starts.
 */
export function FailedBar(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { last, running } = useAnalyse();
  if (running || last?.state !== "failed") return null;
  return (
    <Bar tone="warning" role="alert" data-testid="failed-bar">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span className="font-medium">{t("jobs.analyse.failed")}</span>
      <span>{errorReason(last.error)}</span>
      <Button
        size="xs"
        variant="outline"
        className="ml-auto"
        onClick={() => startAnalysis()}
      >
        {t("common.retry")}
      </Button>
    </Bar>
  );
}

/** Every running job, whichever watchlist it works on, unless deleted. */
export function JobBars(): React.JSX.Element {
  const jobs = useJobStore((s) => s.jobs);
  const list = useWatchlistStore((s) => s.list);
  return (
    <>
      {Object.values(jobs)
        .filter(
          (job) =>
            job.state === "running" &&
            list?.some((w) => w.id === job.watchlistId),
        )
        .map((job) => (
          <JobBar key={job.id} job={job} />
        ))}
    </>
  );
}
