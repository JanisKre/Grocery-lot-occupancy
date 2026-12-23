import { useMemo, useState } from "react";
import { FileUp, LineChart, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PriceKeyTest } from "@shared/ipc-schema";
import {
  DEFAULT_MARKET_SYMBOL,
  PriceProviderSchema,
  type PriceProvider,
  type PriceRole,
  type PriceSeriesInfo,
} from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { PriceKeyField } from "@renderer/components/prices/PriceKeyField";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { formatDateTime, isoDate, MISSING } from "@renderer/lib/format";
import {
  loadPrices,
  PRICE_PROVIDERS,
  usePriceLoad,
} from "@renderer/lib/loadPrices";
import { errorReason } from "@renderer/lib/notify";
import { heldOutJumpsText, openJumps } from "@renderer/lib/priceJumps";
import { useBusy } from "@renderer/lib/useBusy";
import { useQuery } from "@renderer/lib/useQuery";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistKey,
  useWatchlistStore,
} from "@renderer/store/watchlistStore";
import { ManagedLock } from "./ManagedPolicy";
import { SettingRow, SettingsSection } from "./SettingRow";
import { TestResult } from "./TestResult";

interface Row {
  symbol: string;
  role: PriceRole;
  name: string;
  info: PriceSeriesInfo | null;
}

