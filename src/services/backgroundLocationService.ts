import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";

import { supabase } from "../lib/supabase";
import type { TimesheetData } from "../types/timesheet";
import { getCurrentStaff, getMobileSessionToken } from "../utils/currentUser";
import { initialConfirmedZoneState, savedZoneEventKeys } from "../utils/zoneActivity";
import { ACTIVE_TRACKING_KEY, readTrackingContext, type ActiveTrackingContext } from "./activeTrackingContext";
import { assessRecordedWorkZone, assessWorkZone, distanceMetres, isPlausibleGPSMovement, isUsableGPS, MAX_OUTSIDE_EVENT_ACCURACY_M, validWorkZone, type GPSFix, type WorkZone, type ZoneAssessment } from "./gpsService";
import { readNativeTrackingCheckpoint, recordNativeTrackingCheckpoint } from "./nativeTrackingCheckpoint";
import { boundedLocationRequest } from "./gpsAuditService";
import { checkLocationServiceHealthFromBackground, flushLocationServiceHealth,
  startLocationServiceHealthMonitor, stopLocationServiceHealthMonitor } from "./locationServiceHealthService";
import { flushStaffZoneEvents, forgetCompletedZoneQueue, getSharedZoneQueue, pauseAllZoneQueues, refreshZoneQueue, subscribeZoneQueues, type ZoneQueueEntry } from "./zoneEventStore";

export const BACKGROUND_LOCATION_TASK = "zevvers-active-shift-location";
export type TrackingStatus = {
  state: "Active" | "Permission Required" | "Location Unavailable" | "Sync Pending" | "Stopped";
  message: string;
  reviewId: string | null;
  lastFixAt: number | null;
  nativeTaskRunning: boolean;
  nativeTaskStartedAt: number | null;
  nativeTaskStoppedAt: number | null;
  lastRejectedReading: ActiveTrackingContext["lastRejectedReading"] | null;
  lastUpload: ReturnType<ZoneQueueEntry["queue"]["getStatus"]>["lastUpload"];
  backgroundPermission: string | null;
  preciseLocation: boolean | null;
  lastAccuracyMetres: number | null;
  lastZoneState: "inside" | "outside" | "uncertain" | "unavailable" | null;
  lastConfirmedZoneState: "inside" | "outside" | null;
  pendingEvents: number;
  lastSyncedAt: number | null;
  checkedAt: number;
  trackingStartedAt: number | null;
  lastNativeCallback: ActiveTrackingContext["lastNativeCallback"] | null;
  foregroundTracking: boolean;
  foregroundPermission: string | null;
  lastForegroundCallbackAt: number | null;
  lastValidFixAt: number | null;
  lastLocation: GPSFix | null;
  lastDistanceMetres: number | null;
  lastSyncStatus: "Idle" | "Pending" | "Syncing" | "Synced" | "Blocked";
  lastSyncError: string | null;
  lastTrackingError: string | null;
  liveForegroundObservation: { fix: GPSFix; assessment: ZoneAssessment } | null;
};
let status: TrackingStatus = { state: "Stopped", message: "No active shift is being tracked.", reviewId: null, lastFixAt: null,
  nativeTaskRunning: false, nativeTaskStartedAt: null, nativeTaskStoppedAt: null, lastRejectedReading: null, lastUpload: null,
  backgroundPermission: null, preciseLocation: null, lastAccuracyMetres: null,
  lastZoneState: null, lastConfirmedZoneState: null, pendingEvents: 0, lastSyncedAt: null, checkedAt: 0,
  trackingStartedAt: null, lastNativeCallback: null, foregroundTracking: false, foregroundPermission: null,
  lastForegroundCallbackAt: null, lastValidFixAt: null, lastLocation: null, lastDistanceMetres: null,
  lastSyncStatus: "Idle", lastSyncError: null, lastTrackingError: null, liveForegroundObservation: null };
const listeners = new Set<() => void>();
let activeEntry: ZoneQueueEntry | null = null;
let operations: Promise<unknown> = Promise.resolve();
let invalidatingSession = false;
let stopRequested = false;
let foregroundWatcher: Location.LocationSubscription | null = null;
let foregroundGeneration = 0;
let foregroundStarting = false;
let foregroundWatchStartedAt = 0;
let lifecycleRevision = 0;

