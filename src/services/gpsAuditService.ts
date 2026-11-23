import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";
import type { GPSFix } from "./gpsService";

export type ZoneEventType = "zone_enter" | "zone_exit";
export type ConfirmedZoneState = "inside" | "outside";

type LogZoneEventInput = {
  token: string;
  reviewId: string;
  eventType: ZoneEventType;
  latitude: number;
  longitude: number;
  insideZone: boolean;
  note?: string;
};

export class ZoneEventError extends Error {
  constructor(message: string, public readonly retryable = false) {
    super(message);
    this.name = "ZoneEventError";
  }
}

export async function boundedLocationRequest<T>(request: PromiseLike<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(request), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Location service request timed out.")), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

// Stable across retries/restarts. The backend scopes this to review and staff.
export function zoneEventKey(state: ConfirmedZoneState, fix: GPSFix) {
  return `v1:${fix.timestamp}:${state}`;
}

export async function supportsZoneEventRetries(): Promise<boolean> {
  try {
    const { data, error } = await boundedLocationRequest(supabase.rpc("mobile_zone_event_capabilities"), 3000);
    // The first wrapper accepted integer keys only. Decimal GPS times require
    // the follow-up migration before a lost reply can safely be replayed.
    return !error && data?.idempotency_version === 1 && data?.fractional_timestamps === true;
  } catch {
    // Older deployments can save once, but cannot safely retry a lost reply.
    return false;
  }
}

export async function logZoneEvent(input: LogZoneEventInput) {
  const { data, error } = await boundedLocationRequest(supabase.rpc("mobile_log_zone_event", {
    p_token: input.token,
    p_review_id: input.reviewId,
    p_event_type: input.eventType,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_inside_zone: input.insideZone,
    p_note: input.note ?? "",
  }), 8000);

  if (error) {
    // Temporary SQL diagnostic: remove after the missing-column error is fixed.
    // PostgreSQL details can echo arguments; redact known credentials first.
    const redact = (value: string | null | undefined) => {
      let text = value;
      for (const secret of [input.token, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY]) {
        if (secret && text) text = text.split(secret).join("[REDACTED]");
      }
      return text;
    };
    console.error("[ZONE SQL ERROR]", {
      code: error.code,
      message: redact(error.message),
      details: redact(error.details),
      hint: redact(error.hint),
    });
    throw error;
  }
  if (data?.success !== true || typeof data?.log_id !== "string" || !data.log_id) {
    throw new ZoneEventError("Supabase did not confirm success and log_id. Check the deployed zone-event contract.");
  }
  if (data.event_type != null && data.event_type !== input.eventType) {
    throw new ZoneEventError("Supabase confirmed a different zone event type.");
  }
  return data as { success: true; log_id: string; event_type?: ZoneEventType };
}

/** Resend the queued, originally fresh observation; never reclassify it. */
export async function logZoneTransition(
  reviewId: string,
  state: ConfirmedZoneState,
  fix: GPSFix,
  retrySafe?: boolean,
): Promise<boolean> {
  const eventType = state === "inside" ? "zone_enter" : "zone_exit";
  const eventKey = zoneEventKey(state, fix);
  console.log("[ZONE RPC REQUEST]", { reviewId, eventType, eventKey });

  let canRetry = false;
  try {
    const token = await getMobileSessionToken();
    if (!token) throw new ZoneEventError("Mobile session expired. Please login again.");
    if (!reviewId || !Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90 ||
        !Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180 ||
        !Number.isFinite(fix.accuracyMetres) || fix.accuracyMetres < 0 ||
        !Number.isFinite(fix.timestamp) || fix.timestamp <= 0 || fix.timestamp > Number.MAX_SAFE_INTEGER) {
      throw new ZoneEventError("A valid review and real GPS observation are required.");
    }
    canRetry = retrySafe ?? await supportsZoneEventRetries();
    const data = await logZoneEvent({
      token,
      reviewId,
      eventType,
      latitude: fix.latitude,
      longitude: fix.longitude,
      insideZone: state === "inside",
      note: `GPS accuracy: +/-${Math.round(fix.accuracyMetres)}m; zone_event_key=${eventKey}`,
    });
    console.log("[ZONE RPC RESPONSE]", { success: data.success, logId: data.log_id, eventType });
    console.log("[ZONE EVENT SAVED]", { reviewId, eventType, logId: data.log_id, eventKey });
    return true;
  } catch (caught) {
    // Never print raw server details/hints, request objects, or authentication data.
    const rawCode = typeof caught === "object" && caught != null && "code" in caught
      ? String(caught.code ?? "") : "";
    const code = rawCode || undefined;
    const permanent = caught instanceof ZoneEventError ||
      (code != null && !/^(08|40|53|57|PGRST000|PGRST001|PGRST002|PGRST003)/.test(code));
    const serverMessage = typeof caught === "object" && caught != null && "message" in caught ? String(caught.message) : "";
    const expired = /invalid or expired mobile session|mobile session expired/i.test(serverMessage);
    const message = expired ? "Mobile session expired. Please login again." : caught instanceof ZoneEventError ? caught.message
      : permanent ? "Zone event rejected. Check your session and Timesheet access."
      : canRetry ? "Zone event could not be confirmed. Retrying the same observation."
      : "Zone event could not be confirmed. Automatic retry paused until the idempotency migration is deployed.";
    console.log("[ZONE RPC RESPONSE]", { success: false, code });
    console.error("[ZONE EVENT FAILED]", { reviewId, eventType, code, message, retryable: canRetry && !permanent });
    throw new ZoneEventError(message, canRetry && !permanent);
  }
}
