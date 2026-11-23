import type { SavedActivityLocation } from "../types/breakLocation";

type Activity = SavedActivityLocation & { eventType: string; insideZone?: boolean | null };
export function breakActivityLocationLines(log: Activity): string[] {
  if (!["break_start", "break_end", "break_started", "break_ended"].includes(log.eventType)) return [];
  const validCoordinates = typeof log.latitude === "number" && Number.isFinite(log.latitude) && Math.abs(log.latitude) <= 90 &&
    typeof log.longitude === "number" && Number.isFinite(log.longitude) && Math.abs(log.longitude) <= 180;
  if (!validCoordinates) return ["Location unavailable"];
  const accuracy = log.gpsAccuracyMetres ?? log.gps_accuracy_metres;
  const observedAt = (log.gpsObservedAt ?? log.gps_observed_at)?.replace(/(\.\d{3})\d+Z$/, "$1Z");
  const insideZone = log.insideZone !== undefined ? log.insideZone : log.inside_zone;
  const zone = insideZone === true ? "Inside zone" : insideZone === false ? "Outside zone" : "Zone uncertain";
  const lines = [zone, `GPS: ${log.latitude!.toFixed(6)}, ${log.longitude!.toFixed(6)}`,
    typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0 ? `Accuracy: ±${Math.round(accuracy)} m` : "Accuracy unavailable"];
  if (observedAt && Number.isFinite(Date.parse(observedAt))) {
    lines.push(`GPS observed: ${new Date(observedAt).toLocaleString()}`);
  }
  return lines;
}
