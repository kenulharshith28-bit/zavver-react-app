import type { TimesheetActivityLog } from "../types/timesheet";

export function initialConfirmedZoneState(logs: TimesheetActivityLog[]): boolean | null {
  const ordered = logs.slice().sort((a, b) => Date.parse(b.eventTime) - Date.parse(a.eventTime));
  for (const log of ordered) {
    if (log.eventType === "zone_exit") return false;
    if (log.eventType === "zone_enter") return true;
    if (log.eventType === "sign_in" && typeof log.insideZone === "boolean") return log.insideZone;
  }
  return null;
}

export function savedZoneEventKeys(logs: TimesheetActivityLog[]): string[] {
  return logs.flatMap((log) => {
    if (log.eventType !== "zone_enter" && log.eventType !== "zone_exit") return [];
    const key = log.note?.match(/(?:^|; )zone_event_key=(v1:\d+(?:\.\d+)?:(?:inside|outside))$/)?.[1];
    return key ? [key] : [];
  });
}

export function activityEventLabel(log: Pick<TimesheetActivityLog, "eventType" | "insideZone">): string {
  const zone = log.insideZone === true ? "Inside" : log.insideZone === false ? "Outside" : "Unknown";
  if (log.eventType === "zone_exit") return `Zone Exit — ${zone}`;
  if (log.eventType === "zone_enter") return `Zone Entry — ${zone}`;
  if (log.eventType === "location_off") return "Location Services Turned Off";
  if (log.eventType === "location_restored") return "Location Services Restored";
  return log.eventType.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
