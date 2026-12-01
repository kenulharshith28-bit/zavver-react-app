import * as Location from "expo-location";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BreakGPS, BreakLocation } from "../types/breakLocation";
import { getCurrentStaff } from "../utils/currentUser";
import { ACTIVE_TRACKING_KEY, readTrackingContext } from "./activeTrackingContext";
import {
  assessWorkZone,
  MAX_FIX_AGE_MS,
  validWorkZone,
  type GPSFix,
  type WorkZone,
} from "./gpsService";
import { getTrackingStatus } from "./backgroundLocationService";

export type { BreakGPS } from "../types/breakLocation";

export const BREAK_FIX_MAX_AGE_MS = 20_000;
export const BREAK_LOCATION_TIMEOUT_MS = 15_000;
export const BREAK_START_LOCATION_TIMEOUT_MS = 8_000;
export const BREAK_MAX_ACCURACY_METRES = 50;

async function bounded<T>(request: () => Promise<T>, deadline: number): Promise<T> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) throw new Error("GPS capture timed out.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("GPS capture timed out.")), remainingMs);
    })]);
  } finally { clearTimeout(timer); }
}

const unavailableGPS = (): BreakGPS => ({
  latitude: null,
  longitude: null,
  accuracyMetres: null,
  observedAt: null,
});

const unavailable = (): BreakLocation => ({
  ...unavailableGPS(),
  insideZone: null,
  status: "unavailable",
});

function recentPosition(fix: GPSFix, maxAge: number, now = Date.now()) {
  return (
    Number.isFinite(fix.latitude) &&
    Math.abs(fix.latitude) <= 90 &&
    Number.isFinite(fix.longitude) &&
    Math.abs(fix.longitude) <= 180 &&
    Number.isFinite(fix.timestamp) &&
    fix.timestamp > 0 &&
    fix.timestamp <= now + 5000 &&
    now - fix.timestamp <= maxAge
  );
}

function observationTime(timestamp: number): string {
  // Preserve the existing fractional GPS milliseconds in the persisted audit.
  const whole = Math.floor(timestamp);
  const micros = Math.round((timestamp - whole) * 1000);
  const iso = new Date(whole + (micros === 1000 ? 1 : 0)).toISOString();
  return micros > 0 && micros < 1000 ? iso.replace(/Z$/, `${String(micros).padStart(3, "0")}Z`) : iso;
}

function gpsFromFix(fix: GPSFix, maxAge = BREAK_FIX_MAX_AGE_MS): BreakGPS {
  if (
    !recentPosition(fix, maxAge) ||
    !Number.isFinite(fix.accuracyMetres) ||
    fix.accuracyMetres < 0 ||
    fix.accuracyMetres > BREAK_MAX_ACCURACY_METRES
  ) {
    return unavailableGPS();
  }

  return {
    latitude: fix.latitude,
    longitude: fix.longitude,
    accuracyMetres: fix.accuracyMetres,
    observedAt: observationTime(fix.timestamp),
  };
}

function fixFromLocation(location: Location.LocationObject): GPSFix {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracyMetres: location.coords.accuracy ?? Number.POSITIVE_INFINITY,
    timestamp: location.timestamp,
  };
}

function assessBreakGPS(zone: WorkZone | null, gps: BreakGPS): BreakLocation {
  if (
    gps.latitude === null ||
    gps.longitude === null ||
    gps.accuracyMetres === null ||
    gps.observedAt === null
  ) {
    return unavailable();
  }

  const assessment = assessWorkZone(zone, {
    latitude: gps.latitude,
    longitude: gps.longitude,
    accuracyMetres: gps.accuracyMetres,
    timestamp: Date.parse(gps.observedAt.replace(/(\.\d{3})\d+Z$/, "$1Z")),
  });

  return {
    ...gps,
    status: assessment.state,
    insideZone:
      assessment.state === "inside"
        ? true
        : assessment.state === "outside"
          ? false
          : null,
  };
}

