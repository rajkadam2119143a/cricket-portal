import { useEffect, useRef } from "react";

/** Calls fn every `ms` while enabled and the tab is visible; also once when the tab becomes visible again. */
export function usePoll(fn: () => void | Promise<void>, ms: number, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let t: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === "visible") await Promise.resolve(ref.current()).catch(() => undefined);
      if (!stopped) t = setTimeout(tick, ms);
    };
    t = setTimeout(tick, ms);
    const vis = () => document.visibilityState === "visible" && void Promise.resolve(ref.current()).catch(() => undefined);
    document.addEventListener("visibilitychange", vis);
    return () => {
      stopped = true;
      clearTimeout(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [ms, enabled]);
}
