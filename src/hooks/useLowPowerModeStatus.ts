import { useEffect, useState } from "react";
import * as Battery from "expo-battery";
import { AppState, Platform } from "react-native";

/** Observe the user's setting; never restart GPS or change its quality on a toggle. */
export function useLowPowerModeStatus(enabled: boolean): boolean | null {
  const [lowPowerMode, setLowPowerMode] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled || Platform.OS === "web") return;
    let active = true;
    let revision = 0;
    const refresh = async () => {
      const readRevision = ++revision;
      try {
        const available = await Battery.isAvailableAsync();
        const value = available ? await Battery.isLowPowerModeEnabledAsync() : null;
        if (active && readRevision === revision) setLowPowerMode(value);
      } catch {
        if (active && readRevision === revision) setLowPowerMode(null);
      }
    };
    let power: ReturnType<typeof Battery.addLowPowerModeListener> | undefined;
    try {
      power = Battery.addLowPowerModeListener(event => {
        revision++;
        if (active) setLowPowerMode(event.lowPowerMode);
      });
    } catch {
      // Optional diagnostics must not prevent the working GPS screen from loading.
    }
    const appState = AppState.addEventListener("change", state => {
      if (state === "active") void refresh();
    });
    if (AppState.currentState === "active") void refresh();
    return () => { active = false; power?.remove(); appState.remove(); };
  }, [enabled]);
  return enabled && Platform.OS !== "web" ? lowPowerMode : null;
}
