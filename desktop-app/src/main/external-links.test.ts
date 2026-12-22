import { describe, expect, it } from "vitest";
import { docsUrl } from "@shared/constants";
import { externalUrl } from "./external-links";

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
