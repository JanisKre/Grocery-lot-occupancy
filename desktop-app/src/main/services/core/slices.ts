import { setImmediate } from "node:timers/promises";
import type { Steps } from "@shared/steps";

/** Longest stretch of steps between two looks at the event loop. */
const SLICE_MS = 20;

/** Runs the steps without holding up messages, timers and the window. */
export async function inSlices<T>(steps: Steps<T>): Promise<T> {
  let began = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - began < SLICE_MS) continue;
    await setImmediate();
    began = performance.now();
  }
}
