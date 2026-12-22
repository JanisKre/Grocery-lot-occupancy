import { FlaskConical, ScanSearch, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Job } from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Progress } from "@renderer/components/ui/progress";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useJobStore } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";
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

/** "Example data": nothing on any page of this watchlist is measured. */
export function ExampleBar(): React.JSX.Element | null {
  const { t } = useTranslation();
  const synthetic = useWatchlistStore((s) => s.active?.synthetic);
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
    </Bar>
  );
}

/** Real stores are open but nothing can count the vehicles yet. */
export function ModelBar(): React.JSX.Element | null {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active);
  const model = useSettingsStore((s) => s.model);
  const dismissed = useSettingsStore((s) => s.settings?.modelPromptDismissed);
  const update = useSettingsStore((s) => s.update);
  const setView = useViewStore((s) => s.set);
  if (
    !watchlist ||
    watchlist.synthetic ||
    watchlist.stores.length === 0 ||
    model?.available !== false ||
    dismissed
  )
    return null;
  return (
    <Bar role="status">
      <ScanSearch className="size-4 shrink-0 text-primary" aria-hidden />
      <span>{t("model.missingBar")}</span>
      <Button
        variant="outline"
        size="xs"
        className="ml-auto"
        onClick={() => setView({ modelWizardOpen: true })}
      >
        {t("model.install")}
      </Button>
      <HintButton
        variant="ghost"
        size="icon-xs"
        aria-label={t("model.dismiss")}
        onClick={() =>
          void update({ modelPromptDismissed: true }).catch(notify.failed)
        }
      >
        <X />
      </HintButton>
    </Bar>
  );
}

function JobBar({ job }: Readonly<{ job: Job }>): React.JSX.Element {
  const { t } = useTranslation();
  const cancel = useJobStore((s) => s.cancel);
  const { current } = job;
  const images = current?.imagesTotal
    ? t("jobs.images", {
        done: num(current.imagesDone ?? 0),
        total: num(current.imagesTotal),
      })
    : // Which images there are has to be asked first.
      job.kind === "scan" && t("series.looking");
  return (
    <Bar data-testid="job-bar">
      <span className="font-medium">{t(`jobs.${job.kind}.title`)}</span>
      <Progress
        className="h-2 w-40"
        value={job.total > 0 ? (100 * job.done) / job.total : 0}
        aria-label={t(`jobs.${job.kind}.title`)}
      />
      <span className="tabular text-muted-foreground">
        {t("jobs.stores", { done: num(job.done), total: num(job.total) })}
      </span>
      {current && (
        <span className="min-w-0 truncate text-muted-foreground">
          {current.name}
          {images && ` · ${images}`}
        </span>
      )}
      {job.failed > 0 && (
        <span className="text-destructive">
          {t("jobs.failed", { count: job.failed, formatted: num(job.failed) })}{" "}
          <JobFailures job={job} />
        </span>
      )}
      <Button
        size="xs"
        variant="outline"
        className="ml-auto"
        onClick={() => void cancel(job.id).catch(notify.failed)}
      >
        {t("common.stop")}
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
