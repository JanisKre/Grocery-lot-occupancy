import { describe, expect, it } from "vitest";
import { dedupeStores, isSameStore } from "./dedupe";

type Identity = Parameters<typeof isSameStore>[0];

const store = (extra: Partial<Identity> = {}): Identity => ({
  name: "Kroger",
  chain: "Kroger",
  lat: 39.1,
  lon: -84.5,
  state: null,
  ...extra,
});

describe("isSameStore", () => {
  it("goes by the OpenStreetMap object where both have one", () => {
    expect(
      isSameStore(store({ osm: "way/1" }), store({ osm: "way/1", lat: 40 })),
    ).toBe(true);
    expect(isSameStore(store({ osm: "way/1" }), store({ osm: "way/2" }))).toBe(
      false,
    );
  });

  it("matches the name within 150 m", () => {
    expect(isSameStore(store(), store({ lat: 39.1005 }))).toBe(true); // 56 m
    expect(isSameStore(store(), store({ lat: 39.109 }))).toBe(false); // 1 km
  });

  it("matches the address in the same town, however it is written", () => {
    // A geocoder may be 1 km off.
    const a = store({ address: "100 Main Street, Mason, OH 45040" });
    const at = (address: string, extra: Partial<Identity> = {}): Identity =>
      store({ lat: 39.109, address, ...extra });
    for (const same of [
      at("100 main st., Mason, OH 45040-1234"),
      at("100 Main St", { postcode: "45040" }),
      at("100 Main St, Mason", { postcode: "45040" }),
    ])
      expect(isSameStore(a, same)).toBe(true);
    for (const other of [
      at("100 Main St, Mason, OH 45041"),
      at("200 Main St, Mason, OH 45040"),
      at("100 Main St"),
      store({ lat: 39.109 }),
    ])
      expect(isSameStore(a, other)).toBe(false);

    const town = at("100 Main St, Mason", { state: "OH", lat: 39.1 });
    expect(isSameStore(town, at("100 main st mason", { state: "OH" }))).toBe(
      true,
    );
    expect(isSameStore(town, at("100 Main St, Mason", { state: "KY" }))).toBe(
      false,
    );
    // Without a town or ZIP code nothing says that it is the same street.
    const street = at("100 Main St", { state: "OH", lat: 39.1 });
    expect(isSameStore(street, at("100 Main St", { state: "OH" }))).toBe(false);
  });

  it("never matches entries far apart, not even at the same address", () => {
    const address = "1 Main Street, Mason, OH 45040";
    expect(isSameStore(store({ address }), store({ address, lat: 39.2 }))).toBe(
      false,
    );
  });

  it("keeps two house numbers a geocoder put on the same spot apart", () => {
    const at = (address: string): Identity => store({ address });
    expect(isSameStore(at("100 Main St"), at("900 Oak Ave"))).toBe(false);
    expect(isSameStore(at("100 Main St"), at("Mason Center"))).toBe(true);
  });

  it("keeps two brands of one chain next to each other apart", () => {
    const tjx = (name: string): Identity => store({ name, chain: "TJX" });
    expect(isSameStore(tjx("Marshalls"), tjx("HomeGoods"))).toBe(false);
    const walmart = store({ name: "Walmart Supercenter", chain: "Walmart" });
    const sams = store({ name: "Sam's Club", chain: "Walmart" });
    expect(isSameStore(walmart, sams)).toBe(false);
    expect(isSameStore(store({ name: "Store 12" }), store())).toBe(true);
    expect(
      isSameStore(
        store({ name: "a", banner: "TJ Maxx" }),
        store({ name: "b", banner: "T.J. Maxx" }),
      ),
    ).toBe(true);
  });

  it("keeps neighbours of other chains apart, but knows a banner", () => {
    expect(isSameStore(store(), store({ name: "Aldi", chain: "Aldi" }))).toBe(
      false,
    );
    expect(
      isSameStore(
        store({ name: "Harris Teeter 12", banner: "Harris Teeter" }),
        store({ name: "Harris Teeter", chain: "Harris Teeter" }),
      ),
    ).toBe(true);
  });
});

describe("dedupeStores", () => {
  it("flags rows that repeat a stored one or an earlier row", () => {
    const rows = [
      store({ lat: 39.1004 }),
      store({ lat: 41 }),
      // Across the border of two latitude bands.
      store({ lat: 40.99995 }),
    ];
    const { unique, duplicates } = dedupeStores([store()], rows);
    expect(unique).toEqual([rows[1]]);
    expect(duplicates).toEqual([
      { index: 0, row: rows[0], of: store() },
      { index: 2, row: rows[2], of: rows[1] },
    ]);
  });

  it("keeps the three stores at 1 Main Street of three states", () => {
    const rows = [
      store({ address: "1 Main Street", state: "IN", lat: 39.8, lon: -86.1 }),
      store({ address: "1 Main Street", state: "GA", lat: 33.7, lon: -84.4 }),
      store({ address: "1 Main Street", state: "OH", lat: 39.9, lon: -83 }),
    ];
    expect(dedupeStores([], rows).unique).toEqual(rows);
  });

  it("handles a list of thousands and an empty one", () => {
    const many = Array.from({ length: 20_000 }, (_, i) =>
      store({ lat: 30 + (i % 1_000) * 0.01, lon: -90 + i * 0.001 }),
    );
    expect(dedupeStores([], many).unique).toHaveLength(20_000);
    expect(dedupeStores([store()], [])).toEqual({ unique: [], duplicates: [] });
  });
});