// Serialize local storage and lifecycle changes. Network synchronization runs
// outside this boundary so the next callback can become durable during a slow RPC.
function exclusive<T>(action: () => Promise<T>): Promise<T> {
  const next = operations.catch(() => undefined).then(action);
  operations = next;
  return next;
}
function update(next: Partial<TrackingStatus>) {
  if ((next.state === "Location Unavailable" || next.state === "Permission Required") && next.message) {
    next = { ...next, lastTrackingError: next.message };
  }
  status = { ...status, ...next, checkedAt: Date.now() };
  for (const listener of listeners) listener();
}
export const getTrackingStatus = () => status;
export function subscribeTrackingStatus(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
subscribeZoneQueues(() => {
  if (!invalidatingSession && /session expired|session changed/i.test(activeEntry?.error || "")) {
    invalidatingSession = true;
    void exclusive(async () => {
      await stopUnlocked();
      update({ state: "Permission Required", message: "Your session expired. Log in again to resume your active job." });
    }).catch(() => undefined).finally(() => { invalidatingSession = false; });
    return;
  }
  const queue = activeEntry?.queue.getStatus();
  if (queue) update({ pendingEvents: queue.pending, lastSyncedAt: queue.lastSyncedAt,
    lastSyncStatus: queue.blocked ? "Blocked" : queue.saving ? "Syncing" : queue.pending ? "Pending" : queue.lastSyncedAt ? "Synced" : "Idle",
    lastSyncError: activeEntry?.error ?? (queue.lastUpload?.outcome === "failure" ? "Supabase did not acknowledge the last zone upload." : null),
    lastUpload: queue.lastUpload,
    lastConfirmedZoneState: queue.observedConfirmed == null ? null : queue.observedConfirmed ? "inside" : "outside" });
  if (queue && (queue.pending || queue.blocked)) {
    if (status.state === "Active" || status.state === "Sync Pending") {
      update({ state: "Sync Pending", message: activeEntry?.error || "Location events are saved on this device and waiting to sync." });
    }
  } else if (status.state === "Sync Pending") {
    update({ state: "Active", message: "Background location is enabled for this shift." });
  }
});

const nativeSupported = () => Platform.OS !== "web" && Constants.appOwnership !== "expo";
async function loadContext() { return readTrackingContext(await AsyncStorage.getItem(ACTIVE_TRACKING_KEY)); }
async function restoreNativeCheckpoint() {
  try {
    const checkpoint = await readNativeTrackingCheckpoint();
    update({ nativeTaskStartedAt: checkpoint.startedAt, nativeTaskStoppedAt: checkpoint.stoppedAt });
  } catch {
    update({ lastTrackingError: "The saved native tracking checkpoint could not be read." });
  }
}
async function checkpointNative(state: "started" | "stopped") {
  try {
    const checkpoint = await recordNativeTrackingCheckpoint(state);
    update({ nativeTaskStartedAt: checkpoint.startedAt, nativeTaskStoppedAt: checkpoint.stoppedAt });
  } catch {
    // A diagnostic storage failure must not change ownership of native collection.
    update({ lastTrackingError: "Native tracking changed, but its diagnostic checkpoint could not be saved." });
  }
}
function restoreObservationStatus(context: ActiveTrackingContext) {
  const last = context.lastBackgroundObservation;
  update({ reviewId: context.reviewId, lastFixAt: last?.timestamp ?? null,
    lastAccuracyMetres: last?.accuracyMetres ?? null,
    lastZoneState: (context.lastNativeCallback?.receivedAt ?? 0) >= (context.lastForegroundCallbackAt ?? 0) ?
      context.lastNativeCallback?.latestAssessmentState ?? last?.state ?? null : last?.state ?? null,
    trackingStartedAt: context.startedAt, lastNativeCallback: context.lastNativeCallback ?? null,
    lastForegroundCallbackAt: context.lastForegroundCallbackAt ?? null,
    lastRejectedReading: context.lastRejectedReading ?? null,
    lastValidFixAt: context.lastValidFixAt ?? context.lastUsableFix?.timestamp ?? null,
    lastDistanceMetres: last?.distanceMetres ?? null,
    lastLocation: last?.latitude != null && last.longitude != null && last.accuracyMetres != null ? {
      latitude: last.latitude, longitude: last.longitude, accuracyMetres: last.accuracyMetres, timestamp: last.timestamp,
    } : null });
}
export function pauseForegroundTracking() {
  foregroundGeneration++;
  foregroundWatcher?.remove();
  foregroundWatcher = null;
  foregroundStarting = false;
  foregroundWatchStartedAt = 0;
  update({ foregroundTracking: false, liveForegroundObservation: null });
}
async function stopNative() {
  if (nativeSupported() && await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    await checkpointNative("stopped");
  }
  update({ nativeTaskRunning: false });
}
async function stopUnlocked() {
  lifecycleRevision++;
  // Drop context first, so a late native callback cannot queue another transition.
  let storageFailed = false;
  try { await AsyncStorage.removeItem(ACTIVE_TRACKING_KEY); } catch { storageFailed = true; }
  activeEntry = null;
  pauseForegroundTracking();
  await stopLocationServiceHealthMonitor(true).catch(() => { storageFailed = true; });
  await pauseAllZoneQueues();
  update({ state: "Stopped", reviewId: null, lastFixAt: null, lastAccuracyMetres: null, lastZoneState: null, lastConfirmedZoneState: null,
    pendingEvents: 0, lastSyncedAt: null, trackingStartedAt: null, lastNativeCallback: null,
    lastForegroundCallbackAt: null, lastValidFixAt: null, lastLocation: null, lastDistanceMetres: null,
    lastSyncStatus: "Idle", lastSyncError: null, lastTrackingError: null, lastUpload: null, lastRejectedReading: null,
    message: "Active-shift location tracking stopped." });
  await stopNative();
  if (storageFailed) throw new Error("Tracking stopped, but saved shift context could not be cleared. Reopen the app to retry cleanup.");
}
export function stopActiveTracking() {
  stopRequested = true;
  lifecycleRevision++;
  pauseForegroundTracking();
  // Stop collection promptly even if an earlier network operation is still pending.
  const healthStop = stopLocationServiceHealthMonitor(true).catch(() => undefined);
  const nativeStop = stopNative().catch(() => undefined);
  return exclusive(async () => { await Promise.all([nativeStop, healthStop]); await stopUnlocked(); });
}

export function stopTrackingForReview(reviewId: string) {
  return exclusive(async () => {
    if ((await loadContext())?.reviewId === reviewId) await stopUnlocked();
  });
}

async function startForegroundFallback() {
  if (stopRequested || AppState.currentState !== "active" || foregroundWatcher || foregroundStarting || !status.reviewId) return;
  const generation = foregroundGeneration;
  const reviewId = status.reviewId;
  foregroundStarting = true;
  foregroundWatchStartedAt = Date.now();
  try {
    const watcher = await boundedLocationRequest(Location.watchPositionAsync({
      accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 0, timeInterval: 2_000,
    }, location => {
      if (generation !== foregroundGeneration || stopRequested || AppState.currentState !== "active") return;
      void processTrackingLocations([location], "foreground", undefined, "active", reviewId).catch(() =>
        update({ lastTrackingError: "Unable to persist a foreground location update. Retry tracking." }));
    }, () => {
      if (generation === foregroundGeneration && !stopRequested) {
        pauseForegroundTracking();
        update({ lastTrackingError: "Foreground GPS stopped delivering locations. Check Location Services and retry tracking." });
        // Recheck the actual switch/permission immediately. A watcher error
        // alone is not proof of OFF, and a short observed outage must not wait
        // for the next interval tick before it becomes durable.
        void checkLocationServiceHealthFromBackground(reviewId).catch(() => {
          if (!stopRequested && status.reviewId === reviewId) update({ lastSyncError: "Location-service activity is waiting to sync." });
        });
      }
    }).then(watcher => {
      if (generation !== foregroundGeneration || stopRequested || AppState.currentState !== "active") {
        watcher.remove();
        return null;
      }
      return watcher;
    }), 8_000);
    if (!watcher) return;
    if (generation !== foregroundGeneration || stopRequested || AppState.currentState !== "active") watcher.remove();
    else { foregroundWatcher = watcher; update({ foregroundTracking: true }); }
  } catch {
    if (generation === foregroundGeneration) {
      // Invalidate setup too: a native subscription can arrive after the deadline.
      pauseForegroundTracking();
      update({ lastTrackingError: "Foreground GPS could not start. Location monitoring will retry while the app is open." });
    }
  } finally {
    if (generation === foregroundGeneration) foregroundStarting = false;
  }
}

function monitorShiftLocationHealth(reviewId: string) {
  startLocationServiceHealthMonitor(reviewId, available => {
    if (stopRequested || status.reviewId !== reviewId) return;
    if (!available) {
      pauseForegroundTracking();
      update({ state: "Location Unavailable", message: "Location is off or app permission is denied. Each detected outage is saved on this phone and queued for immediate sync." });
      return;
    }
    if (AppState.currentState !== "active" || foregroundStarting) return;
    const lastCallback = Math.max(foregroundWatchStartedAt, status.lastForegroundCallbackAt ?? 0);
    if (foregroundWatcher && Date.now() - lastCallback >= 30_000) pauseForegroundTracking();
    if (foregroundWatcher) return;
    // Recover without an app-state transition. Do not perform a server refresh
    // or reconfigure an already registered native task on each five-second poll.
    void exclusive(async () => {
      if (stopRequested || status.reviewId !== reviewId || AppState.currentState !== "active") return;
      const context = await loadContext();
      if (context?.reviewId !== reviewId) return;
      if (status.nativeTaskRunning) {
        await startForegroundFallback();
        update({ state: activeEntry?.queue.getStatus().pending ? "Sync Pending" : "Active",
          message: "Live foreground GPS and background shift tracking are enabled." });
      } else await startNative(false);
    }).catch(() => update({ lastTrackingError: "Location recovery will retry while the app is open." }));
  });
}

async function startNative(requestPermission: boolean) {
  if (stopRequested) return;
  // Permission prompts and a new continuous session must originate in the foreground.
  requestPermission = requestPermission && AppState.currentState === "active";
  if (!nativeSupported()) {
    update({ state: "Location Unavailable", message: "Locked-phone tracking requires an installed development or standalone app." });
    const permission = await Location.getForegroundPermissionsAsync();
    update({ foregroundPermission: permission.status ?? (permission.granted ? "granted" : "denied") });
    if (permission.granted) await startForegroundFallback();
    return;
  }
  if (!await Location.hasServicesEnabledAsync()) {
    pauseForegroundTracking();
    update({ state: "Location Unavailable", message: "Enable Location Services in phone settings." });
    return;
  }
  let foreground = await Location.getForegroundPermissionsAsync();
  if (!foreground.granted && requestPermission && foreground.canAskAgain) foreground = await Location.requestForegroundPermissionsAsync();
  let background = await Location.getBackgroundPermissionsAsync();
  if (foreground.granted && !background.granted && requestPermission && background.canAskAgain) {
    background = await Location.requestBackgroundPermissionsAsync();
  }
  update({ foregroundPermission: foreground.status ?? (foreground.granted ? "granted" : "denied"),
    backgroundPermission: background.status ?? (background.granted ? "granted" : "denied"),
    preciseLocation: foreground.granted && (Platform.OS === "ios" ? foreground.ios?.accuracy !== "reduced" : foreground.android?.accuracy !== "coarse") });
  if (!foreground.granted || !background.granted ||
      (Platform.OS === "ios" && foreground.ios?.accuracy === "reduced") ||
      (Platform.OS === "android" && foreground.android?.accuracy === "coarse")) {
    update({ state: "Permission Required", message: "Enable Always and Precise Location for Zevvers in phone settings, then tap Retry Tracking." });
    await stopNative();
    if (foreground.granted) await startForegroundFallback();
    else pauseForegroundTracking();
    return;
  }
  if (stopRequested) return;
  const registered = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  const registeredOptions = registered ? await TaskManager.getTaskOptionsAsync<Location.LocationTaskOptions>(BACKGROUND_LOCATION_TASK) : null;
  const needsOptionsUpdate = registeredOptions?.accuracy !== Location.Accuracy.Highest ||
    registeredOptions?.pausesUpdatesAutomatically !== false || registeredOptions?.distanceInterval !== 5 ||
    (Platform.OS === "ios" && (registeredOptions?.activityType !== Location.ActivityType.Fitness ||
      registeredOptions?.showsBackgroundLocationIndicator !== true));
  if (!registered || needsOptionsUpdate) {
    if (AppState.currentState !== "active") {
      if (!registered) {
        update({ nativeTaskRunning: false, state: "Location Unavailable",
          message: "Open Zevvers to start location tracking for your active shift." });
        return;
      }
      // Keep an existing background registration alive; update its options on resume.
    } else {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        // Request high precision for small zones. Fitness is an iOS
        // walking hint, not a promise of delivery or a Low Power Mode bypass.
        accuracy: Location.Accuracy.Highest,
        timeInterval: 10_000, // Android only; iOS does not promise a fixed cadence.
        distanceInterval: 5,
        ...(Platform.OS === "ios" ? { activityType: Location.ActivityType.Fitness } : {}),
        deferredUpdatesInterval: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: "Zevvers - Active Job",
          notificationBody: "Location is monitored during your active shift.",
          notificationColor: "#263875",
        },
      });
      await checkpointNative("started");
    }
  }
  if (stopRequested) { await stopNative(); return; }
  update({ nativeTaskRunning: true, state: activeEntry?.queue.getStatus().pending ? "Sync Pending" : "Active", message: "Background location is enabled for this shift." });
  // Foreground observations keep the screen live; native batches retain sole
  // ownership of the durable zone audit while native tracking is registered.
  await startForegroundFallback();
}

