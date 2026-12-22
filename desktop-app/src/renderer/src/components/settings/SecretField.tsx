import { useId, useState } from "react";
import { CheckCircle2, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { notify } from "@renderer/lib/notify";
import { useBusy } from "@renderer/lib/useBusy";

/**
 * An access key: entered once, kept in the system's key store and never
 * shown again. The field only says whether one is stored.
 */
export function SecretField({
  label,
  stored,
  onSave,
  onRemove,
}: Readonly<{
  label: string;
  stored: boolean;
  onSave: (key: string) => Promise<void>;
  onRemove: () => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState(false);
  const { busy, run } = useBusy<"save">();

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save", async () => {
            await onSave(draft.trim());
            setDraft("");
            notify.success(t("secret.saved"));
          });
        }}
      >
        <Input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1"
          value={draft}
          placeholder={t(stored ? "secret.replace" : "secret.enter")}
          onChange={(event) => setDraft(event.target.value)}
        />
        <BusyButton
          type="submit"
          size="default"
          variant="default"
          busy={busy === "save"}
          disabled={!draft.trim()}
        >
          {t("common.save")}
        </BusyButton>
      </form>
      <div className="flex min-h-7 items-center justify-between gap-2 text-xs text-muted-foreground">
        {stored ? (
          <>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 shrink-0 text-success" />
              {t("secret.stored")}
            </span>
            <Button variant="ghost" size="xs" onClick={() => setRemoving(true)}>
              <Trash2 />
              {t("secret.remove")}
            </Button>
          </>
        ) : (
          t("secret.where")
        )}
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t("secret.removeTitle")}
        description={t("secret.removeText")}
        action={t("secret.remove")}
        onConfirm={onRemove}
      />
    </div>
  );
}
