import {
  columnHint,
  type ColumnOverrides,
  type ImportField,
} from "@shared/import-fields";
import { isSameStore, type StoreIdentity } from "@shared/dedupe";
import {
  StoreInputSchema,
  type ImportIssue,
  type ImportResult,
  type ImportRow,
} from "@shared/types";
import { addressRegion, stateCode } from "@shared/us-address";
import { firmOf } from "../reference/catalogue";
import { firmByTicker } from "../reference/firms";
import {
  findHeaderRow,
  headerKey,
  readDelimited,
  uniqueColumnNames,
} from "./table-text";

/** Turns the rows of a store list into stores, with a report per row. */

/** Recognised headers per field, as `headerKey` writes them. */
const HEADERS: Record<ImportField, readonly string[]> = {
  name: [
    "name",
    "storename",
    "store",
    "location",
    "locationname",
    "site",
    "filiale",
    "magasin",
    "nom",
    "nomdumagasin",
    "filialname",
    "markt",
    "bezeichnung",
    "standort",
  ],
  chain: [
    "chain",
    "company",
    "retailer",
    "firm",
    "parent",
    "parentcompany",
    "kette",
    "enseigne",
    "handelskette",
    "unternehmen",
    "firma",
    "chaine",
    "entreprise",
    "societe",
  ],
  banner: ["banner", "brand", "marke", "marque"],
  ticker: [
    "ticker",
    "symbol",
    "tickersymbol",
    "stocksymbol",
    "stock",
    "tickersymbole",
    "symbole",
    "borsenkurzel",
    "boersenkuerzel",
    "aktiensymbol",
  ],
  address: [
    "address",
    "fulladdress",
    "storeaddress",
    "adresse",
    "anschrift",
    "vollstandigeadresse",
    "adressecomplete",
  ],
  street: [
    "street",
    "streetaddress",
    "address1",
    "addressline1",
    "strasse",
    "rue",
    "strassenname",
    "strasseundhausnummer",
    "nomdelarue",
  ],
  houseNumber: [
    "housenumber",
    "streetnumber",
    "number",
    "hausnummer",
    "hausnr",
    "nr",
    "numero",
    "numeroderue",
  ],
  city: [
    "city",
    "town",
    "stadt",
    "ort",
    "ville",
    "gemeinde",
    "commune",
    "localite",
  ],
  state: [
    "state",
    "statecode",
    "region",
    "bundesstaat",
    "etat",
    "staat",
    "bundesland",
  ],
  postcode: [
    "zip",
    "zipcode",
    "postcode",
    "postalcode",
    "plz",
    "codepostal",
    "codezip",
    "postleitzahl",
    "cp",
  ],
  lat: ["lat", "latitude", "y", "breite", "breitengrad", "geographischebreite"],
  lon: [
    "lon",
    "lng",
    "long",
    "longitude",
    "x",
    "laenge",
    "langengrad",
    "lange",
    "laengengrad",
    "geographischelange",
  ],
  notes: [
    "notes",
    "note",
    "comment",
    "comments",
    "remarks",
    "notiz",
    "notizen",
    "bemerkung",
    "bemerkungen",
    "kommentar",
    "anmerkungen",
    "remarque",
    "remarques",
    "commentaire",
    "commentaires",
  ],
};
const FIELDS = Object.keys(HEADERS) as ImportField[];
const FIELD_OF = new Map(
  FIELDS.flatMap((field) => HEADERS[field].map((name) => [name, field])),
);

/** Number of different fields a row names as column headers. */
export function storeHeaderScore(row: readonly string[]): number {
  return new Set(row.flatMap((cell) => FIELD_OF.get(headerKey(cell)) ?? []))
    .size;
}

export function parseStoreCsv(
  content: string,
  overrides?: ColumnOverrides,
): ImportResult {
  return storesFromRows(readDelimited(content, storeHeaderScore), overrides);
}

/** A position in the United States, Puerto Rico and Guam included. */
function isUsPosition(lat: number, lon: number): boolean {
  return lat >= 13 && lat <= 72 && ((lon >= -180 && lon <= -64) || lon >= 144);
}

