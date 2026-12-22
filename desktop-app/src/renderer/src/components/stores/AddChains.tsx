import { useMemo, useState } from "react";
import { ChevronsUpDown, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MIN_PAIRS } from "@shared/analysis/fill";
import { drawSizes } from "@shared/catalogue-draw";
import {
  CATALOGUE_SAMPLE_MAX,
  SEGMENTS,
  STUDY_SEED,
  WATCHLIST_MAX_STORES,
  type CatalogueChain,
  type Segment,
} from "@shared/types";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { SelectField } from "@renderer/components/common/SelectField";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Label } from "@renderer/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import { isoDate, num } from "@renderer/lib/format";
import {
  countingTimeText,
  DENSEST_CHAIN,
  expectedPairs,
} from "@renderer/lib/imageryDensity";
import { errorReason, notify } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import type { NewStore } from "@renderer/store/watchlistStore";
import { useAddStores } from "./useAddStores";

const ALL = "all";
/** Offered numbers of stores; the free images need all of them. */
const SAMPLE_SIZES = [ALL, "1000", "200", "100"] as const;

/** Stores of a chain that match the states (none chosen: every state). */
export function matchingStores(
  chain: CatalogueChain,
  states: ReadonlySet<string>,
): number {
  if (states.size === 0) return chain.stores;
  return [...states].reduce((sum, s) => sum + (chain.states[s] ?? 0), 0);
}

