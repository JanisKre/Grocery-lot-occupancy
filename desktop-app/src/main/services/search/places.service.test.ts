import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceSuggestionSchema } from "@shared/ipc-schema";
import { ProxyAuthError } from "../core/http.service";
import { placesAutocomplete, resetPhotonState } from "./places.service";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: fetchMock,
}));
vi.mock("../core/policy.service", () => ({ photonApiUrl: (u: string) => u }));

const feature = (properties: object, lon = -84.3, lat = 39.3): object => ({
  geometry: { coordinates: [lon, lat] },
  properties: { countrycode: "US", type: "house", ...properties },
});
const KROGER = feature({
  osm_type: "W",
  osm_id: 7,
  osm_key: "shop",
  name: "Kroger",
  housenumber: "100",
  street: "Main Street",
  city: "Mason",
  state: "Ohio",
  postcode: "45040",
});
const answer = (features: object[]): Response =>
  new Response(JSON.stringify({ features }), { status: 200 });
const urls = (): URL[] =>
  fetchMock.mock.calls.map((call) => new URL(String(call[0])));

beforeEach(() => {
  resetPhotonState();
  fetchMock.mockReset();
  vi.useRealTimers();
});

describe("placesAutocomplete", () => {
  it("lists shops first and every place once", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("osm_tag=shop")
        ? answer([KROGER])
        : answer([
            feature({ osm_type: "R", osm_id: 1, type: "city", name: "Mason" }),
            KROGER,
            feature({ osm_type: "N", osm_id: 2, countrycode: "MX", name: "X" }),
          ]),
    );
    const result = await placesAutocomplete("kroger mason");
    expect(result).toMatchObject({
      unavailable: false,
      proxySignInMissing: false,
    });
    expect(
      result.suggestions.map((s) => PlaceSuggestionSchema.parse(s)),
    ).toEqual([
      {
        label: "Kroger, 100 Main Street, Mason, OH 45040",
        lat: 39.3,
        lon: -84.3,
        name: "Kroger",
        address: "100 Main Street, Mason, OH 45040",
        state: "OH",
        postcode: "45040",
        osm: "way/7",
      },
      {
        label: "Mason",
        lat: 39.3,
        lon: -84.3,
        state: null,
        osm: "relation/1",
        approximate: true,
      },
    ]);
  });

  it("looks near the map, at city level at most, and caches", async () => {
    fetchMock.mockImplementation(async () => answer([]));
    await placesAutocomplete("aldi", { lat: 40, lon: -83, zoom: 19 });
    await placesAutocomplete("aldi", { lat: 40, lon: -83, zoom: 19 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urls()[0].searchParams.get("zoom")).toBe("12");
    expect(urls()[0].searchParams.get("bbox")).toBe("-180,17,-64,72");
  });

  it("asks for addresses only once a house number is typed", async () => {
    fetchMock.mockImplementation(async () => answer([]));
    await placesAutocomplete("100 main st");
    expect(urls().map((u) => u.searchParams.has("osm_tag"))).toEqual([false]);
  });

  it("leaves Photon alone after a refusal, as long as it asked for", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      async () =>
        new Response("", { status: 429, headers: { "retry-after": "300" } }),
    );
    expect(await placesAutocomplete("a")).toEqual({
      suggestions: [],
      unavailable: true,
      proxySignInMissing: false,
    });
    const asked = fetchMock.mock.calls.length;
    vi.advanceTimersByTime(299_000);
    expect((await placesAutocomplete("b")).unavailable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(asked);
    vi.advanceTimersByTime(2_000);
    fetchMock.mockImplementation(async () => answer([KROGER]));
    expect((await placesAutocomplete("b")).suggestions).toHaveLength(1);
  });

  it("says when the proxy sign-in is missing", async () => {
    fetchMock.mockRejectedValue(new ProxyAuthError("photon", "cancelled"));
    expect(await placesAutocomplete("a")).toMatchObject({
      unavailable: true,
      proxySignInMissing: true,
    });
  });
});
