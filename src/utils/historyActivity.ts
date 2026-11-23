import type { HistoryActivity } from "../types/history";
import { activityEventLabel } from "./zoneActivity";
import { breakActivityLocationLines } from "./breakActivityLocation";

/** Retain every returned row, including multiple crossings within one minute. */
export function historyActivityRows(logs: HistoryActivity[]) {
  return logs.slice().sort((a, b) => {
    const left = Date.parse(a.eventTime), right = Date.parse(b.eventTime);
    return (Number.isFinite(left) ? left : Infinity) - (Number.isFinite(right) ? right : Infinity);
  }).map(log => ({ id: log.id, label: activityEventLabel(log), time: log.eventTime,
    kind: log.eventType === "zone_enter" ? "in" as const : log.eventType === "zone_exit" ? "out" as const : "activity" as const,
    note: log.eventType === "location_off" || log.eventType === "location_restored" ? log.note : null,
    locationLines: breakActivityLocationLines(log) }));
}
