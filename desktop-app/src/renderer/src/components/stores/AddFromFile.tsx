import { useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  IMPORT_FIELDS,
  type ColumnOverrides,
  type ImportField,
} from "@shared/import-fields";
import type { ImportIssue, ImportResult, ImportRow } from "@shared/types";
import { FileDrop } from "@renderer/components/common/FileDrop";
import { SelectField } from "@renderer/components/common/SelectField";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { Progress } from "@renderer/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { decodeImportText } from "@renderer/lib/decodeText";
import { num } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import type { NewStore } from "@renderer/store/watchlistStore";
import { useAddStores } from "./useAddStores";

const NONE = " ";
const SHOWN_ROWS = 8;

type Source =
  | { name: string; kind: "csv"; content: string }
  | { name: string; kind: "xlsx"; base64: string };

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A row that has its coordinates as a store to add. */
export function rowToStore(
  row: ImportRow,
  at: { lat: number; lon: number },
): NewStore {
  const { row: _row, lat: _lat, lon: _lon, ...rest } = row;
  return { ...rest, ...at, source: "import" };
}

/**
 * Stores from the user's own CSV or Excel file. The main process reads it
 * and guesses the columns; the user can assign them differently. Rows with
 * an address but no coordinates are looked up in OpenStreetMap.
 */
