/** Scales and axis ticks of the app's charts; plain functions, no DOM. */

export interface Scale {
  (value: number): number;
  domain: readonly [number, number];
}

export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): Scale {
  const span = domain[1] - domain[0] || 1;
  const scale = (value: number): number =>
    range[0] + ((value - domain[0]) / span) * (range[1] - range[0]);
  return Object.assign(scale, { domain });
}

/** Round step sizes (1, 2 or 5 times a power of ten) for about `count` ticks. */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / power;
  return (ratio > 5 ? 10 : ratio > 2 ? 5 : ratio > 1 ? 2 : 1) * power;
}

export interface Axis {
  domain: [number, number];
  ticks: number[];
  /** Decimals its labels need. */
  digits: number;
}

/**
 * An axis over `values`: a domain that ends on ticks and holds every value.
 * `zero` keeps the zero line in it, `symmetric` puts zero in the middle, so
 * a gain and a loss of the same size look the same.
 */
export function niceAxis(
  values: readonly number[],
  {
    count = 5,
    zero = false,
    symmetric = false,
  }: { count?: number; zero?: boolean; symmetric?: boolean } = {},
): Axis {
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (values.length === 0) [low, high] = [0, 1];
  if (zero) [low, high] = [Math.min(low, 0), Math.max(high, 0)];
  if (symmetric) {
    const reach = Math.max(Math.abs(low), Math.abs(high));
    [low, high] = [-reach, reach];
  }
  if (low === high) [low, high] = [low - 1, high + 1];
  const step = niceStep(high - low, count);
  const from = Math.floor(low / step + 1e-9);
  const to = Math.ceil(high / step - 1e-9);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const ticks = Array.from({ length: to - from + 1 }, (_, i) =>
    Number(((from + i) * step).toFixed(digits)),
  );
  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks, digits };
}

export interface TimeTick {
  t: number;
  year: number;
  /** 1 to 12; 1 is labelled with the year. */
  month: number;
}

/** Year starts, or quarter starts when the span is short, thinned to fit. */
export function timeTicks(
  domain: readonly [number, number],
  widthPx: number,
  minGapPx = 56,
): TimeTick[] {
  const years = (domain[1] - domain[0]) / (365.25 * 86_400_000);
  const perYear = widthPx / Math.max(years, 0.1);
  const months = perYear >= 4 * minGapPx ? 3 : perYear >= 2 * minGapPx ? 6 : 12;
  const every = Math.max(1, Math.ceil(minGapPx / perYear));
  const first = new Date(domain[0]).getUTCFullYear();
  const last = new Date(domain[1]).getUTCFullYear();
  const ticks: TimeTick[] = [];
  for (let year = first; year <= last + 1; year++) {
    if (year % every !== 0) continue;
    for (let month = 1; month <= 12; month += months) {
      const t = Date.UTC(year, month - 1, 1);
      if (t >= domain[0] && t <= domain[1]) ticks.push({ t, year, month });
    }
  }
  return ticks;
}

/** The index of the value nearest to `t`; -1 for an empty list. */
export function nearestIndex(sorted: readonly number[], t: number): number {
  let best = -1;
  let distance = Infinity;
  sorted.forEach((value, index) => {
    const d = Math.abs(value - t);
    if (d < distance) [best, distance] = [index, d];
  });
  return best;
}

/** An SVG path through the points, as straight lines. */
export function linePath(
  points: ReadonlyArray<readonly [number, number]>,
): string {
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join("");
}
