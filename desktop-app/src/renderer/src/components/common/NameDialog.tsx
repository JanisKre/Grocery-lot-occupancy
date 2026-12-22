import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { notify } from "@renderer/lib/notify";

/** Asks for one name: a new or renamed watchlist, a renamed conversation. */
export function NameDialog({
  title,
  description,
  initial = "",
  action,
  onSubmit,
  onClose,
}: Readonly<{
  title: string;
  description?: string;
  initial?: string;
  action: string;
  onSubmit: (name: string) => Promise<unknown>;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(name.trim());
      onClose();
    } catch (error) {
      setBusy(false);
      notify.failed(error);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={description ? "" : "sr-only"}>
              {description ?? title}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={id}>{t("common.name")}</Label>
            <Input
              id={id}
              autoFocus
              value={name}
              maxLength={200}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim() || busy}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
