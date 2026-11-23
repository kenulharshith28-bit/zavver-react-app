import type { TrackingStatus } from "../services/backgroundLocationService";

/** Foreground display never advances the native audit/outbox watermark. */
export function liveTrackingObservation(status: TrackingStatus | null) {
  const live = status?.liveForegroundObservation;
  if (live && live.fix.timestamp >= (status?.lastLocation?.timestamp ?? 0)) {
    return { fix: live.fix, state: live.assessment.state, distanceMetres: live.assessment.distanceMetres };
  }
  return { fix: status?.lastLocation ?? null, state: status?.lastZoneState ?? null,
    distanceMetres: status?.lastDistanceMetres ?? null };
}
