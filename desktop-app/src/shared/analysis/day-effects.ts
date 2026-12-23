import type { SourceClass } from "../image-series";
import { addDays, easter, lastWeekday, nthWeekday, weekday } from "./dates";

/**
 * The adjustment for the day of research/SPECIFICATION.md, section 4: fill on
 * weekday × firm, US holiday windows, kind of image and store, by least
 * squares over every included image. The adjusted fill is the residual plus
 * the store's own level. The same algorithm as `day_adjusted` in
 * research/measurement/fill.py; a common reference vector is tested in both.
 */

/** Windows of days on which people shop unlike on other days of the year. */
export const HOLIDAY_WINDOWS = [
  /** Thursday before to Monday after Easter Sunday. */
  "easter",
  /** Friday before to the holiday, the last Monday of May. */
  "memorial-day",
  /** 2 to 5 July. */
  "independence-day",
  /** Friday before to the holiday, the first Monday of September. */
  "labor-day",
  /** Saturday to Wednesday before Thanksgiving. */
  "before-thanksgiving",
  /** Thanksgiving, the fourth Thursday of November, to the Sunday after. */
  "thanksgiving",
  /** 18 to 24 December. */
  "before-christmas",
  /** 25 December, for chains whose closing days are not known. */
  "christmas-day",
  /** 26 December to 1 January. */
  "after-christmas",
] as const;
export type HolidayWindow = (typeof HOLIDAY_WINDOWS)[number];

const windowsOfYear = new Map<number, Map<string, HolidayWindow>>();

function windowsOf(year: number): Map<string, HolidayWindow> {
  const known = windowsOfYear.get(year);
  if (known) return known;
  const days = new Map<string, HolidayWindow>();
  const add = (name: HolidayWindow, from: string, length: number): void => {
    for (let i = 0; i < length; i++) days.set(addDays(from, i), name);
  };
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  add("easter", addDays(easter(year), -3), 5);
  add("memorial-day", addDays(lastWeekday(year, 5, 1), -3), 4);
  add("independence-day", `${year}-07-02`, 4);
  add("labor-day", addDays(nthWeekday(year, 9, 1, 1), -3), 4);
  add("before-thanksgiving", addDays(thanksgiving, -5), 5);
  add("thanksgiving", thanksgiving, 4);
  add("before-christmas", `${year}-12-18`, 7);
  add("christmas-day", `${year}-12-25`, 1);
  add("after-christmas", `${year}-12-26`, 6);
  add("after-christmas", `${year}-01-01`, 1);
  windowsOfYear.set(year, days);
  return days;
}

/** The holiday window a day lies in; null: none. */
export function holidayWindow(day: string): HolidayWindow | null {
  return windowsOf(Number(day.slice(0, 4))).get(day) ?? null;
}

/**
 * What an effect needs to be told apart from the stores and days it was seen
 * on: this many stores with an image inside and one outside the group, and
 * this many different capture days. One satellite pass covers many stores on
 * one day; without the second rule a "Tuesday" would be that one day.
 */
export const MIN_EFFECT_STORES = 10;
export const MIN_EFFECT_DAYS = 5;

export interface DayImage {
  firm: string;
  store: string;
  /** Capture date, "YYYY-MM-DD". */
  captured: string;
  sourceClass: SourceClass;
  /** Share of capacity. */
  fill: number;
}

/** Images of one weekday at a firm, or of one holiday window at all firms. */
interface Group {
  images: number[];
  /** Images are held against others of the same store outside the group. */
  whole: string;
}

/**
 * Which images have a known day effect. Groups without enough support are
 * dropped together, and the rest is looked at again until nothing changes. A
 * firm with images of a single weekday needs no weekday effect.
 */
function supported(images: readonly DayImage[]): boolean[] {
  const active = images.map(() => true);
  const storeKey = images.map((i) => JSON.stringify([i.firm, i.store]));
  const groups = new Map<string, Group>();
  images.forEach((image, i) => {
    const holiday = holidayWindow(image.captured);
    const keys: Array<[string, string]> = [
      [
        JSON.stringify([image.firm, weekday(image.captured)]),
        JSON.stringify([image.firm]),
      ],
    ];
    if (holiday) keys.push([holiday, ""]);
    for (const [key, whole] of keys) {
      const group = groups.get(key);
      if (group) group.images.push(i);
      else groups.set(key, { images: [i], whole });
    }
  });
  for (let changed = true; changed;) {
    changed = false;
    const perStore = new Map<string, number>();
    const perWhole = new Map<string, number>();
    for (let i = 0; i < images.length; i++)
      if (active[i])
        perStore.set(storeKey[i], (perStore.get(storeKey[i]) ?? 0) + 1);
    const live: Group[] = [];
    for (const { images: all, whole } of groups.values()) {
      const kept = all.filter((i) => active[i]);
      if (kept.length === 0) continue;
      live.push({ images: kept, whole });
      perWhole.set(whole, (perWhole.get(whole) ?? 0) + 1);
    }
    for (const { images: kept, whole } of live) {
      if (whole !== "" && perWhole.get(whole) === 1) continue;
      const inside = new Map<string, number>();
      for (const i of kept)
        inside.set(storeKey[i], (inside.get(storeKey[i]) ?? 0) + 1);
      const linked = new Set(
        [...inside].filter(([s, n]) => perStore.get(s)! > n).map(([s]) => s),
      );
      const days = new Set(
        kept
          .filter((i) => linked.has(storeKey[i]))
          .map((i) => images[i].captured),
      );
      if (linked.size >= MIN_EFFECT_STORES && days.size >= MIN_EFFECT_DAYS)
        continue;
      for (const i of kept) active[i] = false;
      changed = true;
    }
  }
  return active;
}

