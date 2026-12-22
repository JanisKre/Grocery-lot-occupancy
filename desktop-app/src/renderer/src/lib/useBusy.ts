import { useState } from "react";
import { notify } from "./notify";

/**
 * Runs one action at a time and says which: the button that started it
 * shows a spinner, the others wait. A failure becomes a message.
 */
export function useBusy<T extends string>(): {
  busy: T | null;
  run: (name: T, action: () => Promise<unknown>) => Promise<void>;
} {
  const [busy, setBusy] = useState<T | null>(null);
  async function run(name: T, action: () => Promise<unknown>): Promise<void> {
    setBusy(name);
    try {
      await action();
    } catch (error) {
      notify.failed(error);
    } finally {
      setBusy(null);
    }
  }
  return { busy, run };
}
