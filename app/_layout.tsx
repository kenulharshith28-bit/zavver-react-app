import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Network from "expo-network";
import { AppState } from "react-native";
import { getMobileSessionToken, subscribeMobileSession } from "../src/utils/currentUser";
import { useBackendTrackingDiagnostics } from "../src/hooks/useBackendTrackingDiagnostics";

import {
  restoreActiveTracking, retryPendingLocationEvents, stopActiveTracking, pauseForegroundTracking,
} from "../src/services/backgroundLocationService";

export default function RootLayout() {
  useBackendTrackingDiagnostics();
  useEffect(() => {
    let active = true;
    const resume = async () => {
      if (!active) return;
      if (!await getMobileSessionToken()) { await stopActiveTracking(); return; }
      await restoreActiveTracking();
      await retryPendingLocationEvents();
    };
    const safelyResume = () => { void resume().catch(() => console.warn("Location sync will retry when the app reconnects.")); };
    safelyResume();
    const appState = AppState.addEventListener("change", state => {
      if (state === "active") safelyResume();
      else pauseForegroundTracking();
    });
    const network = Network.addNetworkStateListener(state => {
      if (state.isConnected && state.isInternetReachable !== false && AppState.currentState === "active") safelyResume();
    });
    const session = subscribeMobileSession(safelyResume);
    return () => { active = false; appState.remove(); network.remove(); session(); };
  }, []);

  return (
    <>
      <Stack
        screenOptions={{
          animation:
            "fade",
          animationDuration:
            180,
          animationTypeForReplace:
            "pop",
          contentStyle: {
            backgroundColor:
              "#f5f8fc",
          },
          headerShown: false,
        }}
      />
      <StatusBar style="dark" />
    </>
  );
}