export function activateShiftTracking(data: TimesheetData, zone: WorkZone | null, verifiedStartFix?: GPSFix) {
  stopRequested = false;
  return exclusive(async () => {
    if (stopRequested) return;
    if ((await getCurrentStaff())?.id !== data.staff.id || !await getMobileSessionToken()) return;
    await restoreNativeCheckpoint();
    lifecycleRevision++;
    const review = data.review;
    if (!review.signInTime || review.signOutTime) {
      if ((await loadContext())?.reviewId === review.id) await stopUnlocked();
      return;
    }
    const previous = await loadContext().catch(() => null);
    if (previous && previous.reviewId !== review.id) await stopUnlocked();
    const startedAt = Date.parse(review.signInTime.includes("T") ? review.signInTime : review.scheduledDate + "T" + review.signInTime);
    const context: ActiveTrackingContext = {
      version: 1, staffId: data.staff.id, reviewId: review.id, projectId: review.projectId,
      occurrenceId: review.occurrenceId, startedAt, zone: validWorkZone(zone) ? zone : null,
      lastBackgroundObservation: previous?.reviewId === review.id ? previous.lastBackgroundObservation : undefined,
      lastUsableFix: previous?.reviewId === review.id ? previous.lastUsableFix : undefined,
      lastNativeCallback: previous?.reviewId === review.id ? previous.lastNativeCallback : undefined,
      lastValidFixAt: previous?.reviewId === review.id ? previous.lastValidFixAt : undefined,
      lastForegroundCallbackAt: previous?.reviewId === review.id ? previous.lastForegroundCallbackAt : undefined,
      lastRejectedReading: previous?.reviewId === review.id ? previous.lastRejectedReading : undefined,
    };
    readTrackingContext(JSON.stringify(context));
    await AsyncStorage.setItem(ACTIVE_TRACKING_KEY, JSON.stringify(context));
    restoreObservationStatus(context);
    monitorShiftLocationHealth(context.reviewId);
    // The start service supplies the real fix verified BEFORE its successful RPC.
    // This is historical baseline evidence, never a fabricated GPS callback/event.
    const initialState = initialConfirmedZoneState(data.activityLogs) ??
      (verifiedStartFix && assessWorkZone(zone, verifiedStartFix, verifiedStartFix.timestamp).state === "inside" ? true : null);
    activeEntry = await getSharedZoneQueue(context.staffId, review.id, initialState);
    activeEntry.retained = true;
    activeEntry.closed = false;
    // Persist the known sign-in baseline BEFORE enabling native callbacks.
    await activeEntry.queue.reconcile(initialState, new Set(savedZoneEventKeys(data.activityLogs)), activeEntry.retrySafe);
    if (!context.zone) {
      update({ state: "Location Unavailable", message: "The project has no valid work zone. Ask your supervisor to configure it." });
      await stopNative();
      return;
    }
    try { await startNative(true); }
    catch {
      update({ state: "Location Unavailable", message: "Background tracking could not start. Check permissions and retry tracking." });
      if (status.foregroundPermission === "granted") await startForegroundFallback();
    }
    return activeEntry;
  }).then(entry => syncTrackingEntry(entry));
}

