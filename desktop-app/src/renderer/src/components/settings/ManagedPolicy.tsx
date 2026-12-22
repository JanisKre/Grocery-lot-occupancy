import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ManagedPolicy } from "@shared/policy";
import { Lock } from "lucide-react";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { MISSING } from "@renderer/lib/format";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";

/**
 * The machine-wide policy set by IT. It is read once
 * by the main process at start-up and never changes while the app runs, so
 * one request serves every settings card.
 */
let request: Promise<ManagedPolicy> | null = null;

function loadPolicy(): Promise<ManagedPolicy> {
  request ??= window.api
    .getPolicy()
    .then((status) => status.policy)
    .catch(() => {
      request = null;
      return {};
    });
  return request;
}

/** The applied policy; `{}` while loading or when there is none. */
export function useManagedPolicy(): ManagedPolicy {
  const [policy, setPolicy] = useState<ManagedPolicy>({});
  useEffect(() => {
    let cancelled = false;
    void loadPolicy().then((next) => {
      if (!cancelled) setPolicy(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return policy;
}

/**
 * A control the policy fixed: shown disabled (by the caller) with the
 * reason in a tooltip. A disabled control gets no pointer events, so the
 * tooltip hangs on a wrapper; screen readers get the reason as text.
 * Unlocked, the children render as they are.
 */
export function ManagedLock({
  locked,
  children,
}: Readonly<{
  locked: boolean;
  children: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (!locked) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex w-fit items-center">
          {children}
          <span className="sr-only">{t("managed.locked")}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{t("managed.locked")}</TooltipContent>
    </Tooltip>
  );
}

/** What IT allows for AI on this computer, above the AI settings. */
export function AiPolicyNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const ai = useManagedPolicy().ai;
  if (!ai) return null;
  return (
    <Alert icon={Lock}>
      <AlertDescription>
        {t(`managed.ai.${ai.mode}`, {
          hosts: (ai.allowedHosts ?? []).join(", ") || MISSING,
        })}
      </AlertDescription>
    </Alert>
  );
}
