import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

/** What the reader process answers. */
const answer = vi.hoisted(() => ({ message: null as unknown }));
vi.mock("electron", () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() },
  utilityProcess: {
    fork: () => {
      const reader = Object.assign(new EventEmitter(), {
        kill: () => true,
        postMessage: () =>
          setImmediate(() =>
            answer.message
              ? reader.emit("message", answer.message)
              : reader.emit("exit", 1),
          ),
      });
      return reader;
    },
  },
}));

import { parseStoreXlsx } from "./xlsx-import.service";

describe("a workbook read in its own process", () => {
  it("becomes stores", async () => {
    answer.message = {
      type: "result",
      matrix: [
        ["Name", "Chain", "Lat", "Lon"],
        ["A", "Kroger", "39.1", "-84.5"],
      ],
    };
    const { rows } = await parseStoreXlsx("AA==");
    expect(rows).toMatchObject([{ name: "A", ticker: "KR", lat: 39.1 }]);
  });

  it("that is damaged is refused with a code, the detail goes to the log", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const detail =
      "Can't find end of central directory : is this a zip file ? If it is, see https://example.test";
    for (const message of [{ type: "error", error: detail }, null]) {
      answer.message = message;
      await expect(parseStoreXlsx("AA==")).rejects.toThrow(
        /^IMPORT_FILE_INVALID: the file is damaged or no Excel workbook\.$/,
      );
    }
    expect(String(log.mock.calls[0][1])).toContain(detail);
  });
});
