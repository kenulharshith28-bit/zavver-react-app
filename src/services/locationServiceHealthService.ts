import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { AppState, Platform, type NativeEventSubscription } from "react-native";

import { supabase } from "../lib/supabase";
import { getCurrentStaff, getMobileSessionToken } from "../utils/currentUser";
import { ACTIVE_TRACKING_KEY, readTrackingContext } from "./activeTrackingContext";
import { boundedLocationRequest } from "./gpsAuditService";
import { publishLocationServiceEvent } from "./locationServiceEvents";

export { subscribeLocationServiceEvents } from "./locationServiceEvents";

const STORAGE_KEY = "zevvers_location_service_outage_v1";
const CHECK_INTERVAL_MS = 5_000;

export type LocationServiceHealthStatus = {
  reviewId: string | null;
  checkedAt: number | null;
  servicesEnabled: boolean | null;
  permissionGranted: boolean | null;
  available: boolean | null;
  offSince: number | null;
  pendingEvents: number;
  syncState: "idle" | "pending" | "saved" | "error";
  error: string | null;
  lastSavedEvent: "location_off" | "location_restored" | null;
};
const emptyStatus: LocationServiceHealthStatus = {
  reviewId: null, checkedAt: null, servicesEnabled: null, permissionGranted: null,
  available: null, offSince: null, pendingEvents: 0, syncState: "idle", error: null, lastSavedEvent: null,
};
let healthStatus = emptyStatus;
const statusListeners = new Set<() => void>();
export const getLocationServiceHealthStatus = () => healthStatus;
export function subscribeLocationServiceHealthStatus(listener: () => void) {
  statusListeners.add(listener);
  return () => { statusListeners.delete(listener); };
}
function updateHealthStatus(next: Partial<LocationServiceHealthStatus>) {
  healthStatus = { ...healthStatus, ...next };
  for (const listener of statusListeners) {
    try { listener(); } catch { /* A screen must not interrupt recording. */ }
  }
}

type Outage = {
  outageId: string;
  offSince: number;
  offLoggedAt: number | null;
  restoredAt: number | null;
  reason?: "services_off" | "permission_denied";
};
type OutageState = { version: 1; reviewId: string; staffId: string; outages: Outage[] };

let monitoredReviewId: string | null = null;
let revision = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let subscription: NativeEventSubscription | null = null;
let androidFocusSubscription: NativeEventSubscription | null = null;
let androidBlurSubscription: NativeEventSubscription | null = null;
let delayedCheck: ReturnType<typeof setTimeout> | null = null;
let lastObserved: { reviewId: string; enabled: boolean | null } | null = null;
let webNoticeShown = false;
let checks: Promise<unknown> = Promise.resolve();
let availabilityListener: ((available: boolean) => void) | undefined;
let mutations: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<void>>();

function unsupportedWebPreview() {
  if (Platform.OS !== "web") return false;
  if (!webNoticeShown) {
    console.warn("[LOCATION SERVICES] Phone Location Services OFF/ON detection is unavailable in a web browser. Test with the Android or iOS app.");
    webNoticeShown = true;
  }
  return true;
}

async function readLocationServicesEnabled(): Promise<boolean | null> {
  try {
    const provider = await boundedLocationRequest(Location.getProviderStatusAsync(), 3_000);
    if (typeof provider.locationServicesEnabled === "boolean") return provider.locationServicesEnabled;
  } catch { /* Fall back when provider status is unavailable. */ }
  try {
    const enabled = await boundedLocationRequest(Location.hasServicesEnabledAsync(), 3_000);
    if (typeof enabled === "boolean") return enabled;
  } catch { /* An unavailable reading does not prove services are OFF. */ }
  console.warn("[LOCATION SERVICES] Unable to read provider status");
  return null;
}

