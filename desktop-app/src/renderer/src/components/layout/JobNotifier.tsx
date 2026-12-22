import { useEffect, useEffectEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Job } from "@shared/types";
import { num } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { useJobStore } from "@renderer/store/jobStore";

/** Says once how a job ended: how many stores, and why some were left out. */
export function JobNotifier(): null {
  const { t } = useTranslation();
  const jobs = useJobStore((s) => s.jobs);
  const running = useRef(new Set<string>());

  const tell = useEffectEvent((job: Job) => {
    // Its watchlist was deleted, and nobody needs to hear of the job.
    if (job.state === "removed") return;
    const skipped = Object.entries(job.skipped).map(([reason, count]) =>
      t(`jobs.skipped.${reason}`, { count, formatted: num(count) }),
    );
    if (job.failed > 0)
      skipped.unshift(
        t("jobs.failed", { count: job.failed, formatted: num(job.failed) }),
      );
    // One reason for all of them is worth a line; several are in the list.
    const reasons = new Set(job.failures.map((f) => errorReason(f.error)));
    if (reasons.size === 1) skipped.unshift(...reasons);
    const options = { description: skipped.join(" · ") || undefined };
    if (job.state === "failed")
      notify.error(t(`jobs.${job.kind}.failed`), {
        description: errorReason(job.error),
      });
    else if (job.state === "cancelled")
      notify.info(t(`jobs.${job.kind}.cancelled`), options);
    else if (job.failed > 0 && job.failed === job.total)
      notify.error(t(`jobs.${job.kind}.failed`), options);
    else if (
      job.kind === "outlines" &&
      job.total > 0 &&
      job.skipped["no-parking-mapped"] === job.total
    )
      notify.warning(t("jobs.outlines.noneFound"), options);
    else if (job.failed > 0 || job.skipped["no-parking-mapped"])
      notify.warning(t(`jobs.${job.kind}.done`), options);
    else notify.success(t(`jobs.${job.kind}.done`), options);
  });

  useEffect(() => {
    for (const job of Object.values(jobs)) {
      if (job.state === "running") running.current.add(job.id);
      else if (running.current.delete(job.id)) tell(job);
    }
  }, [jobs]);

  return null;
}
