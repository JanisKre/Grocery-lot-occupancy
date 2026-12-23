import { useState } from "react";
import {
  ArrowRight,
  Check,
  Download,
  History,
  Loader2,
  PencilLine,
  Spline,
  SquareDashedMousePointer,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  estimateReasonOf,
  lotUnanswered,
} from "@shared/analysis/admissibility";
import { capacityOf, SQM_PER_SPACE } from "@shared/analysis/fill";
import { geometryAreaSqm } from "@shared/boundary-geometry-utils";
import type { LotCandidates } from "@shared/ipc-schema/lots";
import {
  BOUNDARY_PERIODS_MAX,
  type SharedLotSign,
  type BoundaryGeometry,
  type LotOutline,
  type Store,
  type StorePatch,
} from "@shared/types";
import { joinAreas } from "@renderer/components/map/geometry";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { InfoButton } from "@renderer/components/common/InfoButton";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { DatePicker } from "@renderer/components/ui/date-picker";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import { isoDate, MISSING, num, signedPercent } from "@renderer/lib/format";
import { needsLotCheck } from "@renderer/lib/lotCheck";
import { startAnalysis } from "@renderer/lib/useAnalyse";
import { useRunningJob } from "@renderer/store/jobStore";
import { notify } from "@renderer/lib/notify";
import { cn } from "@renderer/lib/utils";
import type { LotTool } from "./LotMap";

/** What is being changed on the map; owned by the dialog, which draws it. */
export interface LotDraft {
  tool: LotTool;
  /** The outline drawn or edited so far; null: not changed yet. */
  polygon: BoundaryGeometry | null;
  candidates: LotCandidates | null;
  picked: ReadonlySet<string>;
  /** Drawn as the store's own part of a shared lot. */
  ownPart?: boolean;
}

export const NO_DRAFT: LotDraft = {
  tool: "view",
  polygon: null,
  candidates: null,
  picked: new Set(),
};

function today(): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The outline while it is being drawn, edited or put together. */
function Editor({
  draft,
  setDraft,
  assumed,
  onSave,
}: Readonly<{
  draft: LotDraft;
  setDraft: (draft: LotDraft) => void;
  /** The estimated area, which is no lot as it stands; else undefined. */
  assumed: BoundaryGeometry | undefined;
  onSave: (polygon: BoundaryGeometry) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const polygon =
    draft.tool === "pick"
      ? joinAreas(
          (draft.candidates?.candidates ?? [])
            .filter((c) => draft.picked.has(c.osm))
            .map((c) => c.polygon),
        )
      : draft.polygon;
  // The signs hold for the suggested areas, not for another choice of them.
  const signs = draft.candidates?.mayBeShared ?? [];
  const asSuggested =
    draft.tool === "pick" &&
    draft.candidates?.candidates.every(
      (c) => c.suggested === draft.picked.has(c.osm),
    );
  const area = polygon ? geometryAreaSqm(polygon) : null;
  const unchanged =
    assumed != null && JSON.stringify(polygon) === JSON.stringify(assumed);
  return (
    <Alert icon={PencilLine}>
      <AlertTitle>{t(`lot.tool.${draft.tool}.title`)}</AlertTitle>
      <AlertDescription>
        <p>{t(`lot.tool.${draft.tool}.text`)}</p>
        {draft.tool === "pick" && draft.candidates?.candidates.length === 0 && (
          <p className="mt-1 font-medium">{t("lot.noneMapped")}</p>
        )}
        {asSuggested && signs.length > 0 && (
          <div className="mt-1.5 space-y-1">
            <Badge variant="warning">{t("lot.probablyShared")}</Badge>
            <SharedSigns signs={signs} />
          </div>
        )}
        {unchanged && <p className="mt-1">{t("lot.changeFirst")}</p>}
        {area != null && !unchanged && (
          <p className="tabular mt-1 font-medium" role="status">
            {t("lot.areaAndSpaces", {
              area: num(area),
              spaces: num(capacityOf(area)),
            })}
          </p>
        )}
      </AlertDescription>
      <AlertActions>
        <Button
          size="xs"
          disabled={!polygon || unchanged || busy}
          onClick={() => {
            setBusy(true);
            void onSave(polygon!).finally(() => setBusy(false));
          }}
        >
          <Check />
          {t("lot.saveOutline")}
        </Button>
        <Button size="xs" variant="outline" onClick={() => setDraft(NO_DRAFT)}>
          {t("common.cancel")}
        </Button>
      </AlertActions>
      {draft.tool === "pick" && draft.candidates && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {draft.candidates.attribution}
        </p>
      )}
    </Alert>
  );
}

