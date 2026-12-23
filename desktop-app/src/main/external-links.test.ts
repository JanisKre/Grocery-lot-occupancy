import { describe, expect, it } from "vitest";
import { docsUrl } from "@shared/constants";
import {
  externalUrl,
  isKnownExternalUrl,
  shownExternalUrl,
} from "./external-links";

describe("externalUrl", () => {
  it("opens the documentation links of the settings", () => {
    const url = docsUrl("share-price");
    expect(externalUrl(url)).toBe(url);
  });

  it("passes https and mailto links", () => {
    expect(
      externalUrl(
        "https://github.com/JanisKre/Grocery-lot-occupancy/tree/main/datasets#files",
      ),
    ).toBe(
      "https://github.com/JanisKre/Grocery-lot-occupancy/tree/main/datasets#files",
    );
    expect(externalUrl("mailto:info@example.org")).toBe(
      "mailto:info@example.org",
    );
  });

  it("opens a plain http address as https", () => {
    expect(externalUrl("http://www.example.com/contact")).toBe(
      "https://www.example.com/contact",
    );
    expect(externalUrl("http://example.org:80/a")).toBe(
      "https://example.org/a",
    );
  });

  it("refuses every other scheme, credentials and broken addresses", () => {
    for (const url of [
      "file:///etc/passwd",
      "tel:+15135550100",
      "javascript:alert(1)",
      "ftp://example.org/x",
      "smb://server/share",
      "https://user:pw@example.org/",
      "not a url",
    ])
      expect(externalUrl(url), url).toBeNull();
  });
});

describe("isKnownExternalUrl", () => {
  it("knows the sites the app links to", () => {
    for (const url of [
      docsUrl("share-price"),
      "https://github.com/JanisKre/Grocery-lot-occupancy/releases/tag/v1.0.0",
      "https://www.openstreetmap.org/copyright",
      "https://ollama.com/download",
      "https://twelvedata.com/register",
      "https://eodhd.com/register",
    ])
      expect(isKnownExternalUrl(url), url).toBe(true);
  });

  it("asks before anything else", () => {
    for (const url of [
      "https://example.org/?d=watchlist",
      "https://github.com.example.org/",
      "https://evil.example/github.com",
      "https://github.com:8443/",
      "mailto:info@example.org",
      "not a url",
    ])
      expect(isKnownExternalUrl(url), url).toBe(false);
  });

  it("cuts a long address for the question", () => {
    const shown = shownExternalUrl(`https://example.org/${"a".repeat(5000)}`);
    expect(shown.length).toBeLessThan(310);
    expect(shown.endsWith("…")).toBe(true);
  });
});
