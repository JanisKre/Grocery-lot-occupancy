import { useId, useState } from "react";
import { Download, PlugZap, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ImagerySourceTest } from "@shared/ipc-schema";
import {
  DATED_IMAGERY_MAX,
  ownImageId,
  type DatedImagery,
} from "@shared/imagery-own";
import { SOURCE_CLASSES, type SourceClass } from "@shared/image-series";
import { validateOverpassUrl } from "@shared/overpass-url";
import {
  isUsableTileTemplate,
  validateTileTemplate,
} from "@shared/tile-template";
import type { Settings } from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { SelectField } from "@renderer/components/common/SelectField";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { DatePicker } from "@renderer/components/ui/date-picker";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { isoDate, num } from "@renderer/lib/format";
import { useBusy } from "@renderer/lib/useBusy";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { SettingRow, SettingsSection } from "./SettingRow";
import { TestResult } from "./TestResult";

/** "0,2" or "0.2" metres per pixel; null when it is not a resolution. */
export function parseResolution(value: string): number | null {
  const n = Number(value.trim().replace(",", "."));
  return value.trim() !== "" && n > 0 && n <= 100 ? n : null;
}

/** Image source of the map, an own tile source, the detector, map data. */
export function ImagerySettings({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const { model, update } = useSettingsStore();
  const setView = useViewStore((s) => s.set);
  const connected = isUsableTileTemplate(settings.customTileUrl);
  const { busy, run } = useBusy<"provider">();

  return (
    <>
      <SettingsSection
        title={t("detector.title")}
        description={t("detector.text")}
        action={
          <Badge variant={model?.available ? "secondary" : "outline"}>
            {t(model?.available ? "detector.installed" : "detector.missing")}
          </Badge>
        }
      >
        <SettingRow
          label={model?.name ?? t("detector.none")}
          hint={
            model?.available && !model.isReleaseModel
              ? t("limitation.custom-detector")
              : t("limitation.detector-not-validated-us-satellite")
          }
        >
          <Button
            size="sm"
            variant={model?.available ? "outline" : "default"}
            onClick={() => setView({ modelWizardOpen: true })}
          >
            {!model?.available && <Download />}
            {t(model?.available ? "detector.manage" : "model.install")}
          </Button>
        </SettingRow>
      </SettingsSection>
      <SettingsSection
        title={t("imagery.title")}
        description={t("imagery.text")}
      >
        <SettingRow label={t("imagery.map")} hint={t("imagery.mapHint")}>
          <SelectField
            label={t("imagery.map")}
            value={settings.imageryProvider}
            disabled={!connected || busy != null}
            options={[
              { value: "esri", label: "Esri World Imagery" },
              {
                value: "custom",
                label: settings.customImagery?.name ?? t("imagery.own"),
              },
            ]}
            onChange={(imageryProvider) =>
              void run("provider", () => update({ imageryProvider }))
            }
          />
        </SettingRow>
        <SettingRow
          stacked
          label={t("imagery.own")}
          hint={t("imagery.ownHint")}
        >
          <OwnSource
            // The saved values are the starting point of the next edit.
            key={JSON.stringify([
              settings.customTileUrl,
              settings.customImagery,
            ])}
            settings={settings}
          />
        </SettingRow>
        <SettingRow
          stacked
          label={t("imagery.dated.title")}
          hint={t("imagery.dated.hint")}
        >
          <DatedImages entries={settings.datedImagery ?? []} />
        </SettingRow>
      </SettingsSection>
      <SettingsSection title={t("overpass.title")}>
        <SettingRow stacked label={t("overpass.own")} hint={t("overpass.hint")}>
          <OverpassField
            key={settings.overpassUrl ?? ""}
            saved={settings.overpassUrl ?? ""}
          />
        </SettingRow>
      </SettingsSection>
    </>
  );
}

function Field({
  id,
  label,
  help,
  error,
  className,
  children,
}: Readonly<{
  id: string;
  label: string;
  help?: string;
  error?: string | null;
  className?: string;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <div className={className}>
      <Label htmlFor={id} className="mb-1.5">
        {label}
      </Label>
      {children}
      {(error || help) && (
        <p
          className={
            error
              ? "mt-1 text-xs text-destructive"
              : "mt-1 text-xs text-muted-foreground"
          }
        >
          {error || help}
        </p>
      )}
    </div>
  );
}

function OwnSource({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const update = useSettingsStore((s) => s.update);
  const stated = settings.customImagery;
  const saved = {
    url: settings.customTileUrl ?? "",
    name: stated?.name ?? "",
    attribution: stated?.attribution ?? "",
    resolution: stated?.resolutionM ? num(stated.resolutionM, 3) : "",
  };
  const [draft, setDraft] = useState(saved);
  const [test, setTest] = useState<ImagerySourceTest | null>(null);
  const { busy, run } = useBusy<"save" | "test" | "remove">();
  // The sample tile is asked for where the stores are: a source can answer
  // and still not cover them.
  const store = useWatchlistStore((s) =>
    s.active && !s.active.synthetic ? s.active.stores[0] : undefined,
  );

  const url = draft.url.trim() ? validateTileTemplate(draft.url) : null;
  const resolutionM = parseResolution(draft.resolution);
  const badResolution = draft.resolution.trim() !== "" && resolutionM == null;
  const dirty = (Object.keys(saved) as Array<keyof typeof saved>).some(
    (key) => draft[key].trim() !== saved[key],
  );
  const connected = isUsableTileTemplate(settings.customTileUrl);
  const input = (
    key: keyof typeof saved,
    maxLength: number,
  ): React.ComponentProps<typeof Input> => ({
    id: `${id}-${key}`,
    value: draft[key],
    maxLength,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!url?.ok || badResolution) return;
        void run("save", () =>
          update({
            customTileUrl: url.template,
            customImagery: {
              name: draft.name.trim() || undefined,
              attribution: draft.attribution.trim() || undefined,
              resolutionM: resolutionM ?? undefined,
            },
          }),
        );
      }}
    >
      <Field
        id={`${id}-url`}
        label={t("imagery.url")}
        help={t("imagery.urlHelp")}
        error={url?.ok === false ? t(`imagery.problem.${url.problem}`) : null}
      >
        <Input
          {...input("url", 2_048)}
          placeholder="https://…/{z}/{x}/{y}.jpg"
          spellCheck={false}
          aria-invalid={url?.ok === false}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`${id}-name`} label={t("common.name")}>
          <Input {...input("name", 80)} />
        </Field>
        <Field id={`${id}-attribution`} label={t("imagery.attribution")}>
          <Input {...input("attribution", 200)} placeholder="© …" />
        </Field>
        <Field
          id={`${id}-resolution`}
          label={t("imagery.resolution")}
          error={badResolution ? t("imagery.resolutionError") : null}
        >
          <Input
            {...input("resolution", 10)}
            inputMode="decimal"
            placeholder={num(0.2, 1)}
            aria-invalid={badResolution}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("imagery.resolutionHelp")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <BusyButton
          type="submit"
          variant="default"
          busy={busy === "save"}
          disabled={!dirty || !url?.ok || badResolution || busy != null}
        >
          {t("common.save")}
        </BusyButton>
        {connected && (
          <>
            <BusyButton
              type="button"
              icon={PlugZap}
              busy={busy === "test"}
              // The test asks the saved source.
              disabled={dirty || busy != null}
              onClick={() =>
                void run("test", async () =>
                  setTest(
                    await window.api.testCustomImagery(
                      store
                        ? { point: { lat: store.lat, lon: store.lon } }
                        : {},
                    ),
                  ),
                )
              }
            >
              {t("common.test")}
            </BusyButton>
            <BusyButton
              type="button"
              variant="ghost"
              busy={busy === "remove"}
              disabled={busy != null}
              onClick={() =>
                void run("remove", () =>
                  update({
                    customTileUrl: null,
                    customImagery: null,
                    imageryProvider: "esri",
                  }),
                )
              }
            >
              {t("imagery.remove")}
            </BusyButton>
          </>
        )}
      </div>
      {test && (
        <div className="flex items-start gap-3">
          {test.preview && (
            <img
              src={test.preview}
              alt={t("imagery.testImage")}
              className="size-24 shrink-0 rounded-md border"
            />
          )}
          <TestResult
            ok={test.ok}
            text={t(`imagery.test.${test.code}`, { status: test.status ?? "" })}
            detail={test.detail}
          />
        </div>
      )}
    </form>
  );
}

