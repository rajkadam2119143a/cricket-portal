import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg } from "../lib/api";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (d: T | null) => void;
}

/** Loads on mount / when deps change. `reload()` refetches without blanking the screen. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const alive = useRef(0);
  const run = useCallback(async (silent: boolean) => {
    const id = ++alive.current;
    if (!silent) setLoading(true);
    try {
      const d = await fnRef.current();
      if (alive.current === id) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (alive.current === id) setError(errMsg(e));
    } finally {
      if (alive.current === id) setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    void run(false);
    return () => {
      alive.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading, reload: () => run(true), setData };
}