/** A pivot this small next to its column's own sum of squares is none. */
const ALIASED = 1e-9;

/**
 * Solves the normal equations A b = c for a symmetric A, in place. A column
 * that is a combination of earlier ones gets the coefficient 0; which one that
 * is changes no difference between two images of a store.
 */
function solve(a: Float64Array[], c: Float64Array): Float64Array {
  const k = c.length;
  const own = a.map((row, j) => row[j]);
  const used = new Array<boolean>(k).fill(false);
  for (let j = 0; j < k; j++) {
    if (!(a[j][j] > ALIASED * own[j]) || own[j] <= ALIASED) continue;
    used[j] = true;
    for (let i = j + 1; i < k; i++) {
      if (a[i][j] === 0) continue;
      const factor = a[i][j] / a[j][j];
      for (let l = j; l < k; l++) a[i][l] -= factor * a[j][l];
      c[i] -= factor * c[j];
    }
  }
  const b = new Float64Array(k);
  for (let j = k - 1; j >= 0; j--) {
    if (!used[j]) continue;
    let rest = c[j];
    for (let l = j + 1; l < k; l++) if (used[l]) rest -= a[j][l] * b[l];
    b[j] = rest / a[j][j];
  }
  return b;
}

/**
 * The adjusted fill of every image, in input order; null where the effect of
 * its weekday or holiday window cannot be told (`MIN_EFFECT_STORES`,
 * `MIN_EFFECT_DAYS`). Effects are measured from the firm's average day, so a
 * firm keeps its mean level.
 */
export function dayAdjusted(images: readonly DayImage[]): Array<number | null> {
  const active = supported(images);
  const firms = [...new Set(images.map((i) => i.firm))].sort();
  const firmAt = new Map(firms.map((f, i) => [f, i]));
  const holidays = 7 * firms.length;
  const source = holidays + HOLIDAY_WINDOWS.length;
  const k = source + 1;
  const columns = images.map((image) => {
    const holiday = holidayWindow(image.captured);
    return [
      7 * firmAt.get(image.firm)! + weekday(image.captured),
      ...(holiday ? [holidays + HOLIDAY_WINDOWS.indexOf(holiday)] : []),
      ...(image.sourceClass === "orthophoto" ? [source] : []),
    ];
  });

  // Store effects are taken out by subtracting each store's means, so the
  // system has one row per effect, however many stores there are.
  const a = Array.from({ length: k }, () => new Float64Array(k));
  const c = new Float64Array(k);
  const stores = new Map<string, number[]>();
  images.forEach((image, i) => {
    if (!active[i]) return;
    const key = JSON.stringify([image.firm, image.store]);
    const list = stores.get(key);
    if (list) list.push(i);
    else stores.set(key, [i]);
  });
  for (const own of stores.values()) {
    const n = own.length;
    const level = own.reduce((s, i) => s + images[i].fill, 0) / n;
    const counts = new Map<number, number>();
    for (const i of own)
      for (const j of columns[i]) {
        counts.set(j, (counts.get(j) ?? 0) + 1);
        c[j] += images[i].fill - level;
        for (const l of columns[i]) a[j][l] += 1;
      }
    for (const [j, nj] of counts)
      for (const [l, nl] of counts) a[j][l] -= (nj * nl) / n;
  }
  const b = solve(a, c);

  const effect = columns.map((own) => own.reduce((s, j) => s + b[j], 0));
  const sums = firms.map(() => ({ n: 0, effect: 0 }));
  images.forEach((image, i) => {
    if (!active[i]) return;
    const sum = sums[firmAt.get(image.firm)!];
    sum.n++;
    sum.effect += effect[i];
  });
  return images.map((image, i) => {
    if (!active[i]) return null;
    const sum = sums[firmAt.get(image.firm)!];
    return image.fill - effect[i] + sum.effect / sum.n;
  });
}