export function storesFromRows(
  matrix: readonly string[][],
  overrides: ColumnOverrides = {},
): ImportResult {
  const result: ImportResult = {
    rows: [],
    totalRows: 0,
    duplicateRows: 0,
    columns: [],
    issues: [],
  };
  if (matrix.length === 0) return result;
  const headerRow = findHeaderRow(matrix, storeHeaderScore);
  const names = uniqueColumnNames(matrix[headerRow].map((h) => h.trim()));
  const body = matrix.slice(headerRow + 1);

  // Columns assigned by hand come first and feed only their field.
  const columnOf = new Map<ImportField, number>();
  for (const field of FIELDS) {
    const column = names.indexOf(overrides[field]?.trim() ?? "\0");
    if (column >= 0) columnOf.set(field, column);
  }
  const taken = new Set(columnOf.values());
  names.forEach((name, i) => {
    const field = FIELD_OF.get(headerKey(name));
    if (field && !taken.has(i) && !columnOf.has(field)) columnOf.set(field, i);
  });
  const fieldOf = new Map([...columnOf].map(([field, i]) => [i, field]));
  result.columns = names.slice(0, 500).map((name, i) => ({
    name: name.slice(0, 200),
    hint: columnHint(body.slice(0, 200).map((row) => row[i] ?? "")),
    field: fieldOf.get(i) ?? null,
  }));

  const repeats: NonNullable<ImportResult["repeats"]> = [];
  result.repeats = repeats;
  const seen = new Map<string, ImportRow[]>();
  body.forEach((cells, offset) => {
    if (cells.every((cell) => !cell.trim())) return;
    result.totalRows++;
    const row = readRow(
      headerRow + offset + 2,
      (field) => cells[columnOf.get(field) ?? -1]?.trim() ?? "",
      result.issues,
    );
    if (!row) return;
    const key = headerKey(`${row.chain} ${row.name}`);
    const others = seen.get(key) ?? [];
    const same = others.find((other) => isRepeat(row, other));
    if (same) {
      result.duplicateRows++;
      repeats.push({ row: row.row, of: same.row });
      return;
    }
    seen.set(key, [...others, row]);
    result.rows.push(row);
  });
  return result;
}

const isPlaced = (row: ImportRow): row is ImportRow & StoreIdentity =>
  row.lat != null && row.lon != null;

/** Of two rows with the same chain and name. */
function isRepeat(a: ImportRow, b: ImportRow): boolean {
  if (isPlaced(a) && isPlaced(b)) return isSameStore(a, b);
  return !!a.address && headerKey(a.address) === headerKey(b.address ?? "");
}

function readRow(
  row: number,
  cell: (field: ImportField) => string,
  issues: ImportIssue[],
): ImportRow | null {
  const report = (
    code: ImportIssue["code"],
    severity: ImportIssue["severity"],
  ): null => {
    issues.push({ row, code, severity });
    return null;
  };

  const banner = cell("banner");
  const name = cell("name") || banner || cell("chain");
  if (!name) return report("no-name", "error");

  const symbol = StoreInputSchema.shape.ticker.safeParse(
    cell("ticker").replace(/^(NYSE|NASDAQ)\s*:\s*/i, "") || null,
  );
  if (!symbol.success) report("bad-ticker", "warning");
  // A file rarely has every column: a ticker, a chain or a brand of the
  // bundled list gives the others.
  const given = symbol.success ? symbol.data : null;
  const firm = given
    ? firmByTicker(given)
    : firmOf([cell("chain"), banner, name]);
  const chain = cell("chain") || firm?.name || banner;
  if (!chain) return report("no-chain", "error");

  const address = addressOf(cell);
  const region = addressRegion(address);
  const stateCell = cell("state");
  const state = stateCell ? stateCode(stateCell) : region.state;
  if (stateCell && !state) report("bad-state", "warning");

  const [lat, lon] = [cell("lat"), cell("lon")].map((text) =>
    text ? degrees(text) : null,
  );
  const placed = lat != null && lon != null && isUsPosition(lat, lon);
  if (!placed && (lat != null || lon != null))
    report("bad-coordinates", address ? "warning" : "error");
  if (!placed && !address)
    return lat == null && lon == null ? report("no-location", "error") : null;

  const postcode = (cell("postcode") || region.postcode) ?? "";
  const parsed = StoreInputSchema.omit({ lat: true, lon: true }).safeParse({
    name,
    chain,
    ...(banner ? { banner } : {}),
    ticker: given ?? firm?.ticker ?? null,
    ...(address ? { address } : {}),
    state,
    // Spreadsheets drop the leading zero of a ZIP code (08087 → 8087).
    ...(postcode ? { postcode: postcode.replace(/^\d{4}$/, "0$&") } : {}),
    source: "import",
    ...(cell("notes") ? { notes: cell("notes") } : {}),
  });
  if (!parsed.success) return report("too-long", "error");
  return {
    ...parsed.data,
    row,
    lat: placed ? lat : null,
    lon: placed ? lon : null,
  };
}

/**
 * "39,1012" is 39.1012: no coordinate reaches a thousand, so a single comma
 * can only be a decimal one.
 */
const degrees = (text: string): number =>
  Number(text.replace(/^([-+]?\d{1,3}),(\d+)$/, "$1.$2"));

/** The address column, completed by city, state and ZIP it does not name. */
function addressOf(cell: (field: ImportField) => string): string {
  const street =
    cell("address") ||
    [cell("houseNumber"), cell("street")].filter(Boolean).join(" ");
  const words = ` ${street.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const missing = (text: string): string =>
    words.includes(` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `)
      ? ""
      : text;
  const region = [missing(cell("state")), missing(cell("postcode"))]
    .filter(Boolean)
    .join(" ");
  // A state or ZIP code alone does not say where a store is.
  if (!street && !cell("city")) return "";
  return [street, missing(cell("city")), region].filter(Boolean).join(", ");
}