/** The own dated images: the entries, and a form that adds one. */
function DatedImages({
  entries,
}: Readonly<{ entries: readonly DatedImagery[] }>): React.JSX.Element {
  const { t } = useTranslation();
  const update = useSettingsStore((s) => s.update);
  const [removing, setRemoving] = useState<DatedImagery | null>(null);
  const full = entries.length >= DATED_IMAGERY_MAX;
  return (
    <div className="space-y-3">
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("imagery.dated.none")}
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {entries.map((entry) => (
            <li
              key={ownImageId(entry)}
              className="flex items-center gap-3 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate">
                  {entry.name}, {isoDate(entry.capturedAt)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    t(`strip.class.${entry.sourceClass}`),
                    t("strip.metres", { value: num(entry.resolutionM, 2) }),
                    entry.licence,
                    !entry.countingAllowed && t("imagery.dated.noCounting"),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
              <HintButton
                variant="ghost"
                size="icon-sm"
                aria-label={t("imagery.dated.remove", { name: entry.name })}
                onClick={() => setRemoving(entry)}
              >
                <Trash2 />
              </HintButton>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="text-xs text-muted-foreground">
          {t("imagery.dated.full", { max: DATED_IMAGERY_MAX })}
        </p>
      ) : (
        <Disclosure title={t("imagery.dated.add")}>
          {/* A saved entry leaves an empty form. */}
          <DatedImageForm key={entries.length} entries={entries} />
        </Disclosure>
      )}
      <ConfirmDialog
        open={removing != null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t("imagery.dated.remove", { name: removing?.name ?? "" })}
        description={t("imagery.dated.removeText")}
        action={t("imagery.remove")}
        onConfirm={() =>
          update({ datedImagery: entries.filter((e) => e !== removing) })
        }
      />
    </div>
  );
}

function DatedImageForm({
  entries,
}: Readonly<{ entries: readonly DatedImagery[] }>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const update = useSettingsStore((s) => s.update);
  const { busy, run } = useBusy<"save">();
  const [draft, setDraft] = useState({
    url: "",
    name: "",
    vendor: "",
    resolution: "",
    attribution: "",
    licence: "",
  });
  const [capturedAt, setCapturedAt] = useState<string>();
  const [sourceClass, setSourceClass] = useState<SourceClass>();
  const [countingAllowed, setCountingAllowed] = useState(false);

  const url = draft.url.trim() ? validateTileTemplate(draft.url) : null;
  const resolutionM = parseResolution(draft.resolution);
  const badResolution = draft.resolution.trim() !== "" && resolutionM == null;
  const duplicate =
    url?.ok === true &&
    entries.some((e) => e.url === url.template && e.capturedAt === capturedAt);
  const entry =
    url?.ok &&
    !duplicate &&
    capturedAt &&
    sourceClass &&
    resolutionM != null &&
    draft.name.trim() &&
    draft.licence.trim()
      ? {
          url: url.template,
          capturedAt,
          name: draft.name.trim(),
          vendor: draft.vendor.trim() || undefined,
          sourceClass,
          resolutionM,
          attribution: draft.attribution.trim() || undefined,
          licence: draft.licence.trim(),
          countingAllowed,
        }
      : null;
  const input = (
    key: keyof typeof draft,
    maxLength: number,
  ): React.ComponentProps<typeof Input> => ({
    id: `${id}-${key}`,
    value: draft[key],
    maxLength,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!entry) return;
        const addedAt = new Date().toISOString();
        void run("save", () =>
          update({ datedImagery: [...entries, { ...entry, addedAt }] }),
        );
      }}
    >
      <Field
        id={`${id}-url`}
        label={t("imagery.url")}
        help={t("imagery.dated.urlHelp")}
        error={
          url?.ok === false
            ? t(`imagery.problem.${url.problem}`)
            : duplicate
              ? t("imagery.dated.duplicate")
              : null
        }
      >
        <Input
          {...input("url", 2_048)}
          placeholder="https://…&BBOX={bbox-epsg-3857}"
          spellCheck={false}
          aria-invalid={url?.ok === false || duplicate}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-name`} label={t("common.name")}>
          <Input {...input("name", 80)} />
        </Field>
        <Field id={`${id}-day`} label={t("imagery.dated.captured")}>
          <DatePicker
            id={`${id}-day`}
            value={capturedAt}
            max={new Date().toISOString().slice(0, 10)}
            onChange={setCapturedAt}
          />
        </Field>
        <Field id={`${id}-kind`} label={t("imagery.dated.kind")}>
          <SelectField
            id={`${id}-kind`}
            size="default"
            className="w-full"
            value={sourceClass}
            options={SOURCE_CLASSES.map((value) => ({
              value,
              label: t(`strip.class.${value}`),
            }))}
            onChange={setSourceClass}
          />
        </Field>
        <Field
          id={`${id}-resolution`}
          label={t("imagery.resolution")}
          error={badResolution ? t("imagery.resolutionError") : null}
        >
          <Input
            {...input("resolution", 10)}
            inputMode="decimal"
            placeholder={num(0.15, 2)}
            aria-invalid={badResolution}
          />
        </Field>
        <Field
          id={`${id}-vendor`}
          label={t("imagery.dated.vendor")}
          help={t("imagery.dated.vendorHelp")}
        >
          <Input {...input("vendor", 80)} />
        </Field>
        <Field id={`${id}-attribution`} label={t("imagery.attribution")}>
          <Input {...input("attribution", 200)} placeholder="© …" />
        </Field>
      </div>
      <Field id={`${id}-licence`} label={t("imagery.dated.licence")}>
        <Input {...input("licence", 300)} />
      </Field>
      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-counting`}
          checked={countingAllowed}
          onCheckedChange={(checked) => setCountingAllowed(checked === true)}
        />
        <div>
          <Label htmlFor={`${id}-counting`}>
            {t("imagery.dated.counting")}
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("imagery.dated.countingHelp")}
          </p>
        </div>
      </div>
      <BusyButton
        type="submit"
        variant="default"
        busy={busy === "save"}
        disabled={!entry || busy != null}
      >
        {t("common.save")}
      </BusyButton>
    </form>
  );
}

function OverpassField({
  saved,
}: Readonly<{ saved: string }>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const update = useSettingsStore((s) => s.update);
  const [draft, setDraft] = useState(saved);
  const { busy, run } = useBusy<"save">();
  const url = draft.trim() ? validateOverpassUrl(draft) : null;
  return (
    <form
      className="flex items-start gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (url && !url.ok) return;
        void run("save", () => update({ overpassUrl: url ? url.url : null }));
      }}
    >
      <div className="min-w-0 flex-1">
        <Input
          id={id}
          aria-label={t("overpass.own")}
          value={draft}
          maxLength={500}
          spellCheck={false}
          placeholder="https://…/api/interpreter"
          aria-invalid={url?.ok === false}
          onChange={(event) => setDraft(event.target.value)}
        />
        {url?.ok === false && (
          <p className="mt-1 text-xs text-destructive">
            {t(`overpass.problem.${url.problem}`)}
          </p>
        )}
      </div>
      <BusyButton
        type="submit"
        size="default"
        busy={busy === "save"}
        disabled={draft.trim() === saved || url?.ok === false}
      >
        {t("common.save")}
      </BusyButton>
    </form>
  );
}
