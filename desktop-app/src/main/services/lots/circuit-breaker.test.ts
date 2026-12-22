import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createCircuitBreaker,
  DEFAULT_FAIL_THRESHOLD,
  DEFAULT_OPEN_MS,
} from "./circuit-breaker";

afterEach(() => {
  vi.useRealTimers();
});

describe("createCircuitBreaker", () => {
  it("stays closed until the failure threshold is reached", () => {
    const breaker = createCircuitBreaker();
    for (let i = 0; i < DEFAULT_FAIL_THRESHOLD - 1; i += 1) {
      breaker.recordFailure("a");
      expect(breaker.isOpen("a")).toBe(false);
    }
    breaker.recordFailure("a");
    expect(breaker.isOpen("a")).toBe(true);
  });

  it("isolates keys from each other", () => {
    const breaker = createCircuitBreaker({ failThreshold: 1 });
    breaker.recordFailure("a");
    expect(breaker.isOpen("a")).toBe(true);
    expect(breaker.isOpen("b")).toBe(false);
  });

  it("closes again once the open window elapses", () => {
    vi.useFakeTimers();
    const breaker = createCircuitBreaker({ failThreshold: 1, openMs: 1_000 });
    breaker.recordFailure("b");
    expect(breaker.isOpen("b")).toBe(true);
    vi.advanceTimersByTime(1_001);
    expect(breaker.isOpen("b")).toBe(false);
  });

  it("a success clears accumulated failures", () => {
    const breaker = createCircuitBreaker({ failThreshold: 2 });
    breaker.recordFailure("a");
    breaker.recordSuccess("a");
    breaker.recordFailure("a");
    // Without the reset this second failure would have opened the circuit.
    expect(breaker.isOpen("a")).toBe(false);
  });

  it("uses a 3-failure / 30s policy by default", () => {
    expect(DEFAULT_FAIL_THRESHOLD).toBe(3);
    expect(DEFAULT_OPEN_MS).toBe(30_000);
  });

  it("reset drops all state", () => {
    const breaker = createCircuitBreaker({ failThreshold: 1 });
    breaker.recordFailure("a");
    breaker.reset();
    expect(breaker.isOpen("a")).toBe(false);
  });
});

describe("explicit stand-down", () => {
  it("opens immediately for the requested duration", () => {
    vi.useFakeTimers();
    const breaker = createCircuitBreaker({ failThreshold: 3, openMs: 1_000 });
    // One 429 must stand the endpoint down at once — reaching a failure
    // threshold by retrying is exactly what a rate limit forbids.
    breaker.recordFailure("mirror", 60_000);
    expect(breaker.isOpen("mirror")).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(breaker.isOpen("mirror")).toBe(true);
    vi.advanceTimersByTime(30_001);
    expect(breaker.isOpen("mirror")).toBe(false);
  });

  it("ignores a non-positive duration and falls back to counting", () => {
    const breaker = createCircuitBreaker({ failThreshold: 2 });
    breaker.recordFailure("mirror", 0);
    expect(breaker.isOpen("mirror")).toBe(false);
    breaker.recordFailure("mirror", 0);
    expect(breaker.isOpen("mirror")).toBe(true);
  });
});