async function syncTrackingEntry(entry: ZoneQueueEntry | null | undefined) {
  if (!entry || entry.closed || stopRequested || activeEntry !== entry) return;
  if (!entry.retrySafe) await refreshZoneQueue(entry);
  if (entry.closed || stopRequested || activeEntry !== entry) return;
  entry.queue.attach();
  // Native tasks await bounded network attempts, while later callbacks are free
  // to persist through exclusive(). Queue draining itself remains a single writer.
  await entry.queue.flush();
}

/** Native delivery works without a mounted screen or React state. */
export function processBackgroundLocations(
  locations: Location.LocationObject[],
  callbackErrorCode?: string,
  callbackAppState: string | null = AppState.currentState ?? null,
) {
  return processTrackingLocations(locations, "native", callbackErrorCode, callbackAppState);
}

export function processTrackingLocations(
  locations: Location.LocationObject[],
  source: "native" | "foreground",
  callbackErrorCode?: string,
  callbackAppState: string | null = AppState.currentState ?? null,
  expectedReviewId?: string,
) {
  const receivedAt = Date.now();
  let healthReviewId: string | null = null;
  return exclusive(async () => {
    if (stopRequested) return;
    const context = await loadContext();
    if (!context) { await stopNative(); return; }
    if (expectedReviewId && context.reviewId !== expectedReviewId) return;
    if (source === "foreground" && AppState.currentState !== "active") return;
    const staff = await getCurrentStaff();
    if (staff?.id !== context.staffId || !await getMobileSessionToken()) { await stopUnlocked(); return; }
    if (source === "foreground" && status.nativeTaskRunning) {
      // UI-only stream: never advance the native queue, movement baseline, or
      // native observation timestamp. A delayed exit/return batch must survive.
      context.lastForegroundCallbackAt = receivedAt;
      await AsyncStorage.setItem(ACTIVE_TRACKING_KEY, JSON.stringify(context));
      const location = locations.at(-1);
      if (location) {
        const fix: GPSFix = { latitude: location.coords.latitude, longitude: location.coords.longitude,
          accuracyMetres: location.coords.accuracy ?? Infinity, timestamp: location.timestamp };
        const assessment = assessWorkZone(context.zone, fix, receivedAt, context.lastUsableFix);
        if (assessment.state !== "unavailable" && fix.timestamp >= context.startedAt &&
            fix.timestamp >= (status.liveForegroundObservation?.fix.timestamp ?? 0)) {
          update({ liveForegroundObservation: { fix, assessment }, lastTrackingError: null });
        }
      }
      update({ lastForegroundCallbackAt: receivedAt });
      return;
    }
    if (source === "native") healthReviewId = context.reviewId;
    if (source === "native") context.lastNativeCallback = { receivedAt, locationCount: locations.length,
      appState: callbackAppState, errorCode: callbackErrorCode ?? null,
      latestAssessmentState: callbackErrorCode != null ? "unavailable" :
        context.lastNativeCallback?.latestAssessmentState === "unavailable" ? "unavailable" : context.lastBackgroundObservation?.state };
    else context.lastForegroundCallbackAt = receivedAt;
    // A receipt is different from GPS observation time, including errors/empty batches.
    // Persist it before processing so a later failure is still diagnosable after relaunch.
    await AsyncStorage.setItem(ACTIVE_TRACKING_KEY, JSON.stringify(context));
    restoreObservationStatus(context);
    if (callbackErrorCode != null) {
      update({ state: "Location Unavailable", message: "The phone reported a background-location error. Check Location Services." });
      return;
    }
    if (!validWorkZone(context.zone)) {
      update({ state: "Location Unavailable", message: "The active project needs a valid work zone." });
      return;
    }
    activeEntry = await getSharedZoneQueue(context.staffId, context.reviewId);
    activeEntry.retained = true;
    activeEntry.closed = false;
    restoreObservationStatus(context);
    const reject = (fix: GPSFix, reason: string) => {
      context.lastRejectedReading = { receivedAt, observationAt: Number.isFinite(fix.timestamp) ? fix.timestamp : null, reason };
      update({ lastRejectedReading: context.lastRejectedReading });
    };
    for (const location of [...locations].sort((a,b) => a.timestamp-b.timestamp)) {
      const fix: GPSFix = { latitude: location.coords.latitude, longitude: location.coords.longitude,
        accuracyMetres: location.coords.accuracy ?? Infinity, timestamp: location.timestamp };
      if (fix.timestamp > 0 && fix.timestamp < context.startedAt) {
        reject(fix, "Observation predates the active shift.");
        continue;
      }
      const assessment = assessRecordedWorkZone(context.zone, fix, context.startedAt, receivedAt, context.lastUsableFix);
      // Check historical samples against observation time, not upload/receipt time.
      // Keeping the last usable baseline prevents a rejected teleport poisoning the next fix.
      const plausible = isPlausibleGPSMovement(context.lastUsableFix, fix);
      const usableBaseline = fix.timestamp <= receivedAt + 5000 &&
        fix.timestamp > (context.lastUsableFix?.timestamp ?? 0) &&
        isUsableGPS(fix.latitude, fix.longitude, fix.accuracyMetres, fix.timestamp, fix.timestamp) && plausible;
      if (stopRequested) return;
      if (!Number.isFinite(fix.timestamp) || fix.timestamp <= 0 || fix.timestamp > receivedAt + 5000) {
        reject(fix, "Invalid or future GPS observation time.");
        // Reject a bad clock without inventing a GPS timestamp or retaining a current Inside claim.
        if (source === "native" && context.lastNativeCallback) context.lastNativeCallback.latestAssessmentState = "unavailable";
        update({ lastZoneState: "unavailable" });
        continue;
      }
      // Only a confirmed observation consumes the transition watermark. A newer
      // uncertain diagnostic must not swallow an older delayed native crossing.
      const lastObservedAt = activeEntry.queue.getStatus().lastObservedAt;
      if (lastObservedAt != null && fix.timestamp <= lastObservedAt) {
        reject(fix, "Repeated or out-of-order GPS observation.");
        continue;
      }
      if (assessment.state !== "inside" && assessment.state !== "outside") reject(fix, assessment.message);
      if (Number.isFinite(fix.timestamp) && fix.timestamp <= receivedAt + 5000 && fix.timestamp > (status.lastFixAt ?? 0)) {
        if (source === "native" && context.lastNativeCallback) context.lastNativeCallback.latestAssessmentState = assessment.state;
        const validCoordinates = Number.isFinite(fix.latitude) && Math.abs(fix.latitude) <= 90 &&
          Number.isFinite(fix.longitude) && Math.abs(fix.longitude) <= 180;
        if (validCoordinates && Number.isFinite(fix.accuracyMetres) && fix.accuracyMetres >= 0 &&
            fix.accuracyMetres <= MAX_OUTSIDE_EVENT_ACCURACY_M && assessment.state !== "unavailable" &&
            plausible) context.lastValidFixAt = fix.timestamp;
        context.lastBackgroundObservation = { timestamp: fix.timestamp,
          accuracyMetres: Number.isFinite(fix.accuracyMetres) && fix.accuracyMetres >= 0 ? fix.accuracyMetres : null,
          state: assessment.state, source,
          latitude: validCoordinates ? fix.latitude : null, longitude: validCoordinates ? fix.longitude : null,
          distanceMetres: validCoordinates && Number.isFinite(context.zone.latitude) && Number.isFinite(context.zone.longitude) ?
            distanceMetres(Number(context.zone.latitude), Number(context.zone.longitude), fix.latitude, fix.longitude) : null };
        update({ reviewId: context.reviewId, lastFixAt: fix.timestamp,
          lastAccuracyMetres: context.lastBackgroundObservation.accuracyMetres, lastZoneState: assessment.state });
      }
      // All decisions above compare with the previous baseline, never this fix.
      if (usableBaseline) context.lastUsableFix = fix;
      if (assessment.state !== "inside" && assessment.state !== "outside") continue;
      await activeEntry.queue.observe(assessment.state, fix);
    }
    if (stopRequested) return;
    await AsyncStorage.setItem(ACTIVE_TRACKING_KEY, JSON.stringify(context));
    // Observations are durable BEFORE any capability/network lookup, even offline.
    restoreObservationStatus(context);
    return activeEntry;
  }).then(async entry => {
    await Promise.all([
      syncTrackingEntry(entry),
      healthReviewId ? checkLocationServiceHealthFromBackground(healthReviewId).catch(() => {
        update({ lastSyncError: "Location-service activity is waiting to sync." });
      }) : undefined,
    ]);
  });
}

