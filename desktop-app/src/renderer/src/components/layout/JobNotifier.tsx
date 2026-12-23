import { useEffect, useEffectEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Job } from "@shared/types";
import { num } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { useJobStore } from "@renderer/store/jobStore";
import { useSettingsStore } from "@renderer/store/settingsStore";

/** Says once how an analysis ended: how many stores, and why some were left out. */
export function JobNotifier(): null {
  const { t } = useTranslation();
  const jobs = useJobStore((s) => s.jobs);
  const running = useRef(new Set<string>());

  const checkModel = useSettingsStore((s) => s.checkModel);
  const tell = useEffectEvent((job: Job) => {
    // Its watchlist was deleted, and nobody needs to hear of the job.
    if (job.state === "removed") return;
    void checkModel();
    const skipped = Object.entries(job.skipped).map(([reason, count]) =>
      t(`jobs.skipped.${reason}`, { count, formatted: num(count) }),
    );
    if (job.failed > 0)
      skipped.unshift(
        t("jobs.failed", { count: job.failed, formatted: num(job.failed) }),
      );
    if (job.awaitingMap > 0)
      skipped.unshift(
        t("jobs.awaitingMap", {
          count: job.awaitingMap,
          formatted: num(job.awaitingMap),
        }),
      );
    // One reason for all of them is worth a line; several are in the list.
    const reasons = new Set(job.failures.map((f) => errorReason(f.error)));
    if (reasons.size === 1) skipped.unshift(...reasons);
    const options = { description: skipped.join(" · ") || undefined };
    if (job.state === "failed")
      notify.error(t("jobs.analyse.failed"), {
        description: errorReason(job.error),
      });
    else if (job.state === "cancelled")
      notify.info(t("jobs.analyse.cancelled"), options);
    else if (job.failed > 0 && job.failed === job.total)
      notify.error(t("jobs.analyse.failed"), options);
    else if (
      job.failed > 0 ||
      job.awaitingMap > 0 ||
      job.skipped["no-parking-mapped"]
    )
      notify.warning(t("jobs.analyse.done"), options);
    else notify.success(t("jobs.analyse.done"), options);
  });

  // The first run brings the car detection along: once it counts, it is there.
  const loadingModel = Object.values(jobs).some(
    (job) => job.state === "running" && job.current?.phase === "model",
  );
  useEffect(() => {
    if (!loadingModel) void checkModel();
  }, [loadingModel, checkModel]);

  useEffect(() => {
    for (const job of Object.values(jobs)) {
      if (job.state === "running") running.current.add(job.id);
      else if (running.current.delete(job.id)) tell(job);
    }
  }, [jobs]);

  return null;
}
