import { useState } from "react";
import { FileUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  LINK_OUTCOMES,
  type AnalysisQuery,
  type LinkOutcome,
  type OutcomeLink,
  type OutcomeQuarter,
  type OutcomeSeriesInfo,
  type OutcomeValue,
} from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { InfoButton } from "@renderer/components/common/InfoButton";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { verdictLabel } from "@renderer/lib/analysisText";
import {
  isoDate,
  MISSING,
  num,
  points,
  signed,
  signedPercent,
} from "@renderer/lib/format";
import { errorReason } from "@renderer/lib/notify";
import { useQuery } from "@renderer/lib/useQuery";
import { useWatchlistKey } from "@renderer/store/watchlistStore";
import { OutcomeImportDialog } from "./OutcomeImportDialog";

function valueText(outcome: LinkOutcome, value: number): string {
  return outcome === "revenue_surprise"
    ? signed(value, 2)
    : signedPercent(value);
}

/** One step: the answer in words, then the coefficient with its interval. */
function LinkRow({ link }: Readonly<{ link: OutcomeLink }>): React.JSX.Element {
  const { t } = useTranslation();
  const { outcome, estimate } = link;
  const answered = estimate.verdict !== "too-few";
  const missing =
    link.withOutcome === 0
      ? t(`outcomes.none.${outcome}`)
      : estimate.reason === "few-chains"
        ? t("outcomes.fewChains", {
            n: num(estimate.chains),
            needed: num(estimate.neededChains),
          })
        : estimate.reason === "no-variation"
          ? t("analysis.verdict.noVariation")
          : t("outcomes.fewQuarters", {
              n: num(estimate.n),
              needed: num(estimate.needed),
            });
  return (
    <TableRow data-testid={`link-${outcome}`}>
      <TableCell className="min-w-40 whitespace-normal">
        <span className="font-medium">{t(`outcomes.outcome.${outcome}`)}</span>
        <span className="block text-xs text-muted-foreground">
          {t(
            outcome === "return" && !estimate.marketAdjusted
              ? "outcomes.unit.returnRaw"
              : `outcomes.unit.${outcome}`,
          )}
        </span>
      </TableCell>
      <TableCell className="min-w-36 whitespace-normal">
        {answered ? verdictLabel(t, estimate) : missing}
      </TableCell>
      <TableCell className="text-right">
        {answered ? (
          <>
            {signed(estimate.r, 2)}
            <span className="block text-xs text-muted-foreground">
              {t("verdict.range", {
                low: signed(estimate.low, 2),
                high: signed(estimate.high, 2),
              })}
            </span>
          </>
        ) : (
          MISSING
        )}
      </TableCell>
      <TableCell className="text-right">{num(estimate.n)}</TableCell>
    </TableRow>
  );
}

function ValueCell({
  outcome,
  value: { value, reason },
}: Readonly<{ outcome: LinkOutcome; value: OutcomeValue }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <TableCell className="text-right">
      {value != null ? (
        valueText(outcome, value)
      ) : (
        <>
          {MISSING}
          {reason && (
            <span className="block text-xs text-muted-foreground">
              {t(`outcomes.missing.${reason}`)}
            </span>
          )}
        </>
      )}
    </TableCell>
  );
}

/** Every quarter with a reported figure, newest first. */
function Quarters({
  quarters,
}: Readonly<{ quarters: readonly OutcomeQuarter[] }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Table className="tabular">
      <TableHeader>
        <TableRow>
          <TableHead className="text-xs">{t("table.quarterEnd")}</TableHead>
          <TableHead className="text-right text-xs">
            {t("analysis.metric.change")}
          </TableHead>
          {LINK_OUTCOMES.map((outcome) => (
            <TableHead key={outcome} className="text-right text-xs">
              {t(`outcomes.outcome.${outcome}`)}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...quarters].reverse().map((q) => (
          <TableRow key={q.periodEnd}>
            <TableCell>
              {isoDate(q.periodEnd)}
              {q.heldOut && (
                <span className="block text-xs text-muted-foreground">
                  {t("heldOut.badge")}
                </span>
              )}
            </TableCell>
            <TableCell className="text-right">
              {q.change == null ? (
                <>
                  {MISSING}
                  <span className="block text-xs text-muted-foreground">
                    {t("analysis.notEnough")}
                  </span>
                </>
              ) : (
                points(q.change)
              )}
            </TableCell>
            {LINK_OUTCOMES.map((outcome) => (
              <ValueCell
                key={outcome}
                outcome={outcome}
                value={q.values[outcome]}
              />
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The files behind the figures, each once. */
function Sources({
  sources,
}: Readonly<{
  sources: readonly OutcomeSeriesInfo[];
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const files = [...new Map(sources.map((s) => [s.hash, s])).values()].filter(
    (s) => s.source === "file",
  );
  if (files.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {t("outcomes.sources", {
        files: files
          .map((s) =>
            t("outcomes.sourceFile", {
              name: s.sourceName,
              date: isoDate(s.importedAt.slice(0, 10)),
            }),
          )
          .join("; "),
      })}
    </p>
  );
}

/**
 * The way from the parking lot to the share price, one link at a time: the
 * change in fill against customers, sales, the revenue surprise and the
 * share's move around the report. Content for a `Disclosure`; it asks the
 * main process itself and brings its own import dialog.
 */
export function OutcomeLinks({
  query,
  ticker,
}: Readonly<{
  /** The page's query; its window plays no part here. */
  query: AnalysisQuery;
  /** Null: all chains together. */
  ticker: string | null;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const [importing, setImporting] = useState(false);
  const watchlistKey = useWatchlistKey();
  const { window: _window, ...rest } = query;
  const request = { ...rest, ticker };
  const { data, error } = useQuery(
    `outcomes ${watchlistKey} ${JSON.stringify(request)}`,
    () => window.api.outcomeLinks(request),
    { keep: false },
  );
  if (error)
    return (
      <p role="alert" className="text-sm">
        {t("outcomes.loadFailed")} {errorReason(error)}
      </p>
    );
  if (!data) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm">{t("outcomes.intro")}</p>
        <InfoButton label={t("outcomes.title")}>
          <p>{t("outcomes.infoSteps")}</p>
          <p>{t("outcomes.infoSurprise")}</p>
          <p>{t("verdict.infoInterval")}</p>
          <p>{t(`outcomes.infoScope.${data.scope}`)}</p>
        </InfoButton>
        {data.synthetic ? (
          <Badge variant="warning">{t("outcomes.synthetic")}</Badge>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => setImporting(true)}
          >
            <FileUp aria-hidden />
            {t("outcomes.importOpen")}
          </Button>
        )}
      </div>
      <Table className="tabular">
        <TableHeader>
          <TableRow>
            <TableHead className="text-xs">{t("outcomes.step")}</TableHead>
            <TableHead className="text-xs">{t("verdict.title")}</TableHead>
            <TableHead className="text-right text-xs">
              {t("outcomes.coefficient")}
            </TableHead>
            <TableHead className="text-right text-xs">
              {t("table.quarters")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.links.map((link) => (
            <LinkRow key={link.outcome} link={link} />
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">{t("outcomes.caveat")}</p>
      {data.quarters.length > 0 && (
        <Disclosure title={t("outcomes.everyQuarter")}>
          <Quarters quarters={data.quarters} />
        </Disclosure>
      )}
      <Sources sources={data.sources} />
      {importing && <OutcomeImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}
