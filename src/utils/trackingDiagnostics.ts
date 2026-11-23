import type { TrackingStatus } from "../services/backgroundLocationService";
import { MAX_FIX_AGE_MS } from "../services/gpsService";
import { getCurrentZoneState } from "./gpsFreshness";

const time = (value: number | null | undefined) => value != null && Number.isFinite(value) ? new Date(value).toLocaleString() : "Not received";
export const TRACKING_CLIENT_REVISION = "backend-diagnostics-20261112";

/** An explicit allow-list: never serialize context, credentials or native errors. */
export function trackingDiagnosticRows(
  status: TrackingStatus,
  version: string | null,
  build: string | null,
  now: number,
) {
  const lastCallback = Math.max(status.lastNativeCallback?.receivedAt ?? 0, status.lastForegroundCallbackAt ?? 0) || null;
  return [
    ["Tracking client revision", TRACKING_CLIENT_REVISION],
    ["Foreground collection", status.foregroundTracking ? "Enabled" : "Off"],
    ["Foreground permission", status.foregroundPermission ?? "Not checked"],
    ["Background collection", status.nativeTaskRunning ? "Enabled" : "Disabled"],
    ["Native task", status.nativeTaskRunning ? "Registered" : "Not registered"],
    ["Native task last started", time(status.nativeTaskStartedAt)],
    ["Native task last stopped", time(status.nativeTaskStoppedAt)],
    ["Background permission", status.backgroundPermission ?? "Not checked"],
    ["Last GPS callback", time(lastCallback)],
    ["Last native callback", time(status.lastNativeCallback?.receivedAt)],
    ["Last foreground callback", time(status.lastForegroundCallbackAt)],
    ["Live foreground observation", time(status.liveForegroundObservation?.fix.timestamp)],
    ["Last GPS observation (historical)", time(status.lastFixAt)],
    ["Last valid GPS observation", time(status.lastValidFixAt)],
    ["Reported accuracy (last observation)", status.lastAccuracyMetres == null ? "Unavailable" : `±${Math.round(status.lastAccuracyMetres)} m`],
    ["Distance from project centre (last observation)", status.lastDistanceMetres == null ? "Unavailable" : `${Math.round(status.lastDistanceMetres)} m`],
    ["Last rejected reading", status.lastRejectedReading ? `${status.lastRejectedReading.reason} Received ${time(status.lastRejectedReading.receivedAt)}; GPS ${time(status.lastRejectedReading.observationAt)}` : "None"],
    ["Last confirmed zone (observed)", status.lastConfirmedZoneState ?? "Unknown"],
    ["Current observed zone", status.nativeTaskRunning || status.foregroundTracking ?
      getCurrentZoneState(status.lastZoneState, status.lastFixAt, now, MAX_FIX_AGE_MS) : "Unknown"],
    ["Pending transitions", String(status.pendingEvents)],
    ["Supabase sync", status.lastSyncStatus],
    ["Last acknowledged sync", time(status.lastSyncedAt)],
    ["Last Supabase upload outcome", status.lastUpload?.outcome ?? "Not attempted"],
    ["Last Supabase upload attempt", time(status.lastUpload?.attemptedAt)],
    ["Last Supabase upload completion", time(status.lastUpload?.completedAt)],
    ["Last sync error", status.lastSyncError ?? "None"],
    ["Last tracking error", status.lastTrackingError ?? "None"],
    ["App version / native build", `${version ?? "Unavailable"} / ${build ?? "Unavailable"}`],
  ];
}
