/** US states and the state and ZIP code of a written address. */

/** Two-letter codes of the states and the District of Columbia. */
export const US_STATES = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
] as const;

const STATE_NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

const CODES: ReadonlySet<string> = new Set(US_STATES);

/** "Ohio", "oh" and "OH" → "OH"; null when it names no state. */
export function stateCode(value: string): string | null {
  const text = value.trim().replace(/\.$/, "");
  const code = text.toUpperCase();
  if (CODES.has(code)) return code;
  return STATE_NAMES[text.toLowerCase().replace(/\s+/g, " ")] ?? null;
}

/**
 * State and ZIP code at the end of an address ("100 Main St, Mason, OH
 * 45040"). The state is read only next to a ZIP code or as the last part,
 * so a street name never becomes a state.
 */
export function addressRegion(address: string): {
  state: string | null;
  postcode: string | null;
} {
  const text = address.replace(/,?\s*(USA|U\.S\.A\.|United States)\s*$/i, "");
  const zip = /\b(\d{5})(-\d{4})?\s*$/.exec(text);
  const before = zip ? text.slice(0, zip.index) : text;
  const last =
    before
      .replace(/[\s,]+$/, "")
      .split(",")
      .at(-1) ?? "";
  const word = /(?:^|\s)([A-Z]{2})$/.exec(last.trim())?.[1];
  return {
    state: stateCode(last) ?? (word ? stateCode(word) : null),
    postcode: zip?.[1] ?? null,
  };
}
