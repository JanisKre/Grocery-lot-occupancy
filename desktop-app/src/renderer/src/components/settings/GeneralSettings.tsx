import {
  Download,
  ExternalLink,
  FileDown,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Settings } from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { SelectField } from "@renderer/components/common/SelectField";
import { useTheme } from "@renderer/components/theme/ThemeProvider";
import { Button } from "@renderer/components/ui/button";
import { Progress } from "@renderer/components/ui/progress";
import { Switch } from "@renderer/components/ui/switch";
import { UI_LANGUAGES } from "@renderer/i18n";
import { formatDateTime, percent } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useBusy } from "@renderer/lib/useBusy";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { ManagedLock, useManagedPolicy } from "./ManagedPolicy";
import { SettingRow, SettingsSection } from "./SettingRow";
import { useUpdateStatus } from "./UpdateNotifier";

const THEMES = ["light", "dark", "system"] as const;

/** Language, appearance, updates and the report for a support request. */
export function GeneralSettings({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const update = useSettingsStore((s) => s.update);
  const { busy, run } = useBusy<"language" | "report">();

  return (
    <>
      <SettingsSection title={t("settings.display")}>
        <SettingRow label={t("settings.language")}>
          <SelectField
            label={t("settings.language")}
            value={settings.language}
            options={UI_LANGUAGES}
            disabled={busy === "language"}
            onChange={(language) =>
              void run("language", () => update({ language }))
            }
          />
        </SettingRow>
        <SettingRow label={t("theme.title")}>
          <SelectField
            label={t("theme.title")}
            value={theme}
            options={THEMES.map((value) => ({
              value,
              label: t(`theme.${value}`),
            }))}
            onChange={setTheme}
          />
        </SettingRow>
      </SettingsSection>
      <Updates settings={settings} />
      <SettingsSection title={t("settings.support")}>
        <SettingRow
          label={t("settings.report")}
          hint={t("settings.reportHint")}
        >
          <BusyButton
            icon={FileDown}
            busy={busy === "report"}
            onClick={() =>
              void run("report", async () => {
                const { path } = await window.api.exportDiagnostics();
                if (path) notify.exported("settings.reportSaved", path);
              })
            }
          >
            {t("settings.reportSave")}
          </BusyButton>
        </SettingRow>
      </SettingsSection>
    </>
  );
}

function Updates({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const status = useUpdateStatus();
  const save = useSettingsStore((s) => s.update);
  const managed = useManagedPolicy().updateChecks;
  const { busy, run } = useBusy<"auto" | "action">();
  const state = status?.state ?? "idle";
  const supported = status != null && state !== "unsupported";
  const progress = Math.round((status?.progress ?? 0) * 100);

  return (
    <SettingsSection
      title={t("update.title")}
      description={t("shell.version", { version: __APP_VERSION__ })}
    >
      <SettingRow
        label={t("update.auto")}
        hint={t("update.autoHint")}
        labelId="update-auto"
      >
        <ManagedLock locked={managed !== undefined}>
          <Switch
            aria-labelledby="update-auto"
            checked={managed ?? settings.autoUpdateCheck !== false}
            disabled={!supported || managed !== undefined || busy != null}
            onCheckedChange={(autoUpdateCheck) =>
              void run("auto", () => save({ autoUpdateCheck }))
            }
          />
        </ManagedLock>
      </SettingRow>
      <SettingRow
        label={t("update.now")}
        hint={
          <span role="status">
            {t(`update.state.${state}`, {
              version: status?.latestVersion ?? "",
              date: status?.checkedAt ? formatDateTime(status.checkedAt) : "",
              progress: percent(progress),
              message: status?.message ?? "",
            })}
          </span>
        }
      >
        {state === "available" && status?.canAutoInstall ? (
          <BusyButton
            variant="default"
            icon={Download}
            busy={busy === "action"}
            onClick={() =>
              void run("action", () => window.api.downloadUpdate())
            }
          >
            {t("update.download")}
          </BusyButton>
        ) : state === "available" && status?.releaseUrl ? (
          <Button size="sm" asChild>
            <a href={status.releaseUrl} target="_blank" rel="noreferrer">
              <ExternalLink />
              {t("update.openRelease")}
            </a>
          </Button>
        ) : state === "ready" ? (
          <BusyButton
            variant="default"
            icon={RotateCcw}
            busy={busy === "action"}
            onClick={() => void run("action", () => window.api.installUpdate())}
          >
            {t("update.restart")}
          </BusyButton>
        ) : state === "downloading" ? (
          <Progress
            className="w-40"
            value={progress}
            aria-label={t("update.download")}
          />
        ) : (
          <ManagedLock locked={managed === false}>
            <BusyButton
              icon={RefreshCw}
              busy={busy === "action" || state === "checking"}
              disabled={!supported || managed === false}
              onClick={() =>
                void run("action", () => window.api.checkForUpdates())
              }
            >
              {t("update.check")}
            </BusyButton>
          </ManagedLock>
        )}
      </SettingRow>
    </SettingsSection>
  );
}
