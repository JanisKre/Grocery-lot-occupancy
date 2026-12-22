import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import type { Job } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import { num } from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/** "Why?": the stores a job failed at, by reason, each a way to the store. */
export function JobFailures({
  job,
}: Readonly<{ job: Job }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const showStore = useViewStore((s) => s.showStore);
  const active = useWatchlistStore((s) => s.active?.id);
  if (job.failures.length === 0) return null;
  const byReason = Map.groupBy(job.failures, (f) => errorReason(f.error));
  const more = job.failed - job.failures.length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="link" size="inline" className="text-xs">
          {t("jobs.why")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={t("jobs.whyTitle")}
        className="max-h-80 w-80 space-y-3 overflow-y-auto p-3 text-sm"
      >
        {[...byReason].map(([reason, failures]) => (
          <section key={reason} className="space-y-1">
            <h3 className="font-medium">{reason}</h3>
            <ul className="space-y-0.5 text-xs">
              {failures.map(({ storeId, name }) => (
                <li key={storeId}>
                  {job.watchlistId === active ? (
                    <Button
                      variant="link"
                      size="inline"
                      className="max-w-full text-xs"
                      onClick={() => {
                        showStore(storeId);
                        void navigate("/stores");
                      }}
                    >
                      <span className="truncate">{name}</span>
                    </Button>
                  ) : (
                    name
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {more > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("jobs.moreFailed", { formatted: num(more) })}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