export function AddFromFile(): React.JSX.Element {
  const { t } = useTranslation();
  const { target, busy, add } = useAddStores();
  const [source, setSource] = useState<Source | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [showRepeats, setShowRepeats] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [lookup, setLookup] = useState<{ done: number; total: number } | null>(
    null,
  );

  async function parse(
    from: Source,
    overrides?: ColumnOverrides,
  ): Promise<void> {
    setParsing(true);
    try {
      const options = overrides ? { overrides } : {};
      const parsed =
        from.kind === "csv"
          ? await window.api.parseCsv({ content: from.content, ...options })
          : await window.api.parseXlsx({ base64: from.base64, ...options });
      setSource(from);
      setShowRepeats(false);
      setResult(parsed);
    } catch (error) {
      notify.error(t("file.failed"), { cause: error });
    } finally {
      setParsing(false);
    }
  }

  async function read(file: File): Promise<void> {
    const buffer = await file.arrayBuffer();
    if (/\.xlsx$/i.test(file.name)) {
      await parse({ name: file.name, kind: "xlsx", base64: toBase64(buffer) });
      return;
    }
    const decoded = decodeImportText(buffer);
    if (decoded.ok)
      await parse({ name: file.name, kind: "csv", content: decoded.text });
    else notify.error(t("common.notText", { name: file.name }));
  }

  function assign(column: string, field: string): void {
    if (!result || !source) return;
    const overrides: ColumnOverrides = {};
    for (const c of result.columns)
      if (c.field && c.name !== column && c.field !== field)
        overrides[c.field] = c.name;
    if (field !== NONE) overrides[field as ImportField] = column;
    void parse(source, overrides);
  }

  const issues = useMemo(() => {
    const groups = Map.groupBy(
      result?.issues ?? [],
      (issue: ImportIssue) => `${issue.severity} ${issue.code}`,
    );
    return [...groups].map(([key, [first, ...more]]) => ({
      key,
      code: first.code,
      severity: first.severity,
      rows: [first, ...more].map((issue) => issue.row),
    }));
  }, [result]);

  async function store(): Promise<void> {
    const rows = result?.rows ?? [];
    const placed = rows.flatMap((row) =>
      row.lat != null && row.lon != null
        ? [rowToStore(row, { lat: row.lat, lon: row.lon })]
        : [],
    );
    const open = rows.filter((row) => row.lat == null || row.lon == null);
    let missing = 0;
    let failure: unknown = null;
    if (open.length > 0) {
      setLookup({ done: 0, total: open.length });
      for (const [index, row] of open.entries()) {
        try {
          const [hit] = await window.api.geocode({
            query: [row.address, row.postcode, row.state]
              .filter(Boolean)
              .join(", "),
          });
          if (hit)
            placed.push({
              ...rowToStore(row, { lat: hit.lat, lon: hit.lon }),
              state: row.state ?? hit.state,
            });
          else missing += 1;
        } catch (error) {
          missing += 1;
          failure = error;
        }
        setLookup({ done: index + 1, total: open.length });
      }
      setLookup(null);
    }
    if (missing > 0)
      notify.warning(
        t("file.notFound", { count: missing, formatted: num(missing) }),
        { description: failure ? errorReason(failure) : undefined },
      );
    if (placed.length > 0) await add(placed);
  }

  if (!source || !result)
    return (
      <div className="space-y-3">
        <FileDrop
          accept=".csv,.txt,.xlsx"
          title={t("file.drop")}
          hint={t("file.hint")}
          onFile={(file) =>
            void read(file).catch((e: unknown) => notify.failed(e))
          }
        />
        <p className="text-xs text-muted-foreground">{t("file.lookupNote")}</p>
      </div>
    );

  const without = result.rows.filter((r) => r.lat == null).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
        <FileSpreadsheet className="size-4 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{source.name}</span>
        <span className="tabular text-xs text-muted-foreground">
          {t("file.rows", {
            usable: num(result.rows.length),
            total: num(result.totalRows),
          })}
        </span>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setSource(null);
            setResult(null);
          }}
        >
          {t("prices.otherFile")}
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        {(issues.length > 0 || result.duplicateRows > 0) && (
          <Alert variant="warning" icon={TriangleAlert}>
            <AlertTitle>{t("file.issues")}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {issues.map((issue) => (
                  <li key={issue.key}>
                    {t(`file.issue.${issue.code}`, {
                      count: issue.rows.length,
                      formatted: num(issue.rows.length),
                    })}{" "}
                    ({t("file.row")} {issue.rows.slice(0, 5).join(", ")}
                    {issue.rows.length > 5 && " …"}):{" "}
                    {t(`file.severity.${issue.severity}`)}
                  </li>
                ))}
                {result.duplicateRows > 0 && (
                  <li>
                    {t("file.duplicates", {
                      count: result.duplicateRows,
                      formatted: num(result.duplicateRows),
                    })}{" "}
                    {result.repeats && result.repeats.length > 0 && (
                      <Button
                        variant="link"
                        size="inline"
                        className="text-xs"
                        aria-expanded={showRepeats}
                        onClick={() => setShowRepeats(!showRepeats)}
                      >
                        {t("file.showRepeats")}
                      </Button>
                    )}
                    {showRepeats && (
                      <ul className="tabular mt-1">
                        {result.repeats?.map(({ row, of }) => (
                          <li key={row}>
                            {t("file.repeat", { row: num(row), of: num(of) })}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        <section>
          <h3 className="mb-1.5 text-sm font-medium">{t("file.columns")}</h3>
          <div className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
            {result.columns.map((column) => (
              <div
                key={column.name}
                className="flex items-center gap-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate">
                  {column.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    {t(`file.columnHint.${column.hint}`)}
                  </span>
                </span>
                <SelectField
                  label={t("file.fieldOf", { column: column.name })}
                  value={column.field ?? NONE}
                  disabled={parsing}
                  onChange={(field: string) => assign(column.name, field)}
                  options={[
                    { value: NONE, label: t("file.notUsed") },
                    ...IMPORT_FIELDS.map((field) => ({
                      value: field as string,
                      label: t(`file.field.${field}`),
                    })),
                  ]}
                />
              </div>
            ))}
          </div>
        </section>
        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              {(
                ["name", "chain", "ticker", "address", "lat", "lon"] as const
              ).map((field) => (
                <TableHead key={field}>{t(`file.field.${field}`)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.slice(0, SHOWN_ROWS).map((row) => (
              <TableRow key={row.row}>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.chain}</TableCell>
                <TableCell>{row.ticker}</TableCell>
                <TableCell>{row.address}</TableCell>
                <TableCell>{row.lat}</TableCell>
                <TableCell>{row.lon}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {lookup && (
        <div className="flex items-center gap-3 text-xs" role="status">
          <Progress
            className="h-2 flex-1"
            aria-label={t("file.lookup")}
            value={(100 * lookup.done) / lookup.total}
          />
          {t("file.lookupProgress", {
            done: num(lookup.done),
            total: num(lookup.total),
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm">
          {t(target ? "add.toWatchlist" : "add.toNew", {
            count: result.rows.length,
            formatted: num(result.rows.length),
            name: target,
          })}
          {without > 0 && (
            <span className="block text-xs text-muted-foreground">
              {t("file.toLookUp", { count: without, formatted: num(without) })}
            </span>
          )}
        </p>
        <Button
          disabled={
            result.rows.length === 0 || busy || parsing || lookup != null
          }
          onClick={() => void store()}
        >
          {(busy || lookup) && <Loader2 className="animate-spin" />}
          {t("start.addStores")}
        </Button>
      </div>
    </div>
  );
}