function logRPCFailure(error: unknown, reviewId: string, eventType: string, token: string, publishStatus: boolean) {
  const value = error && typeof error === "object" ? error as { code?: unknown; message?: unknown } : {};
  let message = typeof value.message === "string" ? value.message : "Location-service request failed.";
  for (const secret of [token, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY]) {
    if (secret) message = message.split(secret).join("[REDACTED]");
  }
  const code = typeof value.code === "string" && /^[A-Z0-9_]{1,32}$/i.test(value.code) ? value.code : undefined;
  console.error("[LOCATION SERVICES] RPC failed", { code, message, eventType, reviewId });
  if (publishStatus) updateHealthStatus({ syncState: "error", error: code === "PGRST202" || code === "42883" ?
    "The server location-audit function is unavailable. Activity is saved on this phone for retry." :
    `Location audit could not sync${code ? ` (${code})` : ""}. Check the connection and mobile session; the event remains saved on this phone.` });
}

function mutate(action: () => Promise<void>) {
  const next = mutations.catch(() => undefined).then(action);
  mutations = next;
  return next;
}

async function readState(reviewId: string, staffId: string): Promise<OutageState> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  const empty: OutageState = { version: 1, reviewId, staffId, outages: [] };
  if (!raw) return empty;
  const value = JSON.parse(raw);
  if (value.reviewId !== reviewId || (value.staffId && value.staffId !== staffId)) return empty;
  // Accept the original supplied service's single-outage format too.
  const rawOutages = value.outages ?? [{ ...value, restoredAt: null }];
  const outages = Array.isArray(rawOutages) ? rawOutages.map(item => item && ({
    outageId: item.outageId, offSince: item.offSince,
    offLoggedAt: item.offLoggedAt, restoredAt: item.restoredAt,
    reason: item.reason === "permission_denied" ? "permission_denied" : "services_off",
  })) : rawOutages;
  if (value.version !== 1 || !Array.isArray(outages) || outages.some(item =>
    !item || typeof item.outageId !== "string" || !item.outageId ||
    !Number.isFinite(item.offSince) || item.offSince <= 0 ||
    !(item.offLoggedAt === null || (Number.isFinite(item.offLoggedAt) && item.offLoggedAt > 0)) ||
    !(item.restoredAt === null || (Number.isFinite(item.restoredAt) && item.restoredAt >= item.offSince)))) {
    throw new Error("Saved location-service activity could not be read.");
  }
  return { version: 1, reviewId, staffId, outages };
}

