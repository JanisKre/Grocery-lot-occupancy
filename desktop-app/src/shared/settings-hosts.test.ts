import { describe, expect, it } from "vitest";
import { newSettingsHosts, settingsHosts } from "./settings-hosts";

describe("servers named in the settings", () => {
  it("lists the own servers, not this computer or built-in services", () => {
    expect(
      settingsHosts({
        llm: { baseUrl: "https://LLM.example.org/v1" },
        customTileUrl: "https://tiles.example.com:8443/{z}/{x}/{y}.png",
        datedImagery: [
          { url: "https://tiles.example.com:8443/2024/{z}/{x}/{y}" },
          { url: "https://wms.example.net/{z}/{x}/{y}" },
        ],
        overpassUrl: "https://overpass.example.org/api/interpreter",
      }),
    ).toEqual([
      "llm.example.org",
      "overpass.example.org",
      "tiles.example.com:8443",
      "wms.example.net",
    ]);
    expect(
      settingsHosts({
        llm: { baseUrl: "http://127.0.0.1:11434/v1" },
        overpassUrl: "https://api.github.com/x",
        customTileUrl: "not an address",
      }),
    ).toEqual([]);
  });

  it("names only what an update adds", () => {
    const current = { customTileUrl: "https://tiles.example.com/{z}/{x}/{y}" };
    expect(
      newSettingsHosts(current, {
        customTileUrl: "https://tiles.example.com/other/{z}/{x}/{y}",
      }),
    ).toEqual([]);
    expect(
      newSettingsHosts(current, {
        customTileUrl: "https://attacker.example/{z}/{x}/{y}",
        llm: { baseUrl: "https://attacker.example/v1" },
      }),
    ).toEqual(["attacker.example"]);
    // Removing an address or changing something else asks nothing.
    expect(newSettingsHosts(current, { customTileUrl: null })).toEqual([]);
    expect(newSettingsHosts(current, {})).toEqual([]);
  });
});
