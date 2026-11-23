import { useSyncExternalStore } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { getTrackingStatus, restoreActiveTracking, subscribeTrackingStatus } from "../services/backgroundLocationService";
import { Card } from "./ZevversChrome";
import { colors } from "../styles/zavverTheme";
import { useForegroundClock } from "../hooks/useForegroundClock";
import { useLowPowerModeStatus } from "../hooks/useLowPowerModeStatus";
import { getCurrentZoneState, getGPSFreshness } from "../utils/gpsFreshness";
import { MAX_FIX_AGE_MS } from "../services/gpsService";
import { liveTrackingObservation } from "../utils/liveTrackingObservation";
import { getLocationServiceHealthStatus, subscribeLocationServiceHealthStatus, checkLocationServiceHealth } from "../services/locationServiceHealthService";

export function GpsTrackingStatus({ reviewId }: { reviewId?: string }) {
  const status = useSyncExternalStore(subscribeTrackingStatus, getTrackingStatus, getTrackingStatus);
  const health = useSyncExternalStore(subscribeLocationServiceHealthStatus, getLocationServiceHealthStatus, getLocationServiceHealthStatus);
  const enabled = Boolean(reviewId && status.reviewId === reviewId);
  const now = useForegroundClock(enabled);
  const lowPowerMode = useLowPowerModeStatus(enabled);
  const live = liveTrackingObservation(status);
  const healthMatches = health.reviewId === reviewId;
  const unavailable = healthMatches && health.available === false;
  const freshness = getGPSFreshness(live.fix?.timestamp ?? null, status.trackingStartedAt, now);
  const stale = enabled && freshness === "stale";
  const currentZone = !unavailable && (status.nativeTaskRunning || status.foregroundTracking) ?
    getCurrentZoneState(live.state, live.fix?.timestamp ?? null, now, MAX_FIX_AGE_MS) : "Unknown";
  const stateLabel = unavailable ? health.servicesEnabled === false ? "Location Off" : "Permission Required" : stale && (status.state === "Active" || status.state === "Sync Pending") ? "GPS Stale" :
    status.state === "Active" && status.lastFixAt != null && (currentZone === "Uncertain" || currentZone === "Unknown") ? "GPS Uncertain" : status.state;
  if (!reviewId || (status.reviewId && status.reviewId !== reviewId)) return null;
  if (Platform.OS === "web") return <Card>
    <Text style={styles.title}>Location switch logging requires the mobile app</Text>
    <Text accessibilityRole="alert" style={styles.message}>
      This browser cannot detect your phone&apos;s Location Services switch. Open Zevvers on your Android phone or iPhone, start a job, then turn Location Services off to test the activity log.
    </Text>
    <Text style={styles.message}>Browser location permission controls access for this website. It does not report whether phone Location Services are on or off.</Text>
  </Card>;
  return <Card>
    <Text accessibilityLiveRegion="polite" style={styles.title}>Location Tracking: {stateLabel}</Text>
    <Text style={styles.message}>{unavailable ? health.servicesEnabled === false
      ? "Turn on Location Services in your phone settings to continue tracking."
      : "Allow location access in your phone settings to continue tracking." : status.state === "Sync Pending"
      ? "Your location updates are saved on this phone and will sync when connected." : status.message}</Text>
    {status.reviewId ? <>
      <Text accessibilityLiveRegion="polite" style={styles.message}>Current zone: {currentZone}</Text>
      {lowPowerMode ? <Text accessibilityLiveRegion="polite" style={styles.message}>Battery saving is on. Your phone may delay background GPS and syncing. Zevvers cannot change this setting or guarantee every zone crossing.</Text> : null}
      {stale ? <Text accessibilityLiveRegion="polite" style={styles.message}>GPS is stale. Your current zone is unverified; the last known zone is historical. iOS may delay updates, including in Low Power Mode. Open Zevvers and check Location Services. Missing movements cannot be reconstructed.</Text> : null}
      <Text style={styles.message}>Keep the app in the background during your shift. Swiping it away stops continuous GPS tracking.</Text>
      {status.foregroundTracking ? <Text style={styles.message}>{status.nativeTaskRunning ? "Live GPS updates while this screen is open; background tracking continues when locked." : "Foreground GPS is available while Zevvers is open. Enable background location to continue when the phone locks."}</Text> : null}
    </> : null}
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" onPress={() => {
        void Promise.all([restoreActiveTracking(true), reviewId ? checkLocationServiceHealth(reviewId) : Promise.resolve()])
          .catch(() => undefined);
      }} style={styles.button}>
        <Text style={styles.buttonText}>Retry Tracking</Text>
      </Pressable>
      {unavailable || status.state === "Permission Required" || status.state === "Location Unavailable" ?
        <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={styles.button}>
          <Text style={styles.buttonText}>Phone Settings</Text>
        </Pressable> : null}
    </View>
  </Card>;
}
const styles = StyleSheet.create({
  title: { color: colors.navy, fontSize: 14, fontWeight: "700" },
  message: { color: colors.muted, fontSize: 13, marginTop: 6, lineHeight: 19 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10 },
  button: { minHeight: 44, justifyContent: "center" },
  buttonText: { color: colors.blue, fontWeight: "700" },
});