export function restoreActiveTracking(requestPermission = false) {
  return exclusive(async () => {
    try {
      await restoreNativeCheckpoint();
      const context = await loadContext();
      if (!context) { await stopNative(); return; }
      const staff = await getCurrentStaff();
      const token = await getMobileSessionToken();
      if (staff?.id !== context.staffId || !token) { await stopUnlocked(); return; }
      activeEntry = await getSharedZoneQueue(context.staffId, context.reviewId);
      activeEntry.retained = true;
      activeEntry.closed = false;
      restoreObservationStatus(context);
      monitorShiftLocationHealth(context.reviewId);
      const queue = activeEntry.queue.getStatus();
      update({ reviewId: context.reviewId, pendingEvents: queue.pending, lastSyncedAt: queue.lastSyncedAt,
        lastUpload: queue.lastUpload,
        lastSyncError: queue.lastUpload?.outcome === "failure" ? "Supabase did not acknowledge the last zone upload." : null,
        lastSyncStatus: queue.blocked ? "Blocked" : queue.pending ? "Pending" : queue.lastSyncedAt ? "Synced" : "Idle",
        lastConfirmedZoneState: queue.observedConfirmed == null ? null : queue.observedConfirmed ? "inside" : "outside" });
      if (!validWorkZone(context.zone)) {
        update({ state: "Location Unavailable", message: "Reopen the active job to reload its work zone." });
        await stopNative();
        return;
      }
      // A saved, locally authenticated shift can collect offline. Register native
      // GPS before any server request, then stop if validation confirms closure.
      try { await startNative(requestPermission); }
      catch {
        update({ state: "Location Unavailable", message: "Background tracking could not start. Check permissions and retry tracking." });
        if (status.foregroundPermission === "granted") await startForegroundFallback();
      }
      return { context, token, entry: activeEntry, revision: lifecycleRevision };
    } catch {
      await stopNative().catch(() => undefined);
      update({ state: "Location Unavailable", message: "Unable to restore background tracking. Reopen the active job or tap Retry Tracking." });
    }
  }).then(async prepared => {
    if (!prepared || stopRequested || prepared.entry.closed) return;
    const { context, token, entry, revision } = prepared;
    const { data, error } = await boundedLocationRequest(supabase.rpc("mobile_refresh_timesheet", { p_token: token, p_review_id: context.reviewId }), 8000)
      .catch(() => ({ data: null, error: { message: "Network unavailable", code: "" } }));
    const authorized = await exclusive(async () => {
      if (stopRequested || lifecycleRevision !== revision || entry.closed || activeEntry !== entry ||
          (await loadContext())?.reviewId !== context.reviewId) return false;
      if ((error && /^(P0001|42501|PGRST301)$/.test(error.code || "")) || (!error && data?.success === false) ||
          /invalid or expired mobile session|cannot.*timesheet|not.*authorized/i.test(error?.message || data?.message || "")) {
        await stopUnlocked();
        update({ state: "Permission Required", message: "Your shift session expired. Log in again to resume tracking." });
        return false;
      }
      if (!error && data?.success === true && data.data?.review?.signOutTime) { await stopUnlocked(); return false; }
      if (!error && data?.success === true && data.data?.review?.id !== context.reviewId) { await stopUnlocked(); return false; }
      return true;
    });
    if (authorized) {
      await refreshZoneQueue(entry);
      await syncTrackingEntry(entry);
    }
  });
}

