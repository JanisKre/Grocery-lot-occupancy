import { useEffect, useId, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PlaceSuggestion } from "@shared/ipc-schema/places";
import { OsmRefSchema, TickerSchema } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { useQuery } from "@renderer/lib/useQuery";
import { cn } from "@renderer/lib/utils";
import { useAddStores } from "./useAddStores";

const TYPING_PAUSE_MS = 350;
const MIN_QUERY = 3;

/** One store by address or name, found in OpenStreetMap. */
export function AddByAddress(): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const { target, busy, add } = useAddStores();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<PlaceSuggestion | null>(null);
  const [form, setForm] = useState({ name: "", chain: "", ticker: "" });

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, loading } = useQuery(
    query.length >= MIN_QUERY ? query : null,
    () => window.api.placesAutocomplete({ query }),
  );
  const ticker = form.ticker.trim().toUpperCase();
  const badTicker = ticker !== "" && !TickerSchema.safeParse(ticker).success;
  const ready =
    place != null && form.name.trim() !== "" && form.chain.trim() !== "";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-search`}>{t("address.search")}</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id={`${id}-search`}
            type="search"
            className="pl-8"
            value={text}
            placeholder={t("address.placeholder")}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.length >= MIN_QUERY && (
          <ul className="divide-y rounded-lg border" aria-busy={loading}>
            {(data?.suggestions ?? []).map((hit) => (
              <li key={`${hit.lat} ${hit.lon} ${hit.label}`}>
                <button
                  type="button"
                  aria-pressed={hit === place}
                  className={cn(
                    "flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    hit === place && "bg-accent",
                  )}
                  onClick={() => {
                    setPlace(hit);
                    setForm({
                      ...form,
                      name: hit.name ?? hit.label.split(",")[0],
                      chain: hit.name ?? form.chain,
                    });
                  }}
                >
                  <MapPin
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span>
                    {hit.label}
                    {hit.approximate && (
                      <span className="block text-xs text-muted-foreground">
                        {t("address.approximate")}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
            {data && !loading && data.suggestions.length === 0 && (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                {t(
                  data.proxySignInMissing
                    ? "address.proxy"
                    : data.unavailable
                      ? "address.unavailable"
                      : "common.noResults",
                )}
              </li>
            )}
            {!data && loading && (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                {t("common.loading")}
              </li>
            )}
          </ul>
        )}
        {place && (
          <div className="mt-4 grid grid-cols-3 gap-3">
            {(["name", "chain", "ticker"] as const).map((key) => (
              <div key={key} className="grid gap-1.5">
                <Label htmlFor={`${id}-${key}`} className="text-xs">
                  {t(`store.field.${key}`)}
                </Label>
                <Input
                  id={`${id}-${key}`}
                  value={form[key]}
                  maxLength={key === "ticker" ? 10 : 200}
                  aria-invalid={(key === "ticker" && badTicker) || undefined}
                  onChange={(event) =>
                    setForm({ ...form, [key]: event.target.value })
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("address.note")}</p>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm">
          {target ? t("address.to", { name: target }) : t("address.toNew")}
        </p>
        <Button
          disabled={!ready || badTicker || busy}
          onClick={() =>
            void add([
              {
                name: form.name.trim(),
                chain: form.chain.trim(),
                ticker: ticker || null,
                state: place!.state,
                lat: place!.lat,
                lon: place!.lon,
                source: "manual",
                address: place!.address ?? place!.label.slice(0, 500),
                ...(place!.postcode ? { postcode: place!.postcode } : {}),
                ...(OsmRefSchema.safeParse(place!.osm).success
                  ? { osm: place!.osm }
                  : {}),
              },
            ])
          }
        >
          {t("add.andAnalyse")}
        </Button>
      </div>
    </div>
  );
}