/** Which prices are stored, where they came from, and how to get more. */
export function PriceSettings(): React.JSX.Element {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active);
  const touch = useWatchlistStore((s) => s.touch);
  const key = useWatchlistKey();
  const setView = useViewStore((s) => s.set);
  const status = useQuery(key ?? "prices", () => window.api.priceStatus());
  const { busy, run } = useBusy<string>();
  const loading = usePriceLoad((s) => s.running);
  const [chosen, setChosen] = useState<PriceProvider | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [test, setTest] = useState<PriceKeyTest | null>(null);

  const rows = useMemo((): Row[] => {
    const series = status.data?.series ?? [];
    const market = series.find((s) => s.role === "market");
    const names = new Map(
      (watchlist?.synthetic ? [] : (watchlist?.stores ?? [])).flatMap((s) =>
        s.ticker ? [[s.ticker, s.chain] as const] : [],
      ),
    );
    const chains = series.filter((s) => s.role === "chain");
    const symbols = new Set([...names.keys(), ...chains.map((s) => s.symbol)]);
    return [
      {
        symbol: market?.symbol ?? DEFAULT_MARKET_SYMBOL,
        role: "market",
        name: t("prices.market"),
        info: market ?? null,
      },
      ...[...symbols].sort().map((symbol) => ({
        symbol,
        role: "chain" as const,
        name: names.get(symbol) ?? MISSING,
        info: chains.find((s) => s.symbol === symbol) ?? null,
      })),
    ];
  }, [status.data, watchlist, t]);

  const stored = status.data?.provider ?? null;
  const canFetch = stored != null && status.data?.providerAllowed === true;
  const provider = chosen ?? stored ?? "twelvedata";
  const reload = (): void => {
    status.reload();
    touch();
  };

  const providerSection = (
    <SettingsSection
      title={t("prices.provider")}
      description={t("prices.providerText")}
    >
      <div className="space-y-4 py-4">
        {status.data?.providerAllowed === false ? (
          <ManagedLock locked>
            <p className="text-sm">{t("errors.PRICE_BLOCKED_BY_POLICY")}</p>
          </ManagedLock>
        ) : (
          <>
            <RadioGroup
              value={provider}
              aria-label={t("prices.provider")}
              onValueChange={(value) => {
                setTest(null);
                setChosen(value as PriceProvider);
              }}
            >
              {PriceProviderSchema.options.map((option) => (
                <Label key={option} className="items-start gap-2 font-normal">
                  <RadioGroupItem value={option} />
                  <span>
                    <span className="font-medium">
                      {PRICE_PROVIDERS[option].name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t(`prices.providerHint.${option}`)}
                    </span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
            <PriceKeyField
              key={provider}
              provider={provider}
              stored={stored === provider}
              onStored={() => {
                setTest(null);
                status.reload();
              }}
              onRemoved={() => {
                setTest(null);
                status.reload();
              }}
            />
            {stored === provider && (
              <div className="flex flex-wrap items-center gap-3">
                <BusyButton
                  icon={PlugZap}
                  busy={busy === "test"}
                  disabled={busy != null}
                  onClick={() =>
                    void run("test", async () =>
                      setTest(await window.api.testPriceApiKey()),
                    )
                  }
                >
                  {t("common.test")}
                </BusyButton>
                {test && (
                  <TestResult
                    ok={test.ok}
                    text={t(`prices.test.${test.code}`)}
                    detail={test.detail}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  );

  return (
    <>
      {/* Without a key, getting one comes first. */}
      {!canFetch && providerSection}
      <SettingsSection
        title={t("prices.stored")}
        description={t("prices.storedText")}
        action={
          canFetch && (
            <BusyButton
              icon={RefreshCw}
              busy={loading}
              disabled={busy != null}
              onClick={() => void loadPrices(rows)}
            >
              {t("prices.fetchAll")}
            </BusyButton>
          )
        }
      >
        <div className="py-2">
          {status.error != null && (
            <EmptyState
              compact
              icon={LineChart}
              title={t("common.operationFailed")}
              description={errorReason(status.error)}
            />
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("prices.symbol")}</TableHead>
                <TableHead>{t("prices.range")}</TableHead>
                <TableHead>{t("prices.source")}</TableHead>
                <TableHead>{t("prices.kind")}</TableHead>
                <TableHead>
                  <span className="sr-only">{t("common.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={`${row.role} ${row.symbol}`}>
                  <TableCell>
                    <p className="font-medium">{row.symbol}</p>
                    <p className="text-xs text-muted-foreground">{row.name}</p>
                  </TableCell>
                  {row.info ? (
                    <>
                      <TableCell className="tabular-nums">
                        {isoDate(row.info.from)} – {isoDate(row.info.to)}
                      </TableCell>
                      <TableCell className="max-w-64">
                        <p className="truncate" title={row.info.sourceName}>
                          {row.info.sourceName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(row.info.retrievedAt)} ·{" "}
                          <span title={row.info.hash}>
                            SHA-256 {row.info.hash.slice(0, 8)}
                          </span>
                        </p>
                      </TableCell>
                      <TableCell>
                        {t(
                          row.info.adjusted
                            ? "prices.kindAdjusted"
                            : "prices.kindRaw",
                        )}
                        {row.info.jumps.length > 0 && (
                          <Button
                            variant="link"
                            size="inline"
                            className="block text-xs"
                            onClick={() =>
                              setView({
                                priceJumps: {
                                  symbol: row.symbol,
                                  role: row.role,
                                },
                              })
                            }
                          >
                            {openJumps(row.info.jumps) > 0
                              ? t("jumps.open", {
                                  count: openJumps(row.info.jumps),
                                })
                              : t("jumps.confirmed", {
                                  count: row.info.jumps.length,
                                })}
                          </Button>
                        )}
                        {row.info.heldOutJumps && (
                          <p className="max-w-56 text-xs whitespace-normal text-muted-foreground">
                            {heldOutJumpsText(t, row.info, row.role)}
                          </p>
                        )}
                      </TableCell>
                    </>
                  ) : (
                    <TableCell colSpan={3} className="text-muted-foreground">
                      {t("prices.noneStored")}
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          setView({
                            priceImport: {
                              symbol: row.symbol,
                              role: row.role,
                              file: true,
                            },
                          })
                        }
                      >
                        <FileUp />
                        {t("prices.import")}
                      </Button>
                      {row.info && (
                        <HintButton
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("prices.removeOf", {
                            symbol: row.symbol,
                          })}
                          onClick={() => setRemoving(row)}
                        >
                          <Trash2 />
                        </HintButton>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-3 max-w-prose text-xs text-muted-foreground">
            {t("prices.importNote")}
          </p>
        </div>
      </SettingsSection>
      {canFetch && providerSection}
      <SettingsSection title={t("prices.rules")}>
        <SettingRow
          label={t("prices.ruleAdjusted")}
          hint={t("prices.ruleAdjustedText")}
        />
        <SettingRow
          label={t("prices.ruleMarket")}
          hint={t("prices.ruleMarketText")}
        />
        <SettingRow
          label={t("prices.ruleReplace")}
          hint={t("prices.ruleReplaceText")}
        />
      </SettingsSection>
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={() => setRemoving(null)}
          title={t("prices.removeTitle", { symbol: removing.symbol })}
          description={t("prices.removeText")}
          action={t("prices.remove")}
          onConfirm={async () => {
            await window.api.removePrices({
              symbol: removing.symbol,
              role: removing.role,
            });
            reload();
          }}
        />
      )}
    </>
  );
}
