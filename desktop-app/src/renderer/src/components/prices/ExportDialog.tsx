import { useState } from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ExportTableRequest } from "@shared/types";
import { SelectField } from "@renderer/components/common/SelectField";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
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
import { Label } from "@renderer/components/ui/label";
import { uiLanguage } from "@renderer/i18n";
import { num } from "@renderer/lib/format";
import { fileNameOf, notify } from "@renderer/lib/notify";
import { useAnalysisSettings, useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/**
 * A table of one kind of row, the package for research/measurement, or the
 * draft of methods and results.
 */
type Rows = ExportTableRequest["rows"] | "replication" | "report";

/**
 * Writes the figures as a table. Counts from pilot-only images stay out
 * unless asked for, and the result says how many rows that were; share
 * prices themselves are never exported.
 */
export function ExportDialog(): React.JSX.Element | null {
  const { t } = useTranslation();
  const watchlist = useWatchlistStore((s) => s.active);
  const set = useViewStore((s) => s.set);
  const { window: returnWindow, knowledge, measure } = useAnalysisSettings();
  const [rows, setRows] = useState<Rows>("quarters");
  const [format, setFormat] = useState<ExportTableRequest["format"]>("xlsx");
  const [includePilotOnly, setPilot] = useState(false);
  const [includeNotes, setNotes] = useState(false);
  const [withheld, setWithheld] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  if (!watchlist) return null;
  const close = (): void => set({ exportOpen: false });

  /** The counts, the app's result and a manifest as one ZIP file. */
  async function runReplication(): Promise<void> {
    setBusy(true);
    setWithheld(null);
    try {
      const result = await window.api.exportReplication({
        watchlistId: watchlist!.id,
        includePilotOnly,
      });
      if (result.path) {
        notify.success(
          t("export.replicationDone", {
            count: result.images,
            formatted: num(result.images),
            name: fileNameOf(result.path),
          }),
          {
            description:
              result.withheld > 0
                ? t("export.withheld", {
                    count: result.withheld,
                    formatted: num(result.withheld),
                  })
                : undefined,
            action: {
              label: t("common.showInFolder"),
              onClick: () => {
                void window.api
                  .showExportedFile({ path: result.path! })
                  .catch(() => undefined);
              },
            },
          },
        );
        close();
      } else if (result.withheld > 0) setWithheld(result.withheld);
    } catch (error) {
      notify.failed(error, t("export.failed"));
    } finally {
      setBusy(false);
    }
  }

  /** Methods and results as a Markdown draft, in English. */
  async function runReport(): Promise<void> {
    setBusy(true);
    setWithheld(null);
    try {
      const { path } = await window.api.exportReport({
        watchlistId: watchlist!.id,
        window: returnWindow,
        knowledge,
        measure,
        includePilotOnly,
      });
      if (path) {
        notify.success(t("export.reportDone", { name: fileNameOf(path) }), {
          action: {
            label: t("common.showInFolder"),
            onClick: () => {
              void window.api.showExportedFile({ path }).catch(() => undefined);
            },
          },
        });
        close();
      }
    } catch (error) {
      notify.failed(error, t("export.failed"));
    } finally {
      setBusy(false);
    }
  }

  const table = rows !== "replication" && rows !== "report";

  async function run(): Promise<void> {
    if (rows === "replication") return runReplication();
    if (rows === "report") return runReport();
    setBusy(true);
    setWithheld(null);
    try {
      const result = await window.api.exportTable({
        watchlistId: watchlist!.id,
        format,
        rows,
        window: returnWindow,
        knowledge,
        measure,
        includePilotOnly,
        includeNotes,
        locale: uiLanguage(),
      });
      if (result.path) {
        notify.success(
          t("export.done", {
            count: result.rows,
            formatted: num(result.rows),
            name: fileNameOf(result.path),
          }),
          {
            description:
              result.withheld > 0
                ? t("export.withheld", {
                    count: result.withheld,
                    formatted: num(result.withheld),
                  })
                : undefined,
            action: {
              label: t("common.showInFolder"),
              onClick: () => {
                void window.api
                  .showExportedFile({ path: result.path! })
                  .catch(() => undefined);
              },
            },
          },
        );
        close();
      } else if (result.withheld > 0) setWithheld(result.withheld);
    } catch (error) {
      notify.failed(error, t("export.failed"));
    } finally {
      setBusy(false);
    }
  }

  const option = (
    checked: boolean,
    onChange: (next: boolean) => void,
    label: string,
    help: string,
  ): React.JSX.Element => (
    <Label className="items-start gap-2 font-normal">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{help}</span>
      </span>
    </Label>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("export.title")}</DialogTitle>
          <DialogDescription>
            {t(watchlist.synthetic ? "export.textExample" : "export.text")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="export-rows">{t("export.rows")}</Label>
              <SelectField
                id="export-rows"
                size="default"
                className="w-full"
                value={rows}
                onChange={setRows}
                options={(
                  [
                    "quarters",
                    "stores",
                    "images",
                    "replication",
                    "report",
                  ] as const
                ).map((value) => ({
                  value,
                  label: t(`export.rowsOf.${value}`),
                }))}
              />
            </div>
            {table && (
              <div className="grid gap-1.5">
                <Label htmlFor="export-format">{t("export.format")}</Label>
                <SelectField
                  id="export-format"
                  size="default"
                  className="w-full"
                  value={format}
                  onChange={setFormat}
                  options={[
                    { value: "xlsx", label: "Excel (.xlsx)" },
                    { value: "csv", label: "CSV" },
                  ]}
                />
              </div>
            )}
          </div>
          {rows === "replication" && (
            <p className="text-sm text-muted-foreground">
              {t("export.replicationText")}
            </p>
          )}
          {rows === "report" && (
            <p className="text-sm text-muted-foreground">
              {t("export.reportText")}
            </p>
          )}
          {measure !== "fill" && table && (
            <p
              className="text-sm text-muted-foreground"
              data-testid="export-measure"
            >
              {t(rows === "quarters" ? "export.measure" : "export.asCounted", {
                measure: t(`measure.basis.${measure}`),
              })}
            </p>
          )}
          {!watchlist.synthetic &&
            option(
              includePilotOnly,
              setPilot,
              t("export.pilotOption"),
              t("export.pilotHelp"),
            )}
          {rows === "stores" &&
            option(
              includeNotes,
              setNotes,
              t("export.notes"),
              t("export.notesHelp"),
            )}
          {withheld != null && (
            <Alert variant="warning" icon={Info}>
              <AlertDescription>
                {t("export.nothingLeft", {
                  count: withheld,
                  formatted: num(withheld),
                })}
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button disabled={busy} onClick={() => void run()}>
            {t("export.action")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
