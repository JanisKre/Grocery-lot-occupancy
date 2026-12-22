import { ArchiveRestore, DatabaseBackup, Eraser, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useBusy } from "@renderer/lib/useBusy";
import { useManagedPolicy } from "./ManagedPolicy";
import { SettingRow, SettingsSection } from "./SettingRow";

/** Days an address answer stays cached when IT sets nothing else. */
const DEFAULT_ADDRESS_CACHE_DAYS = 30;

/**
 * Backup, restore, the address cache and deleting everything. The main
 * process asks again in a native dialog before it restores or deletes.
 */
export function DataSettings(): React.JSX.Element {
  const { t } = useTranslation();
  const days =
    useManagedPolicy().geocoding?.cacheDays ?? DEFAULT_ADDRESS_CACHE_DAYS;
  const { busy, run } = useBusy<"backup" | "restore" | "cache" | "reset">();

  async function restore(): Promise<void> {
    const result = await window.api.restoreBackup();
    if (result.state === "rejected")
      notify.error(t("backup.rejected"), {
        description: t(`backup.problem.${result.problem}`),
      });
  }

  return (
    <>
      <SettingsSection title={t("backup.title")} description={t("backup.text")}>
        <SettingRow label={t("backup.create")} hint={t("backup.createHint")}>
          <BusyButton
            icon={DatabaseBackup}
            busy={busy === "backup"}
            disabled={busy != null}
            onClick={() =>
              void run("backup", async () => {
                const { path } = await window.api.createBackup();
                if (path) notify.exported("backup.saved", path);
              })
            }
          >
            {t("backup.createAction")}
          </BusyButton>
        </SettingRow>
        <SettingRow label={t("backup.restore")} hint={t("backup.restoreHint")}>
          <BusyButton
            icon={ArchiveRestore}
            busy={busy === "restore"}
            disabled={busy != null}
            onClick={() => void run("restore", restore)}
          >
            {t("backup.restoreAction")}
          </BusyButton>
        </SettingRow>
      </SettingsSection>
      <SettingsSection title={t("backup.clean")}>
        <SettingRow
          label={t("backup.addresses")}
          hint={t("backup.addressesHint", { days: num(days) })}
        >
          <BusyButton
            icon={Eraser}
            busy={busy === "cache"}
            disabled={busy != null}
            onClick={() =>
              void run("cache", async () => {
                const { removed } = await window.api.clearGeocodingCache();
                notify.success(t("backup.addressesDone", { count: removed }));
              })
            }
          >
            {t("backup.addressesAction")}
          </BusyButton>
        </SettingRow>
        <SettingRow label={t("backup.reset")} hint={t("backup.resetHint")}>
          <BusyButton
            icon={Trash2}
            variant="destructive"
            busy={busy === "reset"}
            disabled={busy != null}
            onClick={() => void run("reset", () => window.api.resetAllData())}
          >
            {t("backup.resetAction")}
          </BusyButton>
        </SettingRow>
      </SettingsSection>
    </>
  );
}
