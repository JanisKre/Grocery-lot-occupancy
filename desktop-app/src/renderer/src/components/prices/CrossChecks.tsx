import { useTranslation } from "react-i18next";
import type { Estimate, Robustness } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { num, percent, signed } from "@renderer/lib/format";

interface Check {
  key: string;
  name: string;
  expect: string;
  result: string;
}

/**
 * The answer beside the same calculation where a real link should be weaker
 * or missing. What to expect stands next to each result, since "nothing" is
 * right for some of them only: fill moves slowly, so a quarter later part of
 * a real link is still there. Without an answer there is nothing to check.
 */
export function CrossChecks({
  estimate,
  robustness,
  scope,
}: Readonly<{
  estimate: Estimate;
  /** Null: the window is not tested. */
  robustness: Robustness | null;
  scope: "chain" | "pooled";
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!robustness) return null;
  const { shifts, otherChain, closedDays } = robustness;

  const few = (
    e: Pick<Estimate, "reason" | "n" | "needed" | "chains" | "neededChains">,
  ): string =>
    e.reason === "few-chains"
      ? t("checks.fewChains", {
          n: num(e.chains),
          needed: num(e.neededChains),
        })
      : e.reason === "no-variation"
        ? t("analysis.verdict.noVariation")
        : t("checks.few", { n: num(e.n), needed: num(e.needed) });
  const link = (e: Estimate): string =>
    e.r == null
      ? few(e)
      : `${t("checks.withInterval", {
          r: signed(e.r, 2),
          low: signed(e.low, 2),
          high: signed(e.high, 2),
        })} (${t("verdict.n", { count: e.n, formatted: num(e.n) })})`;

  const rows: Check[] = [];
  if (estimate.r != null) {
    rows.push(
      {
        key: "answer",
        name: t("checks.answer"),
        expect: t("checks.answerExpect"),
        result: link(estimate),
      },
      ...shifts.map(({ shift, estimate: shifted }) => ({
        key: shift,
        name: t(`checks.shift.${shift}`),
        expect: t(`checks.shiftExpect.${shift}`),
        result: link(shifted),
      })),
    );
    if (otherChain)
      rows.push({
        key: "other-chain",
        name: t("checks.other"),
        expect: t(
          scope === "chain" ? "checks.otherExpect" : "checks.otherExpectPooled",
        ),
        result:
          otherChain.low == null
            ? few(otherChain)
            : t("checks.otherResult", {
                low: signed(otherChain.low, 2),
                high: signed(otherChain.high, 2),
                draws: num(otherChain.draws),
                r: signed(otherChain.r, 2),
              }),
      });
  }
  if (closedDays.images > 0)
    rows.push({
      key: "closed-days",
      name: t("checks.closed"),
      expect: t("checks.closedExpect"),
      result:
        closedDays.fill == null
          ? t("checks.closedFew", {
              n: num(closedDays.images),
              needed: num(closedDays.needed),
            })
          : t("checks.closedResult", {
              count: closedDays.images,
              formatted: num(closedDays.images),
              fill: percent(closedDays.fill, 1),
              open: percent(closedDays.openFill, 1),
            }),
    });
  if (rows.length === 0) return null;

  return (
    <Disclosure title={t("checks.title")} summary={t("checks.summary")}>
      <div className="space-y-3" data-testid="cross-checks">
        <p className="text-sm">{t("checks.intro")}</p>
        <Table className="tabular">
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">{t("checks.check")}</TableHead>
              <TableHead className="text-xs">{t("checks.expect")}</TableHead>
              <TableHead className="text-xs">{t("checks.result")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key} data-testid={`check-${row.key}`}>
                <TableCell className="min-w-36 align-top font-medium whitespace-normal">
                  {row.name}
                </TableCell>
                <TableCell className="min-w-56 align-top whitespace-normal text-muted-foreground">
                  {row.expect}
                </TableCell>
                <TableCell className="min-w-44 align-top whitespace-normal">
                  {row.result}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Disclosure>
  );
}
