import { useEffect } from "react";
import * as Network from "expo-network";
import { AppState, Platform } from "react-native";
import { checkTrackingDiagnosticRequests } from "../services/trackingDiagnosticService";
import { subscribeMobileSession } from "../utils/currentUser";

/** App-wide: reports do not depend on the Timesheet screen being mounted. */
export function useBackendTrackingDiagnostics() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    let mounted = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const isActive = () => mounted && AppState.currentState === "active";
    const check = () => { void checkTrackingDiagnosticRequests(isActive); };
    const refresh = () => {
      clearInterval(timer);
      timer = undefined;
      if (isActive()) {
        check();
        timer = setInterval(check, 60_000);
      }
    };
    const appState = AppState.addEventListener("change", refresh);
    const session = subscribeMobileSession(check);
    const network = Network.addNetworkStateListener(state => {
      if (state.isConnected && state.isInternetReachable !== false) check();
    });
    refresh();
    return () => {
      mounted = false;
      clearInterval(timer);
      appState.remove();
      network.remove();
      session();
    };
  }, []);
}
