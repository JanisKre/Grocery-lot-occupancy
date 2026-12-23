import { describe, expect, it } from "vitest";
import { buildEsriTileUrl } from "./constants";
import { waybackTileTemplate } from "./imagery-wayback";
import {
  customTemplateHost,
  isAllowedRendererImageUrl,
} from "./renderer-image-hosts";

/** A template with its placeholders filled, as Leaflet requests it. */
function filled(template: string): string {
  return template.replace(/\{[^}]+\}/g, "1");
}

describe("hosts the window may load images from", () => {
  it("covers Esri's live imagery and its archive", () => {
    expect(isAllowedRendererImageUrl(buildEsriTileUrl(19, 1, 1))).toBe(true);
    expect(isAllowedRendererImageUrl(filled(waybackTileTemplate(1)))).toBe(
      true,
    );
  });

  it("accepts the subdomains of {s} tile servers", () => {
    expect(
      isAllowedRendererImageUrl("https://b.tile.openstreetmap.org/1/1/1.png"),
    ).toBe(true);
    expect(
      isAllowedRendererImageUrl(
        "https://tile.openstreetmap.org.evil.example/x",
      ),
    ).toBe(false);
  });

  it("refuses other hosts and plain http, but not the app's own data", () => {
    expect(
      isAllowedRendererImageUrl("https://evil.example/x.png?d=secret"),
    ).toBe(false);
    expect(
      isAllowedRendererImageUrl("http://server.arcgisonline.com/tile/1/1/1"),
    ).toBe(false);
    expect(isAllowedRendererImageUrl("data:image/png;base64,AAAA")).toBe(true);
    expect(isAllowedRendererImageUrl("app://bundle/assets/x.png")).toBe(true);
    expect(isAllowedRendererImageUrl("not a url")).toBe(false);
  });

  it("adds the user's own tile server, over https only, and the dev server", () => {
    const host = customTemplateHost(
      "https://Tiles.Example.com/{z}/{x}/{y}.png",
    );
    expect(host).toBe("tiles.example.com");
    expect(
      isAllowedRendererImageUrl("https://tiles.example.com/1/1/1.png", [host!]),
    ).toBe(true);
    expect(
      customTemplateHost("http://insecure.example/{z}/{x}/{y}"),
    ).toBeNull();
    expect(customTemplateHost(undefined)).toBeNull();
    expect(
      isAllowedRendererImageUrl("http://tiles.example.com/1/1/1.png", [host!]),
    ).toBe(false);
    expect(
      isAllowedRendererImageUrl("http://localhost:5173/src/main.tsx", [
        "localhost",
      ]),
    ).toBe(false);
    for (const url of [
      "http://localhost:5173/src/main.tsx",
      "ws://localhost:5173/",
    ])
      expect(isAllowedRendererImageUrl(url, [], "localhost"), url).toBe(true);
  });

  it("lets no socket through, to any host", () => {
    for (const url of [
      "wss://server.arcgisonline.com/x",
      "ws://evil.example/x",
      "wss://tiles.example.com/x",
    ])
      expect(isAllowedRendererImageUrl(url, ["tiles.example.com"]), url).toBe(
        false,
      );
  });
});
