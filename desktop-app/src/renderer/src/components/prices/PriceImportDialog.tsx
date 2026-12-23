import { useState } from "react";
import { FileSpreadsheet, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  TickerSchema,
  type PriceColumns,
  type PricePreview,
  type PriceRole,
} from "@shared/types";
import { FileDrop } from "@renderer/components/common/FileDrop";
import { SelectField } from "@renderer/components/common/SelectField";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { decodeImportText } from "@renderer/lib/decodeText";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { heldOutJumpsText, openJumps } from "@renderer/lib/priceJumps";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

const NONE = " ";

/**
 * Imports the daily closes of one ticker, or of the market series, from a
 * CSV file. The app reads and checks the file first and says what it found;
 * nothing is stored until the import is confirmed, and then as a whole.
 */
export function PriceImportDialog({
  symbol: initialSymbol,
  role,
}: Readonly<{ symbol: string; role: PriceRole }>): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const navigate = useNavigate();
  const touch = useWatchlistStore((s) => s.touch);
  const [symbol, setSymbol] = useState(initialSymbol);
  const [file, setFile] = useState<{ name: string; content: string } | null>(
    null,
  );
  const [preview, setPreview] = useState<PricePreview | null>(null);
  const [adjusted, setAdjusted] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = (): void => setView({ priceImport: null });

  async function check(
    next: { name: string; content: string },
    columns: PriceColumns | null,
  ): Promise<void> {
    setBusy(true);
    try {
      const found = await window.api.previewPriceFile({
        content: next.content,
        fileName: next.name,
        columns,
      });
      setFile(next);
      setPreview(found);
      setAdjusted(found.adjusted);
    } catch (error) {
      notify.failed(error, t("prices.readFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function read(picked: File): Promise<void> {
    const decoded = decodeImportText(await picked.arrayBuffer());
    if (decoded.ok)
      await check({ name: picked.name, content: decoded.text }, null);
    else notify.error(t("common.notText", { name: picked.name }));
  }

  async function store(): Promise<void> {
    if (!file || !preview?.columns) return;
    setBusy(true);
    try {
      const name = symbol.trim().toUpperCase();
      const { jumps } = await window.api.importPriceFile({
        content: file.content,
        fileName: file.name,
        columns: preview.columns,
        symbol: name,
        role,
        adjusted,
      });
      notify.success(t("prices.imported", { symbol: name }));
      touch();
      setView({
        priceImport: null,
        priceJumps: openJumps(jumps) > 0 ? { symbol: name, role } : null,
      });
    } catch (error) {
      setBusy(false);
      notify.failed(error, t("prices.importFailed"));
    }
  }

  const columns = preview?.columns;
  const setColumn = (key: keyof PriceColumns, value: string): void => {
    if (!file) return;
    const next = {
      date: columns?.date ?? "",
      close: columns?.close ?? null,
      adjusted: columns?.adjusted ?? null,
      [key]: value === NONE ? null : value,
    };
    if (next.date) void check(file, next);
    else if (preview) setPreview({ ...preview, columns: next });
  };
  const validSymbol = TickerSchema.safeParse(symbol).success;
  const heldOut = preview && heldOutJumpsText(t, preview, role);
  const ready = !!columns && preview.problems.length === 0 && preview.days > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t(`prices.importTitle.${role}`)}</DialogTitle>
          <DialogDescription>{t("prices.importText")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid max-w-60 gap-1.5">
            <Label htmlFor="price-symbol">{t("prices.symbol")}</Label>
            <Input
              id="price-symbol"
              value={symbol}
              maxLength={10}
              aria-invalid={!validSymbol}
              onChange={(event) => setSymbol(event.target.value.toUpperCase())}
            />
          </div>
          {!preview || !file ? (
            <FileDrop
              accept=".csv,.txt"
              title={t("prices.dropTitle")}
              hint={t("prices.dropHint")}
              onFile={(picked) => void read(picked)}
            />
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <FileSpreadsheet
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setPreview(null);
                    setFile(null);
                  }}
                >
                  {t("prices.otherFile")}
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {(["date", "close", "adjusted"] as const).map((key) => (
                  <div key={key} className="grid gap-1.5">
                    <Label htmlFor={`price-${key}`} className="text-xs">
                      {t(`prices.column.${key}`)}
                    </Label>
                    <SelectField
                      id={`price-${key}`}
                      className="w-full min-w-0"
                      value={columns?.[key] ?? NONE}
                      disabled={busy}
                      onChange={(value) => setColumn(key, value)}
                      options={[
                        { value: NONE, label: t("prices.noColumn") },
                        ...preview.headers
                          .filter(Boolean)
                          .map((header) => ({ value: header, label: header })),
                      ]}
                    />
                  </div>
                ))}
              </div>
              {preview.problems.length > 0 ? (
                <Alert variant="destructive" icon={TriangleAlert}>
                  <AlertTitle>{t("prices.problemsTitle")}</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4">
                      {preview.problems.map((problem) => (
                        <li key={problem.code}>
                          {t(`prices.problem.${problem.code}`)}
                          {problem.row != null &&
                            ` ${t("prices.problemRows", {
                              row: num(problem.row),
                              rows: num(problem.rows),
                            })}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <p className="text-sm">
                    {t("prices.found", {
                      count: preview.days,
                      formatted: num(preview.days),
                      from: isoDate(preview.from),
                      to: isoDate(preview.to),
                    })}
                  </p>
                  <Label className="items-start gap-2 font-normal">
                    <Checkbox
                      checked={adjusted}
                      onCheckedChange={(next) => setAdjusted(next === true)}
                    />
                    <span>
                      {t("prices.isAdjusted")}
                      <span className="block text-xs text-muted-foreground">
                        {t("prices.isAdjustedHelp")}
                      </span>
                    </span>
                  </Label>
                  {(preview.jumps.length > 0 || heldOut) && (
                    <Alert variant="warning" icon={TriangleAlert}>
                      <AlertTitle>{t("prices.jumpsTitle")}</AlertTitle>
                      <AlertDescription>
                        {preview.jumps.length > 0 && (
                          <p>
                            {t("prices.jumpsText", {
                              dates: preview.jumps
                                .slice(0, 5)
                                .map((day) => isoDate(day))
                                .join(", "),
                            })}
                          </p>
                        )}
                        {heldOut && <p>{heldOut}</p>}
                      </AlertDescription>
                    </Alert>
                  )}
                </>
              )}
            </>
          )}
          {!preview && (
            <p className="text-sm text-muted-foreground">
              {t("prices.noFile")}{" "}
              <Button
                variant="link"
                size="inline"
                onClick={() => {
                  close();
                  void navigate("/settings?section=prices");
                }}
              >
                {t("prices.toProviders")}
              </Button>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("prices.importNote")}
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!ready || busy || !validSymbol}
            onClick={() => void store()}
          >
            {t("prices.importAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
