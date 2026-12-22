import { useCallback, useEffect, useRef, useState } from "react";

export interface Query<T> {
  /** The last answer; kept while a newer one loads. */
  data: T | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/**
 * Asks the main process and keeps the answer. `key` names the question:
 * another key asks again, null asks nothing. An answer to an older question
 * is dropped, so a slow one never replaces a newer one. With `keep` the old
 * answer stays on screen while the new one loads.
 */
export function useQuery<T>(
  key: string | null,
  ask: () => Promise<T>,
  { keep = true }: { keep?: boolean } = {},
): Query<T> {
  const [state, setState] = useState<{
    key: string | null;
    data: T | null;
    error: unknown;
  }>({ key: null, data: null, error: null });
  const [round, setRound] = useState(0);
  const [settled, setSettled] = useState<string | null>(null);
  const asking = useRef(ask);
  useEffect(() => {
    asking.current = ask;
  });

  const token = key == null ? null : `${round} ${key}`;
  useEffect(() => {
    if (token == null || key == null) return undefined;
    let current = true;
    asking.current().then(
      (data) => {
        if (!current) return;
        setState({ key, data, error: null });
        setSettled(token);
      },
      (error: unknown) => {
        if (!current) return;
        console.error("Request failed:", error);
        setState({ key, data: null, error });
        setSettled(token);
      },
    );
    return () => {
      current = false;
    };
  }, [key, token]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  if (key == null) return { data: null, error: null, loading: false, reload };
  const fresh = state.key === key;
  return {
    data: fresh || keep ? state.data : null,
    error: fresh ? state.error : null,
    loading: settled !== token,
    reload,
  };
}
