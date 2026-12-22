import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import type { UpdateStatus } from "@shared/ipc-schema";
import { notify } from "@renderer/lib/notify";

/** The update state: asked once, then as the main process reports it. */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let current = true;
    void window.api
      .updateStatus()
      .then((next) => {
        if (current) setStatus(next);
      })
      .catch((error: unknown) =>
        console.warn("Update status unavailable:", error),
      );
    const unsubscribe = window.api.onUpdateStatus(setStatus);
    return () => {
      current = false;
      unsubscribe();
    };
  }, []);
  return status;
}

/** Says once per version that it is available, and once that it is ready. */
export function UpdateNotifier(): null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const status = useUpdateStatus();
  const announced = useRef(new Set<string>());

  useEffect(() => {
    if (!status?.latestVersion) return;
    if (status.state !== "available" && status.state !== "ready") return;
    const key = `${status.state}:${status.latestVersion}`;
    if (announced.current.has(key)) return;
    announced.current.add(key);
    notify.info(
      t(`update.state.${status.state}`, { version: status.latestVersion }),
      {
        duration: 15_000,
        action: {
          label: t("update.show"),
          onClick: () => void navigate("/settings?section=general"),
        },
      },
    );
  }, [status, t, navigate]);

  return null;
}