function StateFilter({
  chains,
  states,
  onChange,
}: Readonly<{
  chains: readonly CatalogueChain[];
  states: ReadonlySet<string>;
  onChange: (states: ReadonlySet<string>) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const all = useMemo(
    () => [...new Set(chains.flatMap((c) => Object.keys(c.states)))].sort(),
    [chains],
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="min-w-36 justify-between"
        >
          {states.size === 0
            ? t("filter.allStates")
            : t("add.statesChosen", { count: states.size })}
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-medium">{t("add.states")}</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={states.size === 0}
            onClick={() => onChange(new Set())}
          >
            {t("filter.allStates")}
          </Button>
        </div>
        <div className="grid max-h-64 grid-cols-5 gap-1.5 overflow-y-auto">
          {all.map((state) => (
            <Label key={state} className="gap-1.5 text-xs font-normal">
              <Checkbox
                checked={states.has(state)}
                onCheckedChange={(on) => {
                  const next = new Set(states);
                  if (on === true) next.add(state);
                  else next.delete(state);
                  onChange(next);
                }}
              />
              {state}
            </Label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Stores from the bundled list of US chains, drawn at random with the
 * study's fixed seed: the same choice always gives the same stores.
 */
export function AddChains(): React.JSX.Element {
  const { t } = useTranslation();
  const { target, held, busy, add } = useAddStores();
  const { data, error } = useQuery("catalogue", () => window.api.catalogue());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [states, setStates] = useState<ReadonlySet<string>>(new Set());
  const [size, setSize] = useState<(typeof SAMPLE_SIZES)[number]>(ALL);
  const [drawing, setDrawing] = useState(false);
  const chains = useMemo(() => data?.chains ?? [], [data]);
  const perChain = size === ALL ? null : Number(size);
  const chosen = chains.filter((c) => picked.has(c.ticker));
  const storesOf = (c: CatalogueChain): number =>
    Math.min(matchingStores(c, states), perChain ?? Infinity);
  // What the draw will take, as the main process works it out.
  const room = Math.min(CATALOGUE_SAMPLE_MAX, WATCHLIST_MAX_STORES - held);
  const asked = chosen.reduce((sum, c) => sum + storesOf(c), 0);
  const sizes = drawSizes(chosen.map(storesOf), room);
  const drawn = new Map(chosen.map((c, i) => [c.ticker, sizes[i]]));
  const total = sizes.reduce((sum, n) => sum + n, 0);
  const densest = chains.find((c) => c.ticker === DENSEST_CHAIN);
  // Mixed with others, the one chain that may be enough no longer is.
  const densestCut =
    densest != null &&
    picked.size > 1 &&
    storesOf(densest) === densest.stores &&
    densest.stores <= room &&
    (drawn.get(densest.ticker) ?? Infinity) < densest.stores;
  const stateless =
    states.size > 0 ? chosen.reduce((sum, c) => sum + c.withoutState, 0) : 0;

  function toggle(tickers: readonly string[], on: boolean): void {
    const next = new Set(picked);
    for (const ticker of tickers) {
      if (on) next.add(ticker);
      else next.delete(ticker);
    }
    setPicked(next);
  }

  /** All stores of the one chain that may be enough, and nothing else. */
  function pickDensest(): void {
    setPicked(new Set([DENSEST_CHAIN]));
    setStates(new Set());
    setSize(ALL);
  }

  async function draw(): Promise<void> {
    setDrawing(true);
    try {
      const sample = await window.api.sampleCatalogue({
        tickers: chosen.map((c) => c.ticker),
        perChain,
        states: states.size > 0 ? [...states] : null,
        seed: STUDY_SEED,
        room,
      });
      await add(sample.stores as NewStore[]);
    } catch (e) {
      notify.failed(e, t("add.failed"));
    } finally {
      setDrawing(false);
    }
  }

  if (error)
    return (
      <p className="text-sm text-destructive" role="alert">
        {errorReason(error)}
      </p>
    );
  if (!data)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {t("common.loading")}
      </p>
    );

  const expected = (chain: CatalogueChain): string => {
    const pairs = expectedPairs(
      chain.ticker,
      (drawn.get(chain.ticker) ?? storesOf(chain)) / chain.stores,
    );
    return pairs == null
      ? t("add.notMeasured")
      : t("add.about", { value: num(pairs) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Alert variant="warning" data-testid="expectation">
        <AlertTitle className="flex items-center gap-1">
          {t("add.expectTitle")}
          <InfoButton label={t("add.columnExpected")} align="end">
            <p>{t("add.expectSource")}</p>
            <p>{t("add.expectKnown")}</p>
          </InfoButton>
        </AlertTitle>
        {/* The list needs the room when the second notice is there. */}
        {asked <= total && (
          <AlertDescription>{t("add.expectText")}</AlertDescription>
        )}
        {picked.size === 0 && densest && (
          <AlertActions>
            <Button size="xs" variant="outline" onClick={pickDensest}>
              {t("add.pickDensest", { chain: densest.chain })}
            </Button>
          </AlertActions>
        )}
      </Alert>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <div className="flex items-center gap-2">
          <Label htmlFor="sample-size" className="text-xs">
            {t("add.perChain")}
          </Label>
          <SelectField
            id="sample-size"
            className="min-w-32"
            value={size}
            onChange={setSize}
            options={SAMPLE_SIZES.map((value) => ({
              value,
              label:
                value === ALL
                  ? t("add.allStores")
                  : t("add.random", { value: num(Number(value)) }),
            }))}
          />
          <InfoButton label={t("add.perChain")}>
            <p>{t("add.perChainHelp", { count: MIN_PAIRS })}</p>
            <p>{t("add.seedHelp", { seed: STUDY_SEED })}</p>
          </InfoButton>
        </div>
        <StateFilter chains={chains} states={states} onChange={setStates} />
        <div className="ml-auto flex gap-1">
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              toggle(
                chains.filter((c) => c.grocery).map((c) => c.ticker),
                true,
              )
            }
          >
            {t("add.pickGrocers")}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={picked.size === 0}
            onClick={() => setPicked(new Set())}
          >
            {t("add.pickNone")}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto rounded-lg border p-3">
        {SEGMENTS.map((segment: Segment) => {
          const rows = chains
            .filter((c) => c.segment === segment)
            .sort((a, b) => b.stores - a.stores);
          return (
            <fieldset key={segment}>
              <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
                {t(`segment.${segment}`)}
              </legend>
              <div className="grid gap-x-6 gap-y-1 md:grid-cols-2">
                {rows.map((chain) => (
                  <Label
                    key={chain.ticker}
                    className="gap-2 rounded-md px-1.5 py-1 font-normal hover:bg-accent"
                  >
                    <Checkbox
                      checked={picked.has(chain.ticker)}
                      onCheckedChange={(on) =>
                        toggle([chain.ticker], on === true)
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {chain.chain}{" "}
                      <span className="text-muted-foreground">
                        {chain.ticker}
                      </span>
                    </span>
                    {chain.ticker === DENSEST_CHAIN && (
                      <Badge variant="secondary">{t("add.recommended")}</Badge>
                    )}
                    {chain.delistedIn != null && (
                      <Badge variant="outline">
                        {t("table.delisted", { year: chain.delistedIn })}
                      </Badge>
                    )}
                    <span className="tabular text-right text-xs text-muted-foreground">
                      {(drawn.get(chain.ticker) ?? Infinity) <
                      matchingStores(chain, states)
                        ? t("add.partOf", {
                            part: num(drawn.get(chain.ticker)),
                            all: num(matchingStores(chain, states)),
                          })
                        : num(matchingStores(chain, states))}
                      <span className="block">{expected(chain)}</span>
                    </span>
                  </Label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("add.columnExpected")} · {data.attribution} ·{" "}
        {t("add.asOf", { date: isoDate(data.retrievedOn) })}
        {stateless > 0 &&
          ` · ${t("add.withoutState", { count: stateless, formatted: num(stateless) })}`}
      </p>
      {asked > total && (
        <Alert variant="warning" data-testid="cut">
          <AlertTitle>
            {room > 0
              ? t("add.cutTitle", { room: num(total), asked: num(asked) })
              : t("add.full", { max: num(WATCHLIST_MAX_STORES) })}
          </AlertTitle>
          {room > 0 && (
            <AlertDescription>
              <p>{t("add.cutText")}</p>
              {densestCut && (
                <p className="mt-1 font-medium">
                  {t("add.cutDensest", {
                    chain: densest.chain,
                    part: num(drawn.get(densest.ticker)),
                    all: num(densest.stores),
                  })}
                </p>
              )}
            </AlertDescription>
          )}
          {room > 0 && densestCut && (
            <AlertActions>
              <Button size="xs" variant="outline" onClick={pickDensest}>
                {t("add.onlyDensest", { chain: densest.chain })}
              </Button>
            </AlertActions>
          )}
        </Alert>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm" role="status">
          {picked.size === 0
            ? t("add.pickFirst")
            : t(target ? "add.toWatchlist" : "add.toNew", {
                count: total,
                formatted: num(total),
                name: target,
              })}
          {total > 0 && (
            <span className="block text-xs text-muted-foreground">
              {countingTimeText(t, total)}
            </span>
          )}
        </p>
        <Button
          disabled={total === 0 || busy || drawing}
          onClick={() => void draw()}
        >
          {(busy || drawing) && <Loader2 className="animate-spin" />}
          {t("start.addStores")}
        </Button>
      </div>
    </div>
  );
}