async function runCheck(reviewId: string, epoch: number, requireMonitor: boolean) {
  // Expo's web implementation checks only whether navigator.geolocation exists.
  // It cannot supply evidence of the device-wide Location Services switch.
  if (unsupportedWebPreview()) return;
  const live = () => revision === epoch && (!requireMonitor || monitoredReviewId === reviewId);
  const owner = async () => {
    if (!live()) return null;
    const context = readTrackingContext(await AsyncStorage.getItem(ACTIVE_TRACKING_KEY));
    const staff = await getCurrentStaff();
    const token = await getMobileSessionToken();
    return live() && context?.reviewId === reviewId && context.staffId === staff?.id && token
      ? { staffId: context.staffId, token } : null;
  };
  const current = await owner();
  if (!current) {
    if (live()) updateHealthStatus({ reviewId, error: "Location monitoring is waiting for an active shift and valid mobile session.", syncState: "error" });
    return;
  }
  const servicesEnabled = await readLocationServicesEnabled();
  let permissionGranted: boolean | null = null;
  try {
    permissionGranted = (await boundedLocationRequest(Location.getForegroundPermissionsAsync(), 3_000)).granted;
  } catch { /* An unreadable permission is not evidence of a disabled switch. */ }
  if (!live()) return;
  const available = servicesEnabled === false || permissionGranted === false ? false :
    servicesEnabled === true && permissionGranted === true ? true : null;
  updateHealthStatus({ reviewId, checkedAt: Date.now(), servicesEnabled, permissionGranted, available });
  if (available !== null && monitoredReviewId === reviewId) {
    try { availabilityListener?.(available); } catch { /* GPS recovery cannot block the audit. */ }
  }
  if (lastObserved?.reviewId !== reviewId || lastObserved.enabled !== servicesEnabled) {
    console.log("[LOCATION SERVICES] Provider state changed", { reviewId, enabled: servicesEnabled, appState: AppState.currentState });
    lastObserved = { reviewId, enabled: servicesEnabled };
  }
  const state = await readState(reviewId, current.staffId);
  if (!live()) return;
  const now = Date.now();
  const publishState = () => {
    if (!live()) return;
    const active = state.outages.find(item => item.restoredAt === null);
    const pendingEvents = state.outages.reduce((count, item) =>
      count + Number(item.offLoggedAt === null) + Number(item.restoredAt !== null), 0);
    const lastSavedEvent = healthStatus.lastSavedEvent ??
      (state.outages.some(item => item.offLoggedAt !== null) ? "location_off" : null);
    updateHealthStatus({ reviewId, offSince: active?.offSince ?? null, pendingEvents,
      syncState: pendingEvents ? "pending" : lastSavedEvent ? "saved" : "idle", lastSavedEvent, error: null });
  };
  const save = () => mutate(async () => {
    if (!live()) return;
    if (state.outages.length) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    else await AsyncStorage.removeItem(STORAGE_KEY);
    publishState();
  });
  const active = state.outages.find(item => item.restoredAt === null);
  let detectedOff = false;
  if (available === false) {
    if (!active) {
      state.outages.push({ outageId: `${reviewId}:${now}`, offSince: now, offLoggedAt: null, restoredAt: null,
        reason: servicesEnabled === false ? "services_off" : "permission_denied" });
      detectedOff = true;
    }
  } else if (available === true && active) {
    active.restoredAt = Math.max(active.offSince, now);
  }
  if (!state.outages.length) { publishState(); return; }
  await save(); // Record observations before any network attempt.
  if (!live()) return;
  if (detectedOff) console.log("[LOCATION SERVICES] OFF detected; activity queued", { reviewId, offSince: new Date(now).toISOString() });

  const log = async (outage: Outage, eventType: "location_off" | "location_restored", note: string) => {
    const authorized = await owner();
    if (!authorized || authorized.staffId !== state.staffId) return false;
    const keyType = eventType === "location_off" ? "off" : "restored";
    const { data, error } = await boundedLocationRequest(supabase.rpc("mobile_log_location_service_event", {
      p_token: authorized.token, p_review_id: reviewId, p_event_type: eventType,
      p_event_key: `location:${keyType}:${outage.outageId}`, p_note: note,
    }), 8_000).catch(error => {
      logRPCFailure(error, reviewId, eventType, authorized.token, live());
      throw new Error("Location-service activity is waiting to sync. Check your connection and session.");
    });
    if (error || data?.success !== true || typeof data?.log_id !== "string" || !data.log_id ||
        (data.event_type != null && data.event_type !== eventType)) {
      logRPCFailure(error ?? { code: "INVALID_RESPONSE", message: "Supabase did not confirm the location-service activity log." }, reviewId, eventType, authorized.token, live());
      throw new Error("Location-service activity is waiting to sync. Check your connection and session.");
    }
    console.log("[LOCATION SERVICES] RPC saved", { eventType, reviewId, logId: data.log_id });
    if (!live()) return false;
    updateHealthStatus({ lastSavedEvent: eventType, error: null });
    publishLocationServiceEvent(reviewId);
    return true;
  };

  for (const outage of [...state.outages]) {
    if (!live()) return;
    const duration = Math.max(0, (outage.restoredAt ?? now) - outage.offSince);
    if (outage.offLoggedAt === null) {
      const cause = outage.reason === "permission_denied" ? "Zevvers location permission was denied" : "Phone Location Services detected OFF";
      const note = `${cause} at ${new Date(outage.offSince).toISOString()}.`;
      if (!await log(outage, "location_off", note)) return;
      outage.offLoggedAt = now;
      await save();
    }
    if (outage.restoredAt !== null) {
      if (!await log(outage, "location_restored",
        `Location access restored at ${new Date(outage.restoredAt).toISOString()}, approximately ${Math.floor(duration / 1000)} seconds after the first unavailable reading.`)) return;
      state.outages = state.outages.filter(item => item !== outage);
      await save();
    }
  }
}

