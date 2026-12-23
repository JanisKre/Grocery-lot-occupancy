import type { ChainQuarter, ChainRow, Estimate } from "@shared/types";

/**
 * The figures of a chain and of a chain-quarter as one plain English line
 * each, as the assistant reads them and the report draft prints them. A
 * figure that is missing says why; a return says whether it is adjusted for
 * the market.
 */

const number = (value: number | null, digits = 1): string =>
  value == null ? "n/a" : value.toFixed(digits);

export function estimateText(e: Estimate): string {
  const size = `${e.n} of ${e.needed} chain-quarters`;
  if (e.verdict === "too-few" || e.r == null)
    return `too few (${size}${e.reason ? `, ${e.reason}` : ""})`;
  return `${e.verdict}, r ${number(e.r, 2)}, 95 % interval ${number(e.low, 2)} to ${number(e.high, 2)}, ${size}${e.marketAdjusted ? "" : ", returns not market-adjusted"}`;
}

function changeText({ change }: ChainQuarter): string {
  return change.value == null
    ? `change ${change.status} (${change.n} of ${change.needed} pairs)`
    : `change ${number(change.value)} points (${change.n} pairs)`;
}

export function chainLine(row: ChainRow): string {
  const latest = row.latest
    ? `latest quarter ${row.latest.periodEnd}: ${changeText(row.latest)}`
    : "no quarter";
  return `${row.chain} (${row.ticker ?? "no ticker"}): ${row.stores.counted} of ${row.stores.total} stores counted; ${latest}; link: ${estimateText(row.estimate)}${row.limits.length > 0 ? `; limited by: ${row.limits.join(", ")}` : ""}`;
}

export function quarterLine(q: ChainQuarter): string {
  const returned =
    q.return.value == null
      ? `return ${q.return.reason ?? "n/a"}`
      : `return ${number(q.return.value)} %${q.return.marketAdjusted ? " market-adjusted" : ""}`;
  return `${q.ticker} quarter to ${q.periodEnd}: fill ${number(q.level.value)} % (${q.level.n} stores), ${changeText(q)}, ${returned}`;
}
