import { describe, expect, it } from "vitest";
import { atOnce, type Steps } from "@shared/steps";
import { inSlices } from "./slices";

/** `n` steps of `ms` milliseconds each. */
function* busy(n: number, ms: number): Steps<number> {
  for (let i = 0; i < n; i++) {
    yield;
    const until = performance.now() + ms;
    while (performance.now() < until);
  }
  return n;
}

describe("work in slices", () => {
  it("lets timers run in between and gives the same result", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    const result = await inSlices(busy(30, 5));
    clearInterval(timer);
    expect(result).toBe(atOnce(busy(30, 0)));
    expect(ticks).toBeGreaterThan(2);
  });

  it("passes an error on", async () => {
    await expect(
      inSlices(
        (function* (): Steps<void> {
          yield;
          throw new Error("no");
        })(),
      ),
    ).rejects.toThrow("no");
  });
});
