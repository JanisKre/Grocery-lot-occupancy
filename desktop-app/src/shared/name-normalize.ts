/**
 * Name and address folding shared by the place search (main), the import
 * and the store list. One implementation, so "Kroger Co." and "KROGER" are
 * the same business everywhere.
 */

const LEGAL_FORM =
  /(^|[\s,])(incorporated|inc|corporation|corp|company|co|llc|l\.l\.c|ltd|lp|plc)\.?(?=\s|,|$)/giu;

/**
 * Removes legal forms from a business-name query. OSM rarely records them,
 * and every extra token Photon cannot match pushes the real hit down.
 */
export function normalisePlaceQuery(query: string): string {
  const stripped = query
    .replace(LEGAL_FORM, " ")
    .replace(/\s*[,&+]\s*$/u, "")
    .replace(/\s{2,}/gu, " ")
    .trim();
  return stripped || query.trim();
}

/** Folds text for matching: lower case, every diacritic dropped. */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/gu, "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/**
 * Comparison key of a business name: folded, legal forms removed,
 * punctuation dropped ("Lowe's" and "Lowes" alike), spaces collapsed.
 */
export function businessNameKey(name: string): string {
  return foldText(normalisePlaceQuery(name))
    .replace(/['’]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Common street words and directions, written out → abbreviated (USPS). */
const STREET_WORDS: Record<string, string> = {
  street: "st",
  avenue: "ave",
  boulevard: "blvd",
  road: "rd",
  drive: "dr",
  lane: "ln",
  court: "ct",
  place: "pl",
  parkway: "pkwy",
  highway: "hwy",
  square: "sq",
  terrace: "ter",
  circle: "cir",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
  northeast: "ne",
  northwest: "nw",
  southeast: "se",
  southwest: "sw",
};

/**
 * Comparison key of an address: folded, street words abbreviated ("Street"
 * and "St."), a ZIP+4 cut to five digits, punctuation and spaces collapsed.
 */
export function addressKey(address: string): string {
  return foldText(address)
    .replace(/,?\s*(usa|united states)\s*$/u, "")
    .replace(/(\d{5})-\d{4}\s*$/u, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map((word) => STREET_WORDS[word] ?? word)
    .join(" ");
}
