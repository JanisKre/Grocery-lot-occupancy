import type { TFunction } from "i18next";
import type { Job } from "@shared/types";
import { num } from "./format";
import { remainingMs } from "./useAnalyse";

/** What the running analysis does right now, in a few words. */
export function phaseText(t: TFunction, job: Job): string | null {
  const { current } = job;
  if (!current) return null;
  const { phase, imagesDone = 0, imagesTotal } = current;
  if (phase === "model") {
    const { receivedBytes = 0, totalBytes } = current;
    return totalBytes
      ? t("jobs.phase.modelOf", {
          done: num(receivedBytes / 1024 ** 2),
          total: num(totalBytes / 1024 ** 2),
        })
      : t("jobs.phase.model");
  }
  if (phase === "outline") return t("jobs.phase.outline");
  if (!imagesTotal) return t("jobs.phase.images");
  return t("jobs.images", {
    done: num(Math.min(imagesDone + 1, imagesTotal)),
    total: num(imagesTotal),
  });
}

/** "about 2 hours left", from the pace so far. */
export function remainingText(
  t: TFunction,
  job: Job,
  now?: number,
): string | null {
  const ms = now == null ? null : remainingMs(job, now);
  if (ms == null) return null;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.round(minutes / 60);
  return minutes < 90
    ? t("jobs.minutesLeft", { count: minutes, formatted: num(minutes) })
    : t("jobs.hoursLeft", { count: hours, formatted: num(hours) });
}
