import { useState } from "react";
import { BookOpenText, FileDown, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AI_LOG_MAX_DAYS_LIMIT,
  AI_LOG_MAX_ENTRIES_LIMIT,
  AI_LOG_MIN_ENTRIES,
  AI_LOG_PAGE_SIZE,
  effectiveAiLogRetention,
  type AiLogDetail,
} from "@shared/ai-log";
import type { Settings } from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Switch } from "@renderer/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { formatDateTime, MISSING, num } from "@renderer/lib/format";
import { errorReason, notify } from "@renderer/lib/notify";
import { useBusy } from "@renderer/lib/useBusy";
import { useQuery } from "@renderer/lib/useQuery";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { SettingRow, SettingsSection } from "./SettingRow";

/** Every request to an AI provider: what was sent, answered, by which model. */
export function AiRecordBook({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const update = useSettingsStore((s) => s.update);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<AiLogDetail | null>(null);
  const [clearing, setClearing] = useState(false);
  const { busy, run } = useBusy<"enabled" | "csv" | "json" | "retention">();
  const log = useQuery(`${offset}`, () => window.api.listAiLog({ offset }));
  const kept = effectiveAiLogRetention(settings.aiLogRetention);
  const total = log.data?.total ?? 0;

  const save = (part: { maxEntries?: number; maxDays?: number }): void =>
    void run("retention", async () => {
      await update({
        aiLogRetention: {
          maxEntries: kept.maxEntries,
          ...(kept.maxDays != null ? { maxDays: kept.maxDays } : {}),
          ...part,
        },
      });
      log.reload();
    });

  return (
    <SettingsSection
      title={t("aiLog.title")}
      description={t("aiLog.text")}
      action={
        <div className="flex flex-wrap gap-2">
          {(["csv", "json"] as const).map((format) => (
            <BusyButton
              key={format}
              icon={FileDown}
              busy={busy === format}
              disabled={total === 0}
              onClick={() =>
                void run(format, async () => {
                  const { path } = await window.api.exportAiLog({ format });
                  if (path) notify.exported("aiLog.saved", path);
                })
              }
            >
              {format.toUpperCase()}
            </BusyButton>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={total === 0}
            onClick={() => setClearing(true)}
          >
            <Trash2 />
            {t("aiLog.clear")}
          </Button>
        </div>
      }
    >
      <SettingRow
        label={t("aiLog.enabled")}
        hint={t("aiLog.enabledHint")}
        labelId="ai-log"
      >
        <Switch
          aria-labelledby="ai-log"
          checked={settings.aiLogEnabled !== false}
          disabled={busy === "enabled"}
          onCheckedChange={(aiLogEnabled) =>
            void run("enabled", () => update({ aiLogEnabled }))
          }
        />
      </SettingRow>
      <SettingRow label={t("aiLog.maxEntries")} htmlFor="ai-log-entries">
        <NumberInput
          id="ai-log-entries"
          key={`entries ${kept.maxEntries}`}
          value={kept.maxEntries}
          min={AI_LOG_MIN_ENTRIES}
          max={AI_LOG_MAX_ENTRIES_LIMIT}
          onSave={(maxEntries) => save({ maxEntries: maxEntries ?? undefined })}
        />
      </SettingRow>
      <SettingRow
        label={t("aiLog.maxDays")}
        hint={t("aiLog.maxDaysHint")}
        htmlFor="ai-log-days"
      >
        <NumberInput
          id="ai-log-days"
          key={`days ${kept.maxDays}`}
          value={kept.maxDays}
          min={1}
          max={AI_LOG_MAX_DAYS_LIMIT}
          onSave={(maxDays) => save({ maxDays: maxDays ?? undefined })}
        />
      </SettingRow>
      {total === 0 ? (
        <EmptyState
          compact
          icon={BookOpenText}
          title={t("aiLog.empty")}
          description={log.error ? errorReason(log.error) : undefined}
        />
      ) : (
        <div className="space-y-2 py-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("aiLog.time")}</TableHead>
                <TableHead>{t("ai.model")}</TableHead>
                <TableHead>{t("aiLog.server")}</TableHead>
                <TableHead className="text-right">
                  {t("aiLog.tokens")}
                </TableHead>
                <TableHead>{t("aiLog.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.data?.entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>
                    <Button
                      variant="link"
                      size="xs"
                      className="px-0"
                      onClick={() =>
                        void window.api
                          .getAiLogEntry({ id: entry.id })
                          .then(setDetail)
                          .catch(notify.failed)
                      }
                    >
                      {formatDateTime(entry.at)}
                    </Button>
                  </TableCell>
                  <TableCell>{entry.resolvedModel ?? entry.model}</TableCell>
                  <TableCell>{entry.endpointHost}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {num(entry.inputTokens)} / {num(entry.outputTokens)}
                  </TableCell>
                  <TableCell>{t(`aiLog.statusOf.${entry.status}`)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {total > AI_LOG_PAGE_SIZE && (
            <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
              {t("common.range", {
                from: num(offset + 1),
                to: num(Math.min(offset + AI_LOG_PAGE_SIZE, total)),
                total: num(total),
              })}
              <Button
                size="xs"
                variant="outline"
                disabled={offset === 0}
                onClick={() => setOffset(offset - AI_LOG_PAGE_SIZE)}
              >
                {t("common.previous")}
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={offset + AI_LOG_PAGE_SIZE >= total}
                onClick={() => setOffset(offset + AI_LOG_PAGE_SIZE)}
              >
                {t("common.next")}
              </Button>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={t("aiLog.clearTitle")}
        description={t("aiLog.clearText")}
        action={t("aiLog.clear")}
        onConfirm={async () => {
          await window.api.clearAiLog();
          setOffset(0);
          log.reload();
        }}
      />
      {detail && (
        <Dialog open onOpenChange={() => setDetail(null)}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>{formatDateTime(detail.at)}</DialogTitle>
              <DialogDescription>
                {[
                  detail.resolvedModel ?? detail.model,
                  detail.endpointHost,
                  detail.promptId,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] space-y-4 overflow-y-auto">
              {(["request", "response"] as const).map((part) => (
                <section key={part} className="space-y-1">
                  <h3 className="text-sm font-medium">{t(`aiLog.${part}`)}</h3>
                  <pre className="rounded-md bg-muted p-3 text-xs break-words whitespace-pre-wrap">
                    {detail[part] || detail.error || MISSING}
                  </pre>
                </section>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </SettingsSection>
  );
}

/** A whole number within bounds, saved on leaving the field. */
function NumberInput({
  id,
  value,
  min,
  max,
  onSave,
}: Readonly<{
  id: string;
  value: number | null;
  min: number;
  max: number;
  onSave: (value: number | null) => void;
}>): React.JSX.Element {
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  return (
    <Input
      id={id}
      type="number"
      className="w-32"
      min={min}
      max={max}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const next =
          draft.trim() === ""
            ? null
            : Math.min(max, Math.max(min, Math.round(Number(draft))));
        setDraft(next == null ? "" : String(next));
        if (next !== value) onSave(next);
      }}
    />
  );
}
