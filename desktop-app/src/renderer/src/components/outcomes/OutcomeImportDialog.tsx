import { useState } from "react";
import { FileSpreadsheet, Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { OutcomePreview } from "@shared/types";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { FileDrop } from "@renderer/components/common/FileDrop";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { decodeImportText } from "@renderer/lib/decodeText";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { useWatchlistStore } from "@renderer/store/watchlistStore";
import { OutcomeProposeDialog } from "./OutcomeProposeDialog";

/** What a file holds, or why it is refused. Never a value of it. */
function Found({
  preview,
}: Readonly<{ preview: OutcomePreview }>): React.JSX.Element {
  const { t } = useTranslation();
  if (preview.problems.length > 0)
    return (
      <Alert variant="destructive" icon={TriangleAlert}>
        <AlertTitle>{t("prices.problemsTitle")}</AlertTitle>
        <AlertDescription>
          <ul className="list-disc pl-4">
            {preview.problems.map((problem) => (
              <li key={problem.code}>
                {t(`outcomes.problem.${problem.code}`)}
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
    );
  return (
    <div className="space-y-1 text-sm">
      <p>
        {t("outcomes.found", {
          values: num(preview.values),
          chains: num(preview.chains),
          from: isoDate(preview.from),
          to: isoDate(preview.to),
        })}
      </p>
      {preview.heldOut > 0 && (
        <p>{t("outcomes.foundHeldOut", { n: num(preview.heldOut) })}</p>
      )}
    </div>
  );
}

/**
 * Imports the figures the chains reported from one CSV file. The main process
 * checks the file and says what it found; nothing is stored until the import
 * is confirmed, and then as a whole.
 */
export function OutcomeImportDialog({
  onClose,
}: Readonly<{ onClose: () => void }>): React.JSX.Element {
  const { t } = useTranslation();
  const touch = useWatchlistStore((s) => s.touch);
  const [file, setFile] = useState<{ name: string; content: string } | null>(
    null,
  );
  const [preview, setPreview] = useState<OutcomePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [proposing, setProposing] = useState(false);
  const { data: stored } = useQuery("outcomes", () =>
    window.api.outcomeStatus(),
  );

  async function read(picked: File): Promise<void> {
    setBusy(true);
    try {
      const decoded = decodeImportText(await picked.arrayBuffer());
      if (!decoded.ok) {
        notify.error(t("common.notText", { name: picked.name }));
        return;
      }
      setPreview(
        await window.api.previewOutcomeFile({ content: decoded.text }),
      );
      setFile({ name: picked.name, content: decoded.text });
    } catch (error) {
      notify.failed(error, t("prices.readFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function store(): Promise<void> {
    if (!file) return;
    setBusy(true);
    try {
      const series = await window.api.importOutcomeFile({
        content: file.content,
        fileName: file.name,
      });
      const values = series.reduce((sum, s) => sum + s.values, 0);
      notify.success(t("outcomes.imported", { n: num(values) }));
      touch();
      onClose();
    } catch (error) {
      setBusy(false);
      notify.failed(error, t("outcomes.importFailed"));
    }
  }

  async function removeAll(): Promise<void> {
    await window.api.removeOutcomes({ ticker: null });
    notify.success(t("outcomes.removed"));
    touch();
    onClose();
  }

  const held = stored ?? [];
  if (proposing)
    return <OutcomeProposeDialog onClose={() => setProposing(false)} />;
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("outcomes.importTitle")}</DialogTitle>
            <DialogDescription>{t("outcomes.importText")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!preview || !file ? (
              <FileDrop
                accept=".csv,.txt"
                title={t("outcomes.dropTitle")}
                hint={t("outcomes.dropHint")}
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
                <Found preview={preview} />
              </>
            )}
            {held.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <p className="min-w-0 flex-1">
                  {t("outcomes.stored", {
                    values: num(held.reduce((sum, s) => sum + s.values, 0)),
                    chains: num(new Set(held.map((s) => s.ticker)).size),
                  })}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 aria-hidden />
                  {t("outcomes.removeAll")}
                </Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {t("outcomes.importNote")}
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setProposing(true)}
            >
              {t("propose.open")}
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              disabled={busy || !preview || preview.problems.length > 0}
              onClick={() => void store()}
            >
              {t("outcomes.importAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t("outcomes.removeTitle")}
        description={t("outcomes.removeText")}
        action={t("outcomes.removeAll")}
        onConfirm={removeAll}
      />
    </>
  );
}
