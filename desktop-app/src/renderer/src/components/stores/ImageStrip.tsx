import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { capturePrecision, sourceClassOf } from "@shared/image-series";
import type { Store } from "@shared/types";
import {
  RadioGroup,
  RadioGroupCard,
} from "@renderer/components/ui/radio-group";
import { boundsOf } from "@renderer/components/map/geometry";
import { fillColor } from "@renderer/lib/fillScale";
import { captureDate, num, percent } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";
import { ImageThumb } from "./ImageThumb";
import { LotDrawing } from "./LotDrawing";
import type { StoreImage } from "./useStoreImages";

/**
 * Every image of a lot in a row, oldest on the left. The arrow keys step
 * through them; the chosen one is on the map.
 */
export function ImageStrip({
  store,
  images,
  selectedKey,
  onSelect,
}: Readonly<{
  store: Store;
  images: readonly StoreImage[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current
      ?.querySelector("[data-state=checked]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedKey, images.length]);
  // The lot once it is known; before that the store it belongs to.
  let center = { lat: store.lat, lon: store.lon };
  if (store.lot) {
    const [[south, west], [north, east]] = boundsOf([store.lot.polygon]);
    center = { lat: (south + north) / 2, lon: (west + east) / 2 };
  }

  return (
    <RadioGroup
      ref={row}
      orientation="horizontal"
      value={selectedKey ?? ""}
      onValueChange={onSelect}
      aria-label={t("strip.label", { name: store.name })}
      className="flex gap-1.5 overflow-x-auto p-1"
    >
      {images.map(({ key, image, point, pending }) => {
        const sourceClass = sourceClassOf(image);
        const counted = point?.scene.status === "done";
        return (
          <RadioGroupCard
            key={key}
            value={key}
            className="w-[7.25rem] shrink-0 text-xs"
          >
            <span className="relative block h-16 overflow-hidden rounded-t-sm bg-muted">
              {image.kind === "synthetic" ? (
                <LotDrawing
                  fill={point?.fill ?? null}
                  className="h-full w-full"
                />
              ) : (
                <ImageThumb image={image} {...center} />
              )}
            </span>
            <span className="tabular block px-1.5 pt-1 font-medium">
              {image.capturedAt
                ? captureDate(image.capturedAt, capturePrecision(image))
                : t(pending ? "strip.dating" : "series.undated")}
            </span>
            <span className="block truncate px-1.5 text-muted-foreground">
              {[
                sourceClass && t(`strip.class.${sourceClass}`),
                image.resolutionM != null &&
                  t("strip.metres", { value: num(image.resolutionM, 2) }),
              ]
                .filter(Boolean)
                .join(", ")}
            </span>
            <span
              className={cn(
                "tabular flex items-center gap-1.5 px-1.5 pb-1",
                (!counted || point?.ownExcluded) && "text-muted-foreground",
              )}
            >
              {counted && (
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full border"
                  style={{
                    background: point.ownExcluded
                      ? undefined
                      : (fillColor(point.fill) ?? undefined),
                  }}
                />
              )}
              {counted
                ? point.fill == null
                  ? t("strip.count", {
                      count: point.count!,
                      cars: num(point.count!),
                    })
                  : t("strip.full", { value: percent(point.fill) })
                : t(
                    point?.scene.status === "failed"
                      ? "series.status.failed"
                      : "strip.notCounted",
                  )}
            </span>
          </RadioGroupCard>
        );
      })}
    </RadioGroup>
  );
}
