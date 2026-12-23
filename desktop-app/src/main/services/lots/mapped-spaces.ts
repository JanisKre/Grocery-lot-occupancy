import type { LotCandidate } from "@shared/ipc-schema";
import type { LotOutline, MappedSpaces } from "@shared/types";
import { contains } from "./geometry";
import type { OsmSurroundings } from "./osm-areas";

/**
 * How many parking spaces OpenStreetMap states for a lot, beside the number
 * that follows from its area. Mappers often draw only the disabled spaces, or
 * write the capacity of a whole centre at one part of it, so a number is only
 * kept if the ground per space is within a factor of two of the 30 m² the
 * capacity assumes (`SQM_PER_SPACE`). A space alone, without its lane, takes
 * 12 to 15 m²; above 60 m² half of the lot is not mapped.
 */
export const SQM_PER_MAPPED_SPACE = [15, 60] as const;

type Ground = Pick<LotOutline, "polygon" | "areaSqm">;

function plausible(spaces: number, areaSqm: number): boolean {
  const each = areaSqm / spaces;
  return each >= SQM_PER_MAPPED_SPACE[0] && each <= SQM_PER_MAPPED_SPACE[1];
}

/** The single spaces drawn inside an outline; null: none, or too few. */
export function countedSpaces(
  { polygon, areaSqm }: Ground,
  spaces: OsmSurroundings["spaces"] = [],
): number | null {
  const count = spaces
    .filter(({ at }) => contains(polygon, at))
    .reduce((sum, s) => sum + s.count, 0);
  return count > 0 && plausible(count, areaSqm) ? count : null;
}

/** The number written at the areas; null unless each of them has a good one. */
function statedSpaces(
  parts: ReadonlyArray<Pick<LotCandidate, "statedSpaces" | "areaSqm">>,
): number | null {
  let sum = 0;
  for (const { statedSpaces: stated, areaSqm } of parts) {
    if (!stated || !plausible(stated, areaSqm)) return null;
    sum += stated;
  }
  return sum || null;
}

export function mappedSpaces(
  /** The areas the outline is made of; none for a drawn one. */
  parts: Parameters<typeof statedSpaces>[0],
  counted: number | null,
  date: string,
): MappedSpaces[] {
  const stated = statedSpaces(parts);
  return [
    ...(stated
      ? [{ origin: "capacity-tag" as const, spaces: stated, date }]
      : []),
    ...(counted ? [{ origin: "counted" as const, spaces: counted, date }] : []),
  ];
}

/**
 * A drawn outline with the single spaces inside it, as far as the map's
 * answer for the store is at hand. Numbers written at a whole area say
 * nothing about a drawn part of it.
 */
export function withCountedSpaces(
  lot: LotOutline,
  around: OsmSurroundings | null,
): LotOutline {
  if (!around) return lot;
  const counted = countedSpaces(lot, around.spaces);
  const mapped = mappedSpaces([], counted, around.retrievedOn);
  return mapped.length > 0 ? { ...lot, mappedSpaces: mapped } : lot;
}
