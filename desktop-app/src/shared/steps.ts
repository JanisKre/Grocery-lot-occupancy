/**
 * Work over thousands of stores or images, written as a generator that
 * yields after every small step. The main process runs it in slices and
 * answers the window in between (services/core/slices.ts).
 */
export type Steps<T> = Generator<void, T, void>;

/** Runs all steps in one go. */
export function atOnce<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
