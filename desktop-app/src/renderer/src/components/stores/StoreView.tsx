import { useEffect, useEffectEvent, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PanelRight,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { capacityOf } from "@shared/analysis/fill";
import { capturePrecision, sourceClassOf } from "@shared/image-series";
import type { Store } from "@shared/types";
import { aerialLayer, imageLayer } from "@renderer/components/map/baseLayers";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { captureDate, num, percent } from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { ImageStrip } from "./ImageStrip";
import { LotDrawing } from "./LotDrawing";
import { LotMap } from "./LotMap";
import { shownOutline } from "./shownOutline";
import { StoreHint } from "./StoreHint";
import { openingScene } from "./StoreSeriesChart";
import { useStoreImages, type StoreImage } from "./useStoreImages";

/** Where the arrow keys already have a meaning of their own. */
const OWN_ARROWS =
  "input, textarea, select, .leaflet-container, [role=radiogroup], [role=slider], [role=tablist], [role=dialog], [role=listbox], [role=menu]";

/** What the shown image is, and what was counted on it. */
function ImageCaption({
  shown,
}: Readonly<{ shown: StoreImage }>): React.JSX.Element {
  const { t } = useTranslation();
  const { image, point } = shown;
  const sourceClass = sourceClassOf(image);
  const area = point?.scene.outline?.areaSqm;
  return (
    <div
      className="tabular absolute bottom-3 left-3 z-[1000] max-w-[70%] rounded-md border bg-card px-3 py-2 text-sm shadow"
      data-testid="shown-image"
    >
      {point?.count != null && (
        <>
          {point.fill != null && (
            <p className="text-2xl font-semibold">
              {t("strip.full", { value: percent(point.fill) })}
            </p>
          )}
          <p>
            {area
              ? t("strip.countOnly", {
                  cars: num(point.count),
                  spaces: num(capacityOf(area)),
                })
              : t("strip.count", {
                  count: point.count,
                  cars: num(point.count),
                })}
          </p>
        </>
      )}
      <p>
        <span className={cn(point?.count == null && "font-semibold")}>
          {captureDate(image.capturedAt, capturePrecision(image))}
        </span>{" "}
        <span className="text-xs text-muted-foreground">
          {[
            sourceClass && t(`series.class.${sourceClass}`),
            image.resolutionM != null &&
              t("series.resolution", { value: num(image.resolutionM, 2) }),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </p>
      {point?.count != null && point.ownExcluded && (
        <p className="text-xs text-muted-foreground">
          {t("strip.notUsed", {
            reason: t(`exclusion.${point.ownExcluded}`),
          })}
        </p>
      )}
    </div>
  );
}

/**
 * One store as soon as it is chosen: its lot from above, every dated image
 * there is in a row below, and one line that says what is still open. All of
 * it needs neither an outline nor a count.
 */
export function StoreView({
  store,
  onClose,
}: Readonly<{
  store: Store;
  /** Leads back to the list; without it the store stands alone. */
  onClose?: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active)!;
  const revision = useWatchlistStore((s) => s.revision);
  const settings = useSettingsStore((s) => s.settings);
  const openStore = useViewStore((s) => s.openStore);
  const wanted = useViewStore((s) => s.shownScene);
  const { synthetic } = watchlist;
  const { images, series, loading, dating, error, retry } =
    useStoreImages(store);
  // By image as well: an image gets another key once its date is known.
  const [chosen, setChosen] = useState<{ key: string; id?: string } | null>(
    wanted ? { key: wanted } : null,
  );
  const opening = series ? openingScene(series, store)?.key : undefined;
  const shown =
    images.find((i) => i.key === chosen?.key) ??
    images.find((i) => chosen?.id != null && i.image.id === chosen.id) ??
    images.find((i) => i.key === opening) ??
    images.at(-1) ??
    null;
  const at = shown ? images.indexOf(shown) : -1;
  const choose = (image: StoreImage | undefined): void => {
    if (image) setChosen({ key: image.key, id: image.image.id });
  };
  const scene = shown?.point?.scene;
  const boxes = useQuery(
    !synthetic && scene?.status === "done"
      ? `${store.id} ${scene.key} ${scene.scannedAt} ${revision}`
      : null,
    () =>
      window.api.sceneBoxes({
        watchlistId: watchlist.id,
        storeId: store.id,
        key: scene!.key,
      }),
    { keep: false },
  );

  const onArrow = useEffectEvent((event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const target = event.target as Element | null;
    if (
      step == null ||
      event.defaultPrevented ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      target?.closest?.(OWN_ARROWS) ||
      document.querySelector("[role=dialog]")
    )
      return;
    choose(images[at + step]);
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => onArrow(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  return (
    <section
      aria-label={store.name}
      className="flex h-full min-h-0 flex-col"
      data-testid="store-view"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2">
        {onClose && (
          <HintButton
            variant="ghost"
            size="icon-sm"
            aria-label={t("stores.backToAll")}
            onClick={onClose}
          >
            <ArrowLeft />
          </HintButton>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold" title={store.name}>
            {store.name}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {[
              store.ticker ? `${store.chain} (${store.ticker})` : store.chain,
              store.address,
              store.state,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => openStore(store.id)}>
          <PanelRight />
          {t("store.details")}
        </Button>
      </div>
      <StoreHint store={store} />
      <div className="relative isolate min-h-0 flex-1">
        {synthetic ? (
          <>
            <LotDrawing
              fill={shown?.point?.fill ?? null}
              marked
              className="h-full w-full"
            />
            <Badge
              variant="secondary"
              className="absolute top-3 right-3 shadow"
            >
              {t("strip.drawing")}
            </Badge>
          </>
        ) : (
          <LotMap
            key={`${store.id} ${store.lot != null}`}
            store={store}
            outline={shownOutline(store, scene)?.polygon ?? null}
            layer={
              shown ? imageLayer(shown.image, settings) : aerialLayer(settings)
            }
            boxes={boxes.data}
            tool="view"
          />
        )}
        {shown ? (
          <ImageCaption shown={shown} />
        ) : (
          !synthetic && (
            <p className="absolute bottom-3 left-3 z-[1000] rounded-md border bg-card px-3 py-2 text-sm shadow">
              {t("strip.today")}
            </p>
          )
        )}
      </div>
      <div className="border-t px-2 py-1.5">
        {images.length > 0 ? (
          <>
            <div className="flex items-center gap-1 px-1 text-xs">
              <h3 className="font-medium">
                {t("strip.title", {
                  count: images.length,
                  formatted: num(images.length),
                })}
              </h3>
              {dating && (
                <span
                  className="flex items-center gap-1 text-muted-foreground"
                  role="status"
                >
                  <Loader2 className="size-3 animate-spin" aria-hidden />
                  {t("strip.datesFollow")}
                </span>
              )}
              <span className="ml-auto text-muted-foreground">
                {t("strip.keys")}
              </span>
              <HintButton
                variant="ghost"
                size="icon-xs"
                aria-label={t("strip.older")}
                disabled={at <= 0}
                onClick={() => choose(images[at - 1])}
              >
                <ChevronLeft />
              </HintButton>
              <HintButton
                variant="ghost"
                size="icon-xs"
                aria-label={t("strip.newer")}
                disabled={at >= images.length - 1}
                onClick={() => choose(images[at + 1])}
              >
                <ChevronRight />
              </HintButton>
            </div>
            <ImageStrip
              store={store}
              images={images}
              selectedKey={shown?.key ?? null}
              onSelect={(key) => choose(images.find((i) => i.key === key))}
            />
          </>
        ) : (
          <div
            className="flex min-h-12 flex-wrap items-center gap-3 px-1 text-sm"
            role="status"
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {t("series.looking")}
              </>
            ) : error != null ? (
              <>
                {t("strip.failed", { reason: errorReason(error) })}
                <Button size="xs" variant="outline" onClick={retry}>
                  {t("common.retry")}
                </Button>
              </>
            ) : (
              t("series.noneText")
            )}
          </div>
        )}
      </div>
    </section>
  );
}
