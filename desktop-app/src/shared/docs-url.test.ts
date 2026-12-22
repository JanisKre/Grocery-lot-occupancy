import { describe, expect, it } from "vitest";
import { DOCS_URL, docsUrl } from "./constants";

describe("docsUrl", () => {
  it("links a page of the documentation", () => {
    expect(docsUrl("imagery-sources")).toBe(`${DOCS_URL}imagery-sources.md`);
  });

  it("keeps the anchor after the file name", () => {
    expect(docsUrl("settings#ai-assistant")).toBe(
      `${DOCS_URL}settings.md#ai-assistant`,
    );
  });
});
