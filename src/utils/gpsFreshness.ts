import type { ZoneAssessment } from "../services/gpsService";

// A lack of movement can also mean no new fixes. Stale means unverified, not stopped.
export const GPS_STALE_AFTER_MS = 120_000;

export function getGPSFreshness(
  lastFixAt: number | null,
  startedAt: number | null,
  now: number,
  staleAfterMs = GPS_STALE_AFTER_MS,
): "fresh" | "waiting" | "stale" {
  if (lastFixAt != null && Number.isFinite(lastFixAt) && lastFixAt > 0) {
    return lastFixAt > now + 5000 || now - lastFixAt > staleAfterMs ? "stale" : "fresh";
  }
  return startedAt != null && now - startedAt > staleAfterMs ? "stale" : "waiting";
}
export function getCurrentZoneState(
  state: ZoneAssessment["state"] | null,
  lastFixAt: number | null,
  now: number,
  maxFixAgeMs: number,
): "Inside" | "Outside" | "Uncertain" | "Unknown" {
  if (getGPSFreshness(lastFixAt, null, now, maxFixAgeMs) !== "fresh") return "Unknown";
  return state === "inside" ? "Inside" : state === "outside" ? "Outside" :
    state === "uncertain" ? "Uncertain" : "Unknown";
}