async function locationReady(deadline: number) {
  const permission = await bounded(() => Location.getForegroundPermissionsAsync(), deadline);
  if (!permission.granted) return false;
  return bounded(() => Location.hasServicesEnabledAsync(), deadline);
}

/**
 * Prefer the GPS fix already being collected by the active-shift tracker.
 * This avoids starting a second CoreLocation request on iOS when we already
 * have a recent, accurate observation. Retain coarse readings too so they can
 * prevent an older cached Inside observation from authorizing End Break.
 */
async function trackedFix(reviewId?: string): Promise<GPSFix | null> {
  if (!reviewId) return null;
  const tracking = getTrackingStatus();
  const live = tracking.liveForegroundObservation?.fix;
  const current = live && live.timestamp >= (tracking.lastLocation?.timestamp ?? 0) ? live : tracking.lastLocation;
  if (tracking.reviewId === reviewId && current &&
      recentPosition(current, BREAK_FIX_MAX_AGE_MS)) {
    return current;
  }
  try {
    const [raw, staff] = await Promise.all([
      AsyncStorage.getItem(ACTIVE_TRACKING_KEY), getCurrentStaff(),
    ]);
    const context = readTrackingContext(raw);
    if (context?.reviewId !== reviewId || context.staffId !== staff?.id) return null;
    const last = context.lastBackgroundObservation;
    // A newer coarse observation must still supersede an older trusted Inside fix.
    const fix = last && last.timestamp >= (context.lastUsableFix?.timestamp ?? 0)
      ? { latitude: last.latitude ?? NaN, longitude: last.longitude ?? NaN,
        accuracyMetres: last.accuracyMetres ?? Infinity, timestamp: last.timestamp }
      : context.lastUsableFix;
    return fix && recentPosition(fix, BREAK_FIX_MAX_AGE_MS) ? fix : null;
  } catch {
    return null;
  }
}

async function lastKnownFix(): Promise<GPSFix | null> {
  const location = await Location.getLastKnownPositionAsync({
    maxAge: BREAK_FIX_MAX_AGE_MS,
    requiredAccuracy: BREAK_MAX_ACCURACY_METRES,
  }).catch(() => null);

  if (!location) return null;
  const fix = fixFromLocation(location);
  return gpsFromFix(fix).latitude !== null ? fix : null;
}

/**
 * iOS-friendly one-shot GPS acquisition.
 * watchPositionAsync gives us a removable subscription, unlike a timed-out
 * getCurrentPositionAsync call which can remain pending inside CoreLocation.
 */
function waitForFreshFix(
  accept: (fix: GPSFix) => boolean,
  timeoutMs = BREAK_LOCATION_TIMEOUT_MS,
): Promise<GPSFix> {
  if (timeoutMs <= 0) return Promise.reject(new Error("GPS capture timed out."));
  return new Promise<GPSFix>((resolve, reject) => {
    let subscription: Location.LocationSubscription | null = null;
    let settled = false;
    let lastFix: GPSFix | null = null;

    const cleanup = () => {
      subscription?.remove();
      subscription = null;
    };

    const finishResolve = (fix: GPSFix) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(fix);
    };

    const finishReject = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(error);
    };

    const timer = setTimeout(() => {
      const suffix = lastFix
        ? ` Last GPS accuracy was +/-${Math.round(lastFix.accuracyMetres)}m.`
        : "";
      finishReject(new Error(`GPS capture timed out.${suffix}`));
    }, timeoutMs);

    void Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        mayShowUserSettingsDialog: true,
        timeInterval: 1000,
        distanceInterval: 0,
      },
      (location) => {
        if (settled) return;
        const fix = fixFromLocation(location);
        lastFix = fix;
        if (accept(fix)) finishResolve(fix);
      },
      (message) => finishReject(new Error(message || "GPS tracking failed.")),
    )
      .then((value) => {
        subscription = value;
        // The callback may have resolved before Expo returned the subscription.
        if (settled) cleanup();
      })
      .catch((error) =>
        finishReject(
          error instanceof Error ? error : new Error("Unable to start GPS tracking."),
        ),
      );
  });
}

