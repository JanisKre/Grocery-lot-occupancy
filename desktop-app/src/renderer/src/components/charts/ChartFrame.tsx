import { useRef, useState } from "react";
import { ImageDown, Table2, ChartSpline } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PICTURE_ATTRIBUTE } from "@shared/constants";
import { errorCode } from "@shared/errors";
import type { CaptureRequest } from "@shared/types";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { HintButton } from "@renderer/components/ui/hint-button";
import { uiLanguage } from "@renderer/i18n";
import { notify } from "@renderer/lib/notify";
import { cn } from "@renderer/lib/utils";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/** What a card shows, for the lines the main process prints below it. */
export type PictureSubject = Pick<
  CaptureRequest,
  "ticker" | "storeId" | "window" | "knowledge" | "measure"
>;

/**
 * The frame of every chart: title, legend, the same figures as a table, a
 * picture of it, and "Example data" across the chart while the synthetic
 * example is open. A chart is never drawn outside of this frame.
 */
export function ChartFrame({
  title,
  description,
  info,
  controls,
  legend,
  table,
  picture,
  children,
  className,
}: Readonly<{
  title: string;
  /** Unit and basis of the values, one line. */
  description?: React.ReactNode;
  /** Text behind the ⓘ. */
  info?: React.ReactNode;
  controls?: React.ReactNode;
  legend?: React.ReactNode;
  /** The figures of the chart as a table; none when the content is one. */
  table?: React.ReactNode;
  picture: PictureSubject;
  children: React.ReactNode;
  className?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const synthetic = useWatchlistStore((s) => s.active?.synthetic ?? false);
  const watchlistId = useWatchlistStore((s) => s.active?.id ?? null);
  const [asTable, setAsTable] = useState(false);
  const [askPilot, setAskPilot] = useState(false);
  const frame = useRef<HTMLElement>(null);

  async function savePicture(includePilotOnly: boolean): Promise<void> {
    const card = frame.current;
    if (!card || !watchlistId) return;
    // The main process pictures the marked card, whole and alone, as wide
    // as it stands here: a table wider than the window makes room first.
    card.setAttribute(PICTURE_ATTRIBUTE, "");
    const hidden = Math.max(
      0,
      ...[...card.querySelectorAll("table")].map(
        ({ parentElement: box }) => box!.scrollWidth - box!.clientWidth,
      ),
    );
    if (hidden > 0) card.style.width = `${card.offsetWidth + hidden}px`;
    try {
      const { path } = await window.api.captureView({
        ...picture,
        mode: "save",
        watchlistId,
        includePilotOnly,
        locale: uiLanguage(),
      });
      if (path) notify.exported("chart.saved", path);
    } finally {
      card.removeAttribute(PICTURE_ATTRIBUTE);
      card.style.removeProperty("width");
    }
  }

  async function onSave(): Promise<void> {
    try {
      await savePicture(false);
    } catch (error) {
      if (errorCode(error) === "EXPORT_PILOT_ONLY") setAskPilot(true);
      else notify.failed(error, t("chart.saveFailed"));
    }
  }

  return (
    <figure
      ref={frame}
      className={cn(
        "group/card relative rounded-lg border bg-card px-4 py-3",
        className,
      )}
    >
      <figcaption className="mb-2 flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex items-center gap-1">
            <h2 className="text-sm font-semibold">{title}</h2>
            {info && (
              <span className="inline-flex group-data-picture/card:hidden">
                <InfoButton label={title}>{info}</InfoButton>
              </span>
            )}
          </div>
          {description && (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1 group-data-picture/card:invisible">
          {controls}
          {table && (
            <HintButton
              variant="ghost"
              size="icon-sm"
              aria-label={t(asTable ? "chart.asChart" : "chart.asTable")}
              onClick={() => setAsTable(!asTable)}
            >
              {asTable ? <ChartSpline /> : <Table2 />}
            </HintButton>
          )}
          <HintButton
            variant="ghost"
            size="icon-sm"
            aria-label={t("chart.save")}
            onClick={() => void onSave()}
          >
            <ImageDown />
          </HintButton>
        </div>
      </figcaption>
      <div className="relative">
        {asTable ? (
          <div className="max-h-[28rem] overflow-auto rounded-md border group-data-picture/card:max-h-none">
            {table}
          </div>
        ) : (
          children
        )}
        {synthetic && <Watermark repeat={asTable} />}
      </div>
      {legend && !asTable && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {legend}
        </div>
      )}
      <ConfirmDialog
        open={askPilot}
        onOpenChange={setAskPilot}
        destructive={false}
        title={t("export.pilotTitle")}
        description={t("export.pilotText")}
        action={t("export.pilotInclude")}
        onConfirm={() => savePicture(true)}
      />
    </figure>
  );
}

/** Enough of them for the tallest picture of a table. */
const WATERMARKS = Array.from({ length: 24 }, (_, index) => index);

/**
 * "Example data" across whatever it lies on; not clickable. A table repeats
 * it, so that a part cut out of a long picture still carries it.
 */
export function Watermark({
  repeat = false,
}: Readonly<{ repeat?: boolean }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      aria-hidden
      data-testid="watermark"
      className={cn(
        "pointer-events-none absolute inset-0 flex flex-col items-center overflow-hidden",
        !repeat && "justify-center",
      )}
    >
      {/* Generated text: a background, not something to read or select. */}
      {(repeat ? WATERMARKS : [0]).map((index) => (
        <span
          key={index}
          className={cn("flex items-center", repeat && "h-[28rem] shrink-0")}
        >
          <span
            data-text={t("example.badge")}
            className="-rotate-12 text-5xl font-bold whitespace-nowrap text-foreground/8 before:content-[attr(data-text)]"
          />
        </span>
      ))}
    </div>
  );
}

/** One legend entry: its mark drawn as in the chart, then the word. */
export function LegendItem({
  children,
  label,
}: Readonly<{ children: React.ReactNode; label: string }>): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
        {children}
      </svg>
      {label}
    </span>
  );
}