function check(reviewId: string, requireMonitor: boolean): Promise<void> {
  if (!reviewId || (requireMonitor && monitoredReviewId !== reviewId)) return Promise.resolve();
  const epoch = revision, key = `${epoch}:${reviewId}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const next = checks.catch(() => undefined).then(() => runCheck(reviewId, epoch, requireMonitor))
    .catch(error => {
      if (revision === epoch) updateHealthStatus({ reviewId, syncState: "error",
        error: healthStatus.error ?? "Location monitoring or its saved activity could not sync. Check your connection and mobile session, then retry." });
      throw error;
    })
    .finally(() => { inFlight.delete(key); });
  checks = next;
  inFlight.set(key, next);
  return next;
}

export const checkLocationServiceHealth = (reviewId: string) => check(reviewId, true);
/** Await this in a native task so its persistence/upload can finish before suspension. */
export const checkLocationServiceHealthFromBackground = (reviewId: string) => check(reviewId, false);
/** Completion must not discard a detected event that is still waiting for upload. */
export async function flushLocationServiceHealth(reviewId: string) {
  if (unsupportedWebPreview()) return;
  await check(reviewId, false);
  const context = readTrackingContext(await AsyncStorage.getItem(ACTIVE_TRACKING_KEY));
  if (context?.reviewId !== reviewId) return;
  const state = await readState(reviewId, context.staffId);
  if (state.outages.some(item => item.restoredAt !== null || item.offLoggedAt === null)) {
    throw new Error("Location-service activity is waiting to sync. Check your connection and retry signing out.");
  }
}

function poll() {
  if (monitoredReviewId) void checkLocationServiceHealth(monitoredReviewId).catch(() => {
    console.warn("[LOCATION SERVICES] Health check could not finish; retrying the same saved activity.");
  });
}
function recheckSoon() {
  const reviewId = monitoredReviewId, epoch = revision;
  if (!reviewId) return;
  poll();
  if (delayedCheck) clearTimeout(delayedCheck);
  delayedCheck = setTimeout(() => {
    delayedCheck = null;
    if (monitoredReviewId === reviewId && revision === epoch) poll();
  }, 1_500);
}

export function startLocationServiceHealthMonitor(reviewId: string, onAvailabilityChecked?: (available: boolean) => void) {
  if (!reviewId) return;
  if (unsupportedWebPreview()) return;
  if (monitoredReviewId !== reviewId) {
    revision++;
    lastObserved = null;
    if (delayedCheck) clearTimeout(delayedCheck);
    delayedCheck = null;
    healthStatus = { ...emptyStatus, reviewId };
    availabilityListener = undefined;
  }
  if (onAvailabilityChecked) availabilityListener = onAvailabilityChecked;
  monitoredReviewId = reviewId;
  if (!subscription) subscription = AppState.addEventListener("change", recheckSoon);
  if (Platform.OS === "android") {
    if (!androidFocusSubscription) androidFocusSubscription = AppState.addEventListener("focus", recheckSoon);
    if (!androidBlurSubscription) androidBlurSubscription = AppState.addEventListener("blur", recheckSoon);
  }
  // AppState can be background/inactive in Settings or the notification drawer.
  // Keep checking whenever JS executes; the OS can still suspend the process.
  if (!timer) timer = setInterval(poll, CHECK_INTERVAL_MS);
  console.log("[LOCATION SERVICES] health monitor started", { reviewId });
  poll();
}

export async function stopLocationServiceHealthMonitor(clearSavedState = true) {
  const reviewId = monitoredReviewId;
  revision++;
  monitoredReviewId = null;
  if (timer) clearInterval(timer);
  timer = null;
  if (delayedCheck) clearTimeout(delayedCheck);
  delayedCheck = null;
  subscription?.remove();
  subscription = null;
  androidFocusSubscription?.remove();
  androidFocusSubscription = null;
  androidBlurSubscription?.remove();
  androidBlurSubscription = null;
  lastObserved = null;
  availabilityListener = undefined;
  updateHealthStatus(emptyStatus);
  // Do not await an in-flight network call. Serializing only local writes ensures
  // a late acknowledgment cannot restore an outage after stop/logout cleared it.
  if (clearSavedState) await mutate(() => AsyncStorage.removeItem(STORAGE_KEY));
  if (reviewId) console.log("[LOCATION SERVICES] health monitor stopped", { reviewId });
}
