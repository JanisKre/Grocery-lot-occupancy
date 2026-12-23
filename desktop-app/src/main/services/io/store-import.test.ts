import { describe, expect, it, vi } from "vitest";
import { ImportResultSchema } from "@shared/types";
import { headerText } from "../export/texts";
import { IMPORT_MAX_ROWS, parseStoreCsv } from "./store-import";

vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() },
}));

describe("store list import", () => {
  it("reads a plain list and fills chain and ticker from a known brand", () => {
    const result = parseStoreCsv(
      "Store Name,Banner,Address,Lat,Lng\n" +
        'Ralphs #12,Ralphs,"100 Main St, Venice, CA 90291",33.99,-118.46\n' +
        "Corner Shop,Corner,1 Elm St,40.1,-83.2\n",
    );
    expect(ImportResultSchema.parse(result)).toEqual(result);
    expect(result.rows).toMatchObject([
      {
        row: 2,
        name: "Ralphs #12",
        chain: "Kroger",
        banner: "Ralphs",
        ticker: "KR",
        state: "CA",
        postcode: "90291",
        source: "import",
      },
      { row: 3, chain: "Corner", ticker: null, state: null },
    ]);
    expect(result.issues).toEqual([]);
  });

  it("joins address parts and restores a ZIP code's leading zero", () => {
    const [row] = parseStoreCsv(
      "name;chain;street;city;state;zip\nA;Acme;5 Bay Ave;Tuckerton;New Jersey;8087",
    ).rows;
    expect(row).toMatchObject({
      address: "5 Bay Ave, Tuckerton, New Jersey 8087",
      state: "NJ",
      postcode: "08087",
      lat: null,
      lon: null,
    });
  });

  it("knows German and French column names", () => {
    const files = [
      "Name;Kette;Straße;Hausnr.;Ort;Staat;Postleitzahl;Breite;Länge",
      "Filiale;Handelskette;Strasse;Hausnummer;Stadt;Bundesstaat;PLZ;Breitengrad;Längengrad",
      "Markt;Firma;STRASSE;Nr;Gemeinde;Bundesland;PLZ;Geographische Breite;Laenge",
      "Nom;Enseigne;Rue;Numéro;Ville;État;Code postal;Latitude;Longitude",
    ];
    for (const header of files) {
      const { rows, columns } = parseStoreCsv(
        `${header}\nA;Acme;Bay Ave;5;Tuckerton;NJ;08087;39.6;-74.3`,
      );
      expect(columns.map((c) => c.field)).toEqual([
        ...["name", "chain", "street", "houseNumber", "city", "state"],
        ...["postcode", "lat", "lon"],
      ]);
      expect(rows[0]).toMatchObject({ state: "NJ", lat: 39.6, lon: -74.3 });
    }
  });

  it("reads the store table this app writes in every language", () => {
    const fields = {
      ticker: "ticker",
      chain: "chain",
      store: "name",
      address: "address",
      state: "state",
      postcode: "postcode",
      lat: "lat",
      lon: "lon",
      notes: "notes",
    } as const;
    const columns = Object.keys(fields) as Array<keyof typeof fields>;
    for (const locale of ["en", "de", "fr"] as const) {
      const header = columns.map((c) => headerText(c, locale)).join(";");
      expect(parseStoreCsv(header).columns.map((c) => c.field)).toEqual(
        Object.values(fields),
      );
    }
  });

  it("reports what is wrong with a row by code", () => {
    const result = parseStoreCsv(
      [
        "name,chain,ticker,state,address,lat,lon",
        ",,,,1 A St,,",
        "B,,,,2 B St,,",
        "C,Kroger,,,,,",
        "D,Kroger,,,,abc,1",
        "E,Kroger,K$R,Ohiox,5 E St,83,39",
        "F,Kroger,,OH,,40,83",
      ].join("\n"),
    );
    expect(result.issues.map((i) => [i.row, i.code, i.severity])).toEqual([
      [2, "no-name", "error"],
      [3, "no-chain", "error"],
      [4, "no-location", "error"],
      [5, "bad-coordinates", "error"],
      [6, "bad-ticker", "warning"],
      [6, "bad-state", "warning"],
      [6, "bad-coordinates", "warning"],
      [7, "bad-coordinates", "error"],
    ]);
    expect(result.rows).toMatchObject([{ name: "E", ticker: "KR", lat: null }]);
    expect(result.totalRows).toBe(6);
  });

  it("reads coordinates with a decimal comma", () => {
    const { rows, issues } = parseStoreCsv(
      [
        "name;chain;lat;lon",
        "A;Kroger;39,1012;-84,512",
        "B;Kroger;39.2;-84.6",
        "C;Kroger;39,1,2;-84,5",
      ].join("\n"),
    );
    expect(rows.map((r) => [r.lat, r.lon])).toEqual([
      [39.1012, -84.512],
      [39.2, -84.6],
    ]);
    expect(issues).toEqual([
      { row: 4, code: "bad-coordinates", severity: "error" },
    ]);
  });

  it("leaves out repeats but keeps two stores of the same name", () => {
    const result = parseStoreCsv(
      "name,chain,lat,lon\nKroger,Kroger,40,-83\nKroger,Kroger,40,-83\nKroger,Kroger,41,-83",
    );
    expect(result.rows.map((r) => r.row)).toEqual([2, 4]);
    expect(result.duplicateRows).toBe(1);
    expect(result.repeats).toEqual([{ row: 3, of: 2 }]);
  });

  it("uses columns assigned by hand, one field per column", () => {
    const csv = "Label,Owner,Name\nStore 1,Kroger,ignored";
    const plain = parseStoreCsv(csv);
    expect(plain.columns.map((c) => c.field)).toEqual([null, null, "name"]);
    const mapped = parseStoreCsv(`${csv}\nStore 2,Kroger,x`, {
      name: "Label",
      chain: "Owner",
      address: "Name",
    });
    expect(mapped.columns.map((c) => c.field)).toEqual([
      "name",
      "chain",
      "address",
    ]);
    expect(mapped.rows[0]).toMatchObject({ name: "Store 1", chain: "Kroger" });
  });

  it("finds the header below a title and reads quoted line breaks", () => {
    const result = parseStoreCsv(
      'Our stores\n\nname\tchain\taddress\nA\tKroger\t"1 A St\nMason, OH 45040"\nB\tKroger\t2 B St',
    );
    expect(result.rows.map((r) => [r.row, r.address])).toEqual([
      [4, "1 A St, Mason, OH 45040"],
      [6, "2 B St"],
    ]);
  });

  it("returns nothing for an empty file", () => {
    expect(parseStoreCsv(" \n\n").columns).toEqual([]);
  });
});

describe("hostile store files", () => {
  it("reads a megabyte of spaces or quotes in one cell without stalling", () => {
    const header = "Name;Chain;Address\n";
    const spaces = `a${" ".repeat(1_000_000)}b`;
    const quotes = 'x"'.repeat(500_000);
    const started = performance.now();
    const a = parseStoreCsv(`${header}${spaces};Kroger;1 Main St\n`);
    const b = parseStoreCsv(`${header}${quotes};Kroger;1 Main St\n`);
    // Quadratic reading took minutes here; linear reading takes milliseconds.
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(a.totalRows).toBe(1);
    expect(b.totalRows).toBe(1);
  });

  it("keeps joining the lines of a quoted cell", () => {
    const result = parseStoreCsv(
      'Name;Chain;Address\nKroger 1;Kroger;"1 Main St \t\n  Springfield\n\tIL 62701"\n',
    );
    expect(result.rows[0]?.address).toBe("1 Main St, Springfield, IL 62701");
  });

  it("refuses a file with more rows than any store list has", () => {
    const rows = "x;y;z\n".repeat(IMPORT_MAX_ROWS + 1);
    expect(() => parseStoreCsv(`Name;Chain;Address\n${rows}`)).toThrow(
      /Too many rows/,
    );
  });
});
