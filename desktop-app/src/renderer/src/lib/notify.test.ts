import { describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import { PROXY_AUTH_MISSING } from "@shared/proxy-auth";
import {
  errorReason,
  fileNameOf,
  NOTIFY_ACTION_DURATION,
  NOTIFY_DURATION,
  toastOptions,
} from "./notify";

describe("errorReason", () => {
  it("drops Electron's IPC prefix", () => {
    expect(
      errorReason(
        new Error(
          "Error invoking remote method 'watchlists:create': Error: disk full",
        ),
      ),
    ).toBe("disk full");
    expect(
      errorReason(
        new Error("Error invoking remote method 'x': TypeError: bad input"),
      ),
    ).toBe("bad input");
  });

  it("keeps plain messages and strings, and is empty otherwise", () => {
    expect(errorReason(new Error("timeout"))).toBe("timeout");
    expect(errorReason("offline")).toBe("offline");
    expect(errorReason({ code: 1 })).toBe("");
    expect(errorReason(undefined)).toBe("");
  });

  it("translates a missing proxy sign-in, also inside a service's message", () => {
    const translated = i18n.t("errors.PROXY_AUTH_MISSING");
    expect(translated).not.toContain(PROXY_AUTH_MISSING);
    expect(
      errorReason(
        new Error(
          `Error invoking remote method 'geocode': Error: Geocoding failed: ${PROXY_AUTH_MISSING}: the proxy asked for a sign-in for nominatim.openstreetmap.org (sign-in cancelled, refused or not answered).`,
        ),
      ),
    ).toBe(translated);
    expect(errorReason(`${PROXY_AUTH_MISSING}: x`)).toBe(translated);
  });
});

describe("toastOptions", () => {
  it("puts the cause under the title", () => {
    const options = toastOptions("error", "Saving failed", {
      cause: new Error("Error invoking remote method 'a': Error: disk full"),
    });
    expect(options.description).toBe("disk full");
    expect(options.duration).toBe(NOTIFY_DURATION.error);
  });

  it("does not repeat a cause that equals the title", () => {
    expect(
      toastOptions("error", "disk full", { cause: new Error("disk full") })
        .description,
    ).toBeUndefined();
  });

  it("prefers an explicit description over the cause", () => {
    expect(
      toastOptions("error", "Import failed", {
        description: "Save it as CSV.",
        cause: new Error("zip"),
      }).description,
    ).toBe("Save it as CSV.");
  });

  it("gives the same message the same id, so it replaces itself", () => {
    expect(toastOptions("success", "Saved").id).toBe(
      toastOptions("success", "Saved").id,
    );
    expect(toastOptions("success", "Saved").id).not.toBe(
      toastOptions("error", "Saved").id,
    );
    expect(toastOptions("info", "x", { id: 7 }).id).toBe(7);
  });

  it("keeps a toast with an action long enough to use it", () => {
    const options = toastOptions("success", "Reset", {
      action: { label: "Undo", onClick: () => undefined },
    });
    expect(options.duration).toBe(NOTIFY_ACTION_DURATION);
    expect(NOTIFY_ACTION_DURATION).toBeGreaterThan(NOTIFY_DURATION.success);
  });

  it("orders the kinds by urgency", () => {
    expect(NOTIFY_DURATION.success).toBeLessThan(NOTIFY_DURATION.info);
    expect(NOTIFY_DURATION.info).toBeLessThan(NOTIFY_DURATION.warning);
    expect(NOTIFY_DURATION.warning).toBeLessThan(NOTIFY_DURATION.error);
  });
});

describe("fileNameOf", () => {
  it("keeps only the file name", () => {
    expect(fileNameOf("/Users/a/Exports/Stores West.pdf")).toBe(
      "Stores West.pdf",
    );
    expect(fileNameOf("C:\\Exports\\report.csv")).toBe("report.csv");
    expect(fileNameOf("plain.xlsx")).toBe("plain.xlsx");
  });
});
