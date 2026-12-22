import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelDownloadChunk } from "@shared/ipc-schema";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import { num } from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";

type Phase = "idle" | "downloading" | "done" | "error" | "unavailable";

const megabytes = (bytes: number): string => `${num(bytes / 1024 ** 2)} MB`;

/** Downloads the vehicle detection model, or says where to put one. */
export function ModelInstallWizard(): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const { model, checkModel, update } = useSettingsStore();
  const [started, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<Extract<
    ModelDownloadChunk,
    { type: "progress" }
  > | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const phase =
    started === "idle" && model && !model.available && !model.downloadConfigured
      ? "unavailable"
      : started;

  // A download never goes on unseen after the dialog is closed.
  useEffect(() => () => stop.current?.(), []);

  function download(): void {
    setPhase("downloading");
    setProgress(null);
    stop.current = window.api.downloadModel((chunk) => {
      if (chunk.type === "progress") {
        setProgress(chunk);
        return;
      }
      stop.current = null;
      setPhase(chunk.type);
      if (chunk.type === "error") setError(errorReason(chunk.message));
      if (chunk.type === "done") void checkModel();
    });
  }

  function cancel(): void {
    stop.current?.();
    stop.current = null;
    setPhase("idle");
  }

  function close(): void {
    cancel();
    setView({ modelWizardOpen: false });
  }

  const share = progress?.totalBytes
    ? Math.round((progress.receivedBytes / progress.totalBytes) * 100)
    : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("detector.title")}</DialogTitle>
          <DialogDescription>
            {t(model?.available ? "model.ready" : "model.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm" aria-live="polite">
          {model?.available && phase === "idle" && (
            <p className="font-medium">{model.name}</p>
          )}
          {phase === "idle" && !model?.available && (
            <p className="text-muted-foreground">{t("model.idle")}</p>
          )}
          {phase === "downloading" && (
            <>
              <Progress value={share} aria-label={t("model.downloading")} />
              <p className="text-xs text-muted-foreground">
                {megabytes(progress?.receivedBytes ?? 0)}
                {progress?.totalBytes != null &&
                  ` / ${megabytes(progress.totalBytes)}`}
              </p>
            </>
          )}
          {phase === "done" && <p>{t("model.done")}</p>}
          {phase === "error" && (
            <p className="text-destructive">
              {t("model.downloadFailed", { error })}
            </p>
          )}
          {phase === "unavailable" && <p>{t("model.unavailable")}</p>}
          {model && phase !== "downloading" && (
            <p className="text-xs text-muted-foreground">
              {t("model.folder")}
              <code className="mt-1 block rounded bg-muted px-2 py-1.5 break-all">
                {model.installDir}
              </code>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("limitation.detector-not-validated-us-satellite")}
          </p>
        </div>
        <DialogFooter>
          {!model?.available && phase === "idle" && (
            <Button
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => {
                void update({ modelPromptDismissed: true });
                close();
              }}
            >
              {t("model.dismiss")}
            </Button>
          )}
          {phase === "downloading" ? (
            <>
              <Button variant="outline" onClick={cancel}>
                {t("common.cancel")}
              </Button>
              <Button disabled>
                <Loader2 className="animate-spin" />
                {t("model.downloading")}
              </Button>
            </>
          ) : !model?.available && phase !== "unavailable" ? (
            <Button onClick={download}>
              <Download />
              {t("model.downloadNow")}
            </Button>
          ) : (
            <Button onClick={close}>{t("common.close")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
