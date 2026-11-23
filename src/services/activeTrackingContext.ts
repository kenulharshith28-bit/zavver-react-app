import { isUsableGPS, validWorkZone, type GPSFix, type WorkZone } from "./gpsService";

export const ACTIVE_TRACKING_KEY = "zevvers_active_shift_v1";
export type ActiveTrackingContext = {
  version: 1;
  staffId: string;
  reviewId: string;
  projectId: string;
  occurrenceId: string | null;
  startedAt: number;
  zone: WorkZone | null;
  lastUsableFix?: GPSFix;
  lastValidFixAt?: number;
  lastForegroundCallbackAt?: number;
  lastRejectedReading?: { receivedAt: number; observationAt: number | null; reason: string };
  lastNativeCallback?: {
    receivedAt: number;
    locationCount: number;
    appState: string | null;
    errorCode: string | null;
    latestAssessmentState?: "inside" | "outside" | "uncertain" | "unavailable";
  };
  lastBackgroundObservation?: {
    timestamp: number;
    accuracyMetres: number | null;
    state: "inside" | "outside" | "uncertain" | "unavailable";
    latitude?: number | null;
    longitude?: number | null;
    distanceMetres?: number | null;
    source?: "native" | "foreground";
  };
};

export function readTrackingContext(raw: string | null): ActiveTrackingContext | null {
  if (!raw) return null;
  const value = JSON.parse(raw) as ActiveTrackingContext;
  if (value.version !== 1 ||
      [value.staffId, value.reviewId, value.projectId].some((id) => typeof id !== "string" || !id) ||
      !(value.occurrenceId === null || typeof value.occurrenceId === "string") ||
      !Number.isFinite(value.startedAt) || value.startedAt <= 0 ||
      !(value.zone === null || validWorkZone(value.zone)) ||
      (value.lastRejectedReading != null && (
        !Number.isFinite(value.lastRejectedReading.receivedAt) || value.lastRejectedReading.receivedAt <= 0 ||
        !(value.lastRejectedReading.observationAt === null || Number.isFinite(value.lastRejectedReading.observationAt)) ||
        typeof value.lastRejectedReading.reason !== "string" || value.lastRejectedReading.reason.length > 256)) ||
      (value.lastValidFixAt != null && (!Number.isFinite(value.lastValidFixAt) ||
        value.lastValidFixAt < value.startedAt || value.lastValidFixAt > Number.MAX_SAFE_INTEGER)) ||
      (value.lastForegroundCallbackAt != null && (!Number.isFinite(value.lastForegroundCallbackAt) ||
        value.lastForegroundCallbackAt <= 0 || value.lastForegroundCallbackAt > Number.MAX_SAFE_INTEGER)) ||
      (value.lastUsableFix != null && (
        !isUsableGPS(value.lastUsableFix.latitude, value.lastUsableFix.longitude,
          value.lastUsableFix.accuracyMetres, value.lastUsableFix.timestamp, value.lastUsableFix.timestamp) ||
        value.lastUsableFix.timestamp < value.startedAt)) ||
      (value.lastNativeCallback != null && (
        !Number.isFinite(value.lastNativeCallback.receivedAt) || value.lastNativeCallback.receivedAt <= 0 ||
        !Number.isSafeInteger(value.lastNativeCallback.locationCount) || value.lastNativeCallback.locationCount < 0 ||
        !["active", "background", "inactive", "unknown", "extension", null].includes(value.lastNativeCallback.appState) ||
        (value.lastNativeCallback.latestAssessmentState != null &&
          !["inside", "outside", "uncertain", "unavailable"].includes(value.lastNativeCallback.latestAssessmentState)) ||
        !(value.lastNativeCallback.errorCode === null ||
          (typeof value.lastNativeCallback.errorCode === "string" && value.lastNativeCallback.errorCode.length <= 64)))) ||
      (value.lastBackgroundObservation != null && (
        !Number.isFinite(value.lastBackgroundObservation.timestamp) || value.lastBackgroundObservation.timestamp < value.startedAt ||
        !(value.lastBackgroundObservation.accuracyMetres === null ||
          (Number.isFinite(value.lastBackgroundObservation.accuracyMetres) && value.lastBackgroundObservation.accuracyMetres >= 0)) ||
        (value.lastBackgroundObservation.latitude != null && (!Number.isFinite(value.lastBackgroundObservation.latitude) || Math.abs(value.lastBackgroundObservation.latitude) > 90)) ||
        (value.lastBackgroundObservation.longitude != null && (!Number.isFinite(value.lastBackgroundObservation.longitude) || Math.abs(value.lastBackgroundObservation.longitude) > 180)) ||
        (value.lastBackgroundObservation.distanceMetres != null && (!Number.isFinite(value.lastBackgroundObservation.distanceMetres) || value.lastBackgroundObservation.distanceMetres < 0)) ||
        (value.lastBackgroundObservation.source != null && !["native", "foreground"].includes(value.lastBackgroundObservation.source)) ||
        !["inside", "outside", "uncertain", "unavailable"].includes(value.lastBackgroundObservation.state)))) {
    throw new Error("Saved active-shift context is invalid. Reopen your active job to restore tracking.");
  }
  return value;
}