/** Outlines the lot had before: older images are counted inside them. */
function EarlierOutlines({
  store,
  save,
}: Readonly<{
  store: Store;
  save: (patch: StorePatch) => Promise<boolean>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const periods = store.boundaryPeriods ?? [];
  const [until, setUntil] = useState<string>();
  const latest = periods
    .map((p) => p.until)
    .sort()
    .at(-1);
  const problem = !store.lot
    ? t("lot.earlier.needsOutline")
    : periods.length >= BOUNDARY_PERIODS_MAX
      ? t("lot.earlier.full", { count: BOUNDARY_PERIODS_MAX })
      : until && latest && until <= latest
        ? t("lot.earlier.tooEarly", { date: isoDate(latest) })
        : null;
  const write = (
    next: ReadonlyArray<{ until: string; polygon: BoundaryGeometry }>,
  ): Promise<boolean> =>
    save({
      boundaryPeriods: next.map(({ until: end, polygon }) => ({
        until: end,
        polygon,
      })),
    });
  return (
    <Disclosure
      title={t("lot.earlier.title")}
      summary={periods.length > 0 ? num(periods.length) : t("lot.earlier.none")}
      contentClassName="space-y-3"
    >
      <p className="text-xs text-muted-foreground">{t("lot.earlier.text")}</p>
      {periods.length > 0 && (
        <ul className="space-y-1 text-xs">
          {periods.map((p) => (
            <li key={p.until} className="flex items-center gap-2">
              <History className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="flex-1">
                {t("lot.earlier.item", {
                  date: isoDate(p.until),
                  area: num(p.areaSqm),
                })}
              </span>
              <HintButton
                variant="ghost"
                size="icon-xs"
                aria-label={t("lot.earlier.remove", {
                  date: isoDate(p.until),
                })}
                onClick={() =>
                  void write(periods.filter((x) => x.until !== p.until))
                }
              >
                <Trash2 />
              </HintButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="earlier-until" className="text-xs">
            {t("lot.earlier.until")}
          </Label>
          <DatePicker
            id="earlier-until"
            value={until}
            onChange={setUntil}
            max={today()}
            placeholder={t("lot.earlier.pickDate")}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!until || problem != null}
          onClick={() =>
            void write([
              ...periods,
              { until: until!, polygon: store.lot!.polygon },
            ]).then((ok) => {
              if (ok) setUntil(undefined);
            })
          }
        >
          {t("lot.earlier.keep")}
        </Button>
      </div>
      {problem && <p className="text-xs text-muted-foreground">{problem}</p>}
    </Disclosure>
  );
}

/** What on the map speaks against the lot being the store's alone. */
function SharedSigns({
  signs,
}: Readonly<{ signs: readonly SharedLotSign[] }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <ul className="list-disc pl-4 text-xs">
      {signs.map((sign) => (
        <li key={sign}>{t(`lot.sharedSign.${sign}`)}</li>
      ))}
    </ul>
  );
}

/**
 * The first question about a lot, answered beside the image that shows the
 * outline: an outline from OpenStreetMap often covers a whole strip.
 */
function OwnLot({
  store,
  save,
  readOnly,
  onDrawPart,
}: Readonly<{
  store: Store;
  save: (patch: StorePatch) => Promise<boolean>;
  readOnly: boolean;
  onDrawPart: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const open = !readOnly && store.ownLot == null;
  return (
    <section
      className={cn(
        "space-y-2 rounded-lg border p-3",
        open && "border-primary bg-primary/5",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium" id="own-lot">
          {t("lot.ownTitle")}
        </h3>
        {lotUnanswered(store) && (
          <Badge variant="warning">{t("lot.probablyShared")}</Badge>
        )}
      </div>
      {lotUnanswered(store) && (
        <>
          <SharedSigns signs={store.lot!.mayBeShared!} />
          <p className="text-xs font-medium">{t("lot.leftOutUntil")}</p>
        </>
      )}
      <p className="text-xs text-muted-foreground">{t("lot.ownText")}</p>
      <RadioGroup
        aria-labelledby="own-lot"
        disabled={readOnly}
        value={
          store.ownLot == null ? "unknown" : store.ownLot ? "own" : "shared"
        }
        onValueChange={(value) =>
          void save({ ownLot: value === "unknown" ? null : value === "own" })
        }
      >
        {(["own", "shared", "unknown"] as const).map((value) => (
          <Label key={value} className="gap-2 font-normal">
            <RadioGroupItem value={value} />
            {t(`lot.own.${value}`)}
          </Label>
        ))}
      </RadioGroup>
      {store.ownLot === false && !readOnly && (
        <div className="space-y-2 border-t pt-2">
          <p className="text-xs text-muted-foreground">{t("lot.sharedText")}</p>
          <Button size="sm" variant="outline" onClick={onDrawPart}>
            <SquareDashedMousePointer />
            {t("lot.drawPart")}
          </Button>
        </div>
      )}
    </section>
  );
}

/** What the map states, beside the capacity that follows from the area. */
function MappedSpacesRow({
  lot,
}: Readonly<{ lot: LotOutline }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="order-last col-span-3">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {t("lot.mapped.title")}
        <InfoButton label={t("lot.mapped.title")}>
          <p>{t("lot.mapped.help")}</p>
        </InfoButton>
      </dt>
      {lot.mappedSpaces!.map(({ origin, spaces }) => {
        const capacity = capacityOf(lot.areaSqm);
        const percent = Math.round((100 * (spaces - capacity)) / capacity);
        return (
          <dd key={origin}>
            {t(percent === 0 ? "lot.mapped.same" : "lot.mapped.value", {
              spaces: num(spaces),
              deviation: signedPercent(percent, 0),
            })}{" "}
            <span className="text-xs text-muted-foreground">
              ({t(`lot.mapped.origin.${origin}`)})
            </span>
          </dd>
        );
      })}
    </div>
  );
}

/** The lot of one store: whether it is its own, its outline and capacity. */
export function StoreLotPanel({
  store,
  draft,
  setDraft,
  save,
  loadCandidates,
  readOnly,
  toCheck,
  onNext,
}: Readonly<{
  store: Store;
  draft: LotDraft;
  setDraft: (draft: LotDraft) => void;
  /** Resolves to false when the change was refused (and said so). */
  save: (patch: StorePatch) => Promise<boolean>;
  loadCandidates: () => Promise<LotCandidates>;
  readOnly: boolean;
  /** Other lots nobody has checked yet. */
  toCheck: number;
  onNext: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const { lot } = store;
  const estimate = estimateReasonOf(store);
  const estimated = estimate != null;
  const silent = estimate === "no-map-answer";
  const running = useRunningJob() != null;

  async function pick(): Promise<void> {
    setLoading(true);
    try {
      const candidates = await loadCandidates();
      setDraft({
        tool: "pick",
        polygon: null,
        candidates,
        picked: new Set(
          candidates.candidates.filter((c) => c.suggested).map((c) => c.osm),
        ),
      });
    } catch (error) {
      notify.failed(error, t("lot.pickFailed"));
    } finally {
      setLoading(false);
    }
  }

  const drawButton = (
    <Button
      size="sm"
      variant={estimated && !silent ? "default" : "outline"}
      onClick={() => setDraft({ ...NO_DRAFT, tool: "draw" })}
    >
      <SquareDashedMousePointer />
      {t("lot.draw")}
    </Button>
  );

  const askButton = (
    <Button
      size="sm"
      variant={silent ? "default" : "outline"}
      disabled={running}
      onClick={() => startAnalysis([store.id])}
    >
      {t("hint.askMap")}
    </Button>
  );

  return (
    <div className="space-y-4">
      {draft.tool === "view" && lot && !estimated && (
        <OwnLot
          store={store}
          save={save}
          readOnly={readOnly}
          onDrawPart={() =>
            setDraft({ ...NO_DRAFT, tool: "draw", ownPart: true })
          }
        />
      )}
      {draft.tool === "view" ? (
        <section className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium">{t("lot.title")}</h3>
          </div>
          {lot ? (
            <dl className="tabular grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("lot.area")}
                </dt>
                <dd>{t("lot.sqm", { value: num(lot.areaSqm) })}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  {t("store.capacity")}
                  <InfoButton label={t("store.capacity")}>
                    <p>{t("lot.capacityHelp", { value: SQM_PER_SPACE })}</p>
                  </InfoButton>
                </dt>
                <dd>
                  {estimated
                    ? MISSING
                    : t("store.spaces", {
                        value: num(capacityOf(lot.areaSqm)),
                      })}
                </dd>
              </div>
              {!estimated && lot.mappedSpaces && <MappedSpacesRow lot={lot} />}
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("lot.source")}
                </dt>
                <dd>{t(`lot.sourceOf.${lot.source}`)}</dd>
                <dd className="text-xs text-muted-foreground">
                  {isoDate(lot.date)}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">{t("lot.none")}</p>
          )}
          {!readOnly && (
            <>
              {lot?.needsCheck && store.ownLot !== false && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    silent
                      ? "lot.silentText"
                      : estimated
                        ? "lot.estimatedText"
                        : "lot.checkText",
                  )}
                </p>
              )}
              {lot && !lot.needsCheck && lotUnanswered(store) && (
                <p className="text-xs font-medium" role="status">
                  {t("lot.confirmedStillOpen")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {lot?.needsCheck && !estimated && store.ownLot !== false && (
                  <Button
                    size="sm"
                    variant={store.ownLot == null ? "outline" : "default"}
                    onClick={() => void save({ lotConfirmed: true })}
                  >
                    <Check />
                    {t("lot.confirm")}
                  </Button>
                )}
                {estimated ? (
                  silent ? (
                    <>
                      {askButton}
                      {drawButton}
                    </>
                  ) : (
                    <>
                      {drawButton}
                      {askButton}
                    </>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant={lot ? "outline" : "default"}
                    disabled={loading}
                    onClick={() => void pick()}
                  >
                    {loading ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Download />
                    )}
                    {t("lot.fromOsm")}
                  </Button>
                )}
                {lot && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDraft({
                        ...NO_DRAFT,
                        tool: "edit",
                        polygon: lot.polygon,
                      })
                    }
                  >
                    <Spline />
                    {t(estimated ? "lot.fromAssumed" : "lot.edit")}
                  </Button>
                )}
                {!estimated && drawButton}
              </div>
            </>
          )}
        </section>
      ) : (
        <Editor
          draft={draft}
          setDraft={setDraft}
          assumed={estimated ? lot?.polygon : undefined}
          onSave={async (polygon) => {
            const own = draft.ownPart ? { ownLot: true } : {};
            if (await save({ lot: { polygon }, ...own })) setDraft(NO_DRAFT);
          }}
        />
      )}
      {!readOnly && draft.tool === "view" && lot && toCheck > 0 && (
        <Button
          size="sm"
          variant={needsLotCheck(store) ? "outline" : "default"}
          onClick={onNext}
        >
          {t("lot.next", { formatted: num(toCheck) })}
          <ArrowRight />
        </Button>
      )}
      {/* It would keep the present shape, and an assumed one is no outline. */}
      {!readOnly && !estimated && <EarlierOutlines store={store} save={save} />}
    </div>
  );
}
