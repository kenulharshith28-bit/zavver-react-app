import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";
import type { GPSFix } from "./gpsService";

export type ZoneEventType = "zone_enter" | "zone_exit";

type LogZoneEventInput = {
  token: string;
  reviewId: string;
  eventType: ZoneEventType;
  latitude: number;
  longitude: number;
  insideZone: boolean;
  note?: string;
};

export async function logZoneEvent(input: LogZoneEventInput) {
  const {
    token,
    reviewId,
    eventType,
    latitude,
    longitude,
    insideZone,
    note = "",
  } = input;

  const { data, error } = await supabase.rpc("mobile_log_zone_event", {
    p_token: token,
    p_review_id: reviewId,
    p_event_type: eventType,
    p_latitude: latitude,
    p_longitude: longitude,
    p_inside_zone: insideZone,
    p_note: note,
  });

  if (error) {
    console.error("Failed to save zone event:", error);
    throw error;
  }

  return data;
}

/** Server validates session, project and coordinates before logging a transition. */
export async function logZoneTransition(
  reviewId: string, state: "inside" | "outside", fix: GPSFix,
): Promise<boolean> {
  const token = await getMobileSessionToken();
  if (!token) throw new Error("Session expired.");
  const { data, error } = await supabase.rpc("mobile_log_zone_transition_gps", {
    p_token: token, p_review_id: reviewId, p_event_type: state === "inside" ? "zone_enter" : "zone_exit",
    p_latitude: fix.latitude, p_longitude: fix.longitude,
    p_accuracy_m: fix.accuracyMetres, p_observed_at: new Date(fix.timestamp).toISOString(),
  });
  if (error) throw error;
  if (data?.success !== true) throw new Error(data?.message ?? "Could not log GPS event.");
  return Boolean(data?.logged);
}
