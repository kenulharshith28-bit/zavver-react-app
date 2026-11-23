import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** UI freshness only: no background polling or dependence on suspended JS timers. */
export function useForegroundClock(enabled: boolean, intervalMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => setNow(Date.now());
    const onState = (state: string | null | undefined) => {
      clearInterval(timer);
      timer = undefined;
      if (state === "active") {
        refresh();
        timer = setInterval(refresh, intervalMs);
      }
    };
    const subscription = AppState.addEventListener("change", onState);
    onState(AppState.currentState);
    return () => { clearInterval(timer); subscription.remove(); };
  }, [enabled, intervalMs]);
  return now;
}
