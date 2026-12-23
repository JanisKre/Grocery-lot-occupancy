import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  RELEASE_MAX_CHARS,
  type OutcomeProposals,
} from "@shared/outcome-proposals";
import { BusyButton } from "@renderer/components/common/BusyButton";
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
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { Textarea } from "@renderer/components/ui/textarea";
import { num, signedPercent } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";

const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Has the AI model propose the figures of one earnings release the user
 * pasted. Each proposal shows the sentence it was read from; the user ticks
 * what they checked and copies the rows into their own file. Nothing is
 * stored here.
 */
export function OutcomeProposeDialog({
  onClose,
}: Readonly<{ onClose: () => void }>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [ticker, setTicker] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [accession, setAccession] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<OutcomeProposals | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const ready =
    ticker.trim() !== "" &&
    DAY.test(periodEnd.trim()) &&
    ACCESSION.test(accession.trim()) &&
    text.trim() !== "";

  async function propose(): Promise<void> {
    setBusy(true);
    try {
      setFound(
        await window.api.proposeOutcomes({
          ticker: ticker.trim().toUpperCase(),
          periodEnd: periodEnd.trim(),
          accession: accession.trim(),
          text: text.slice(0, RELEASE_MAX_CHARS),
        }),
      );
      setChecked(new Set());
    } catch (error) {
      notify.failed(error, t("propose.failed"));
    } finally {
      setBusy(false);
    }
  }

  function copy(): void {
    if (!found) return;
    const rows = found.proposals
      .filter((p) => checked.has(p.measure))
      .map((p) => p.row);
    void notify.copy(
      [found.header, ...rows].join("\n") + "\n",
      t("propose.copied"),
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("propose.title")}</DialogTitle>
          <DialogDescription>{t("propose.text")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-ticker`}>{t("propose.ticker")}</Label>
              <Input
                id={`${id}-ticker`}
                value={ticker}
                maxLength={12}
                onChange={(event) => setTicker(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-end`}>{t("propose.periodEnd")}</Label>
              <Input
                id={`${id}-end`}
                value={periodEnd}
                placeholder="2024-10-31"
                maxLength={10}
                onChange={(event) => setPeriodEnd(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-accession`}>
                {t("propose.accession")}
              </Label>
              <Input
                id={`${id}-accession`}
                value={accession}
                placeholder="0000104169-24-000105"
                maxLength={20}
                onChange={(event) => setAccession(event.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-text`}>{t("propose.release")}</Label>
            <Textarea
              id={`${id}-text`}
              className="h-32 resize-none font-mono text-xs"
              value={text}
              maxLength={RELEASE_MAX_CHARS}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <BusyButton
            busy={busy}
            disabled={!ready}
            onClick={() => void propose()}
          >
            {t("propose.action")}
          </BusyButton>
          {found && (
            <div className="space-y-2 text-sm" data-testid="proposals">
              {found.proposals.length === 0 ? (
                <p>{t("propose.none", { model: found.model })}</p>
              ) : (
                found.proposals.map((p) => (
                  <div
                    key={p.measure}
                    className="flex items-start gap-2 rounded-md border p-2"
                  >
                    <Checkbox
                      id={`${id}-${p.measure}`}
                      className="mt-0.5"
                      checked={checked.has(p.measure)}
                      onCheckedChange={(on) => {
                        const next = new Set(checked);
                        if (on === true) next.add(p.measure);
                        else next.delete(p.measure);
                        setChecked(next);
                      }}
                    />
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor={`${id}-${p.measure}`}>
                        {t(`outcomes.outcome.${p.measure}`)}:{" "}
                        {signedPercent(p.value)}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        “{p.quote}”
                      </p>
                    </div>
                  </div>
                ))
              )}
              {found.readChars < found.totalChars && (
                <p className="text-xs">
                  {t("propose.cut", {
                    read: num(found.readChars),
                    total: num(found.totalChars),
                  })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("propose.check")}
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t("common.close")}
          </Button>
          <Button disabled={checked.size === 0} onClick={copy}>
            {t("propose.copy")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