/** Best-effort GPS for Break Start. Break Start itself remains usable offline/uncertain. */
export async function getBreakGPS(reviewId?: string): Promise<BreakGPS> {
  const deadline = Date.now() + BREAK_START_LOCATION_TIMEOUT_MS;
  try {
    if (!(await locationReady(deadline))) return unavailableGPS();

    const active = await bounded(() => trackedFix(reviewId), deadline);
    if (active && gpsFromFix(active).latitude !== null) return gpsFromFix(active);

    const cached = await bounded(lastKnownFix, deadline);
    if (cached) return gpsFromFix(cached);

    const fresh = await waitForFreshFix(
      (fix) => gpsFromFix(fix, MAX_FIX_AGE_MS).latitude !== null,
      deadline - Date.now(),
    );
    return gpsFromFix(fresh, MAX_FIX_AGE_MS);
  } catch {
    return unavailableGPS();
  }
}

export async function captureBreakLocation(reviewId: string, zone: WorkZone | null): Promise<BreakLocation> {
  return assessBreakGPS(zone, await getBreakGPS(reviewId));
}

/**
 * Resume/end-break remains geofence protected, but uses the active tracker and
 * then a temporary cancellable watcher instead of a 5-second uncancellable call.
 */
export async function captureVerifiedBreakEndLocation(
  reviewId: string,
  zone: WorkZone | null,
): Promise<BreakLocation> {
  const deadline = Date.now() + BREAK_LOCATION_TIMEOUT_MS;
  if (!validWorkZone(zone)) {
    throw new Error("The project work zone is unavailable. Reopen the job and retry.");
  }

  if (!(await locationReady(deadline))) {
    throw new Error("Location Services are off or permission is unavailable. Enable Location and retry.");
  }

  const active = await bounded(() => trackedFix(reviewId), deadline);
  if (active) {
    const result = assessBreakGPS(zone, gpsFromFix(active));
    if (result.status === "inside") return result;
  }
  const cached = await bounded(lastKnownFix, deadline);
  // A newer Outside/uncertain observation must supersede an older Inside fix.
  let latest = active && (!cached || active.timestamp >= cached.timestamp) ? active : cached;
  const assessment: { current: BreakLocation | null } = {
    current: latest ? assessBreakGPS(zone, gpsFromFix(latest)) : null,
  };
  if (assessment.current?.status === "inside") return assessment.current;

  try {
    const fresh = await waitForFreshFix((fix) => {
      if (latest && fix.timestamp < latest.timestamp) return false;
      latest = fix;
      const gps = gpsFromFix(fix, MAX_FIX_AGE_MS);
      assessment.current = assessBreakGPS(zone, gps);
      return assessment.current.status === "inside";
    }, deadline - Date.now());

    const result = assessBreakGPS(zone, gpsFromFix(fresh, MAX_FIX_AGE_MS));
    if (result.status === "inside") return result;
  } catch (error) {
    if (assessment.current?.status === "outside") {
      throw new Error("You are outside the permitted project zone. Return to the site to end your break.");
    }
    if (assessment.current?.status === "uncertain") {
      throw new Error("GPS accuracy is still uncertain. Keep the app open for a few seconds and retry.");
    }
    throw error;
  }

  throw new Error("A fresh GPS reading inside the project zone is required to end your break.");
}

export function breakLocationRpcFields(location: BreakLocation | null) {
  return {
    p_latitude: location?.latitude ?? null,
    p_longitude: location?.longitude ?? null,
    p_gps_accuracy_metres: location?.accuracyMetres ?? null,
    p_gps_observed_at: location?.observedAt ?? null,
    p_inside_zone: location?.insideZone ?? null,
  };
}