export function retryPendingLocationEvents() {
  return (async () => {
    const staff = await getCurrentStaff();
    if (staff && await getMobileSessionToken()) await flushStaffZoneEvents(staff.id);
  })();
}

export function finishTrackedShift<T>(reviewId: string, finish: () => Promise<T>): Promise<T> {
  return exclusive(async () => {
    const context = await loadContext();
    if (context?.reviewId === reviewId) {
      const entry = await getSharedZoneQueue(context.staffId, reviewId);
      await refreshZoneQueue(entry);
      entry.queue.attach();
      await entry.queue.flush();
      if (entry.queue.getStatus().pending) throw new Error("Location events are still waiting to sync. Check your connection and retry signing out.");
      await flushLocationServiceHealth(reviewId);
    }
    const result = await finish();
    if (context?.reviewId === reviewId) {
      await stopUnlocked().catch(() => update({ state: "Stopped", reviewId: null, message: "Shift finished. Location tracking stopped." }));
      await forgetCompletedZoneQueue(context.staffId, reviewId).catch(() => undefined);
    }
    return result;
  });
}

if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(BACKGROUND_LOCATION_TASK, async ({ data, error, executionInfo }) => {
    try {
      await processBackgroundLocations(data?.locations ?? [], error ? String(error.code ?? "unknown").slice(0, 64) : undefined,
        executionInfo?.appState ?? AppState.currentState);
    }
    catch { update({ state: "Sync Pending", lastTrackingError: "Unable to persist or process a native location update. Retry tracking.",
      message: "Unable to process a location update. Reopen your active job to recover tracking." }); }
  });
}

export const startBackgroundGPS = () => restoreActiveTracking(true);
export const stopBackgroundGPS = stopActiveTracking;
export const startBackgroundTracking = startBackgroundGPS;
export const stopBackgroundTracking = stopActiveTracking;
export async function checkBackgroundGPS() {
  return { taskManagerSupported: await TaskManager.isAvailableAsync(), appState: AppState.currentState,
    foregroundPermission: (await Location.getForegroundPermissionsAsync()).status,
    backgroundPermission: (await Location.getBackgroundPermissionsAsync()).status };
}
