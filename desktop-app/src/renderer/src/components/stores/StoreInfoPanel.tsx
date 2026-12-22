import { useId, useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TickerSchema, type Store, type StorePatch } from "@shared/types";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { Textarea } from "@renderer/components/ui/textarea";
import { isoDate, MISSING, monthYear } from "@renderer/lib/format";

/** A year, a month or a day, as exact as the map states it. */
function openingDate(date: string): string {
  if (date.length === 4) return date;
  return date.length === 7 ? monthYear(`${date}-01`) : isoDate(date);
}

/** Who and where a store is, where that comes from, and the user's notes. */
export function StoreInfoPanel({
  store,
  save,
  onRemove,
  readOnly,
}: Readonly<{
  store: Store;
  save: (patch: StorePatch) => Promise<boolean>;
  onRemove: () => Promise<void>;
  readOnly: boolean;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [form, setForm] = useState({
    name: store.name,
    chain: store.chain,
    ticker: store.ticker ?? "",
    address: store.address ?? "",
    notes: store.notes ?? "",
  });
  const [removing, setRemoving] = useState(false);
  const ticker = form.ticker.trim().toUpperCase();
  const badTicker = ticker !== "" && !TickerSchema.safeParse(ticker).success;
  const patch: StorePatch = {
    ...(form.name.trim() !== store.name && { name: form.name.trim() }),
    ...(form.chain.trim() !== store.chain && { chain: form.chain.trim() }),
    ...(ticker !== (store.ticker ?? "") && { ticker: ticker || null }),
    ...(form.address.trim() !== (store.address ?? "") && {
      address: form.address.trim() || null,
    }),
    ...(form.notes.trim() !== (store.notes ?? "") && {
      notes: form.notes.trim() || null,
    }),
  };
  const valid =
    form.name.trim() !== "" && form.chain.trim() !== "" && !badTicker;
  const field = (
    key: "name" | "chain" | "ticker" | "address",
    max: number,
  ): React.JSX.Element => (
    <div className="grid gap-1.5" key={key}>
      <Label htmlFor={`${id}-${key}`} className="text-xs">
        {t(`store.field.${key}`)}
      </Label>
      <Input
        id={`${id}-${key}`}
        className="h-8"
        value={form[key]}
        maxLength={max}
        readOnly={readOnly}
        aria-invalid={(key === "ticker" && badTicker) || undefined}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <form
        className="space-y-3 rounded-lg border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && Object.keys(patch).length > 0) void save(patch);
        }}
      >
        <h3 className="text-sm font-medium">{t("store.about")}</h3>
        <div className="grid grid-cols-2 gap-3">
          {field("name", 300)}
          {field("address", 500)}
          {field("chain", 200)}
          {field("ticker", 10)}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-notes`} className="text-xs">
            {t("store.field.notes")}
          </Label>
          <Textarea
            id={`${id}-notes`}
            rows={3}
            value={form.notes}
            maxLength={10_000}
            readOnly={readOnly}
            onChange={(event) =>
              setForm({ ...form, notes: event.target.value })
            }
          />
        </div>
        {!readOnly && (
          <Button
            type="submit"
            size="sm"
            disabled={!valid || Object.keys(patch).length === 0}
          >
            {t("common.save")}
          </Button>
        )}
      </form>
      <section className="rounded-lg border p-3 text-sm">
        <h3 className="mb-2 font-medium">{t("store.origin")}</h3>
        <dl className="tabular grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted-foreground">{t("store.location")}</dt>
          <dd>{t(`store.sourceOf.${store.source}`)}</dd>
          <dt className="text-muted-foreground">{t("store.coordinates")}</dt>
          <dd>
            {store.lat.toFixed(5)}, {store.lon.toFixed(5)}
          </dd>
          <dt className="text-muted-foreground">{t("store.osm")}</dt>
          <dd>{store.osm ?? MISSING}</dd>
          <dt className="text-muted-foreground">{t("store.retrieved")}</dt>
          <dd>{isoDate(store.retrievedOn)}</dd>
          {store.openedOn && (
            <>
              <dt className="text-muted-foreground">{t("store.openedOn")}</dt>
              <dd>{openingDate(store.openedOn)}</dd>
            </>
          )}
          {store.lot && (
            <>
              <dt className="text-muted-foreground">{t("lot.title")}</dt>
              <dd>
                {t(`lot.sourceOf.${store.lot.source}`)}
                {", "}
                {isoDate(store.lot.date)}
                {store.lot.detail === "tiles" && (
                  <span className="block text-muted-foreground">
                    {t("lot.fromTiles")}
                  </span>
                )}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">{t("store.added")}</dt>
          <dd>{isoDate(store.addedAt)}</dd>
        </dl>
      </section>
      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          className="text-destructive"
          onClick={() => setRemoving(true)}
        >
          <Trash2 />
          {t("store.remove")}
        </Button>
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t("store.removeTitle", { name: store.name })}
        description={t("store.removeText")}
        action={t("store.remove")}
        onConfirm={onRemove}
      />
    </div>
  );
}
