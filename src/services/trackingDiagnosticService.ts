import * as Application from "expo-application";
import * as Battery from "expo-battery";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { supabase } from "../lib/supabase";
import { getCurrentStaff, getMobileSessionToken } from "../utils/currentUser";
import { trackingDiagnosticRows } from "../utils/trackingDiagnostics";
import { getTrackingStatus } from "./backgroundLocationService";
import { boundedLocationRequest } from "./gpsAuditService";
import { getLocationServiceHealthStatus } from "./locationServiceHealthService";
import { ACTIVE_TRACKING_KEY, readTrackingContext } from "./activeTrackingContext";

let checking = false;

/** Reports are collected only in response to an unexpired backend request. */
export async function checkTrackingDiagnosticRequests(isActive: () => boolean) {
  if (checking || Platform.OS === "web" || !isActive()) return;
  checking = true;
  try {
    const token = await getMobileSessionToken();
    const staff = await getCurrentStaff();
    if (!token || !staff || !isActive()) return;
    const { data, error } = await boundedLocationRequest(supabase.rpc("mobile_get_tracking_diagnostic_requests", {
      p_token: token,
    }), 8_000);
    if (error || data?.success !== true || !Array.isArray(data.requests)) return;
    for (const request of data.requests.slice(0, 5)) {
      if (!request || typeof request.id !== "string" || !isActive()) continue;
      // Session and review can change while a request or optional device read is in flight.
      if (await getMobileSessionToken() !== token) return;
      let lowPowerMode: boolean | null = null;
      try {
        lowPowerMode = await boundedLocationRequest(Battery.isLowPowerModeEnabledAsync(), 2_000);
      } catch { /* Optional device information must not block the report. */ }
      if (!isActive() || await getMobileSessionToken() !== token) return;
      const context = readTrackingContext(await AsyncStorage.getItem(ACTIVE_TRACKING_KEY));
      if (!isActive() || await getMobileSessionToken() !== token) return;
      const status = getTrackingStatus();
      // Wait for cold-start restoration and never attach a previous worker's shift.
      if (context && (context.staffId !== staff.id || context.reviewId !== status.reviewId)) continue;
      if (status.reviewId && !context) continue;
      if (request.review_id && request.review_id !== status.reviewId) continue;
      const health = getLocationServiceHealthStatus();
      const capturedAt = Date.now();
      // Explicit field selection excludes coordinates, session data and native payloads.
      const report = {
        schemaVersion: 1,
        capturedAt: new Date(capturedAt).toISOString(),
        platform: Platform.OS,
        reviewId: status.reviewId,
        state: status.state,
        preciseLocation: status.preciseLocation,
        lowPowerMode,
        tracking: Object.fromEntries(trackingDiagnosticRows(status,
          Application.nativeApplicationVersion, Application.nativeBuildVersion, capturedAt)),
        locationHealth: health.reviewId === status.reviewId ? {
          servicesEnabled: health.servicesEnabled,
          permissionGranted: health.permissionGranted,
          available: health.available,
          checkedAt: health.checkedAt,
          offSince: health.offSince,
          pendingEvents: health.pendingEvents,
          syncState: health.syncState,
          lastSavedEvent: health.lastSavedEvent,
        } : null,
      };
      // Error strings in the existing diagnostic rows may contain server messages.
      let payload = JSON.stringify(report);
      for (const secret of [token, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY]) {
        if (secret) payload = payload.split(JSON.stringify(secret).slice(1, -1)).join("[REDACTED]");
      }
      const saved = await boundedLocationRequest(supabase.rpc("mobile_submit_tracking_diagnostic_report", {
        p_token: token, p_request_id: request.id, p_report: JSON.parse(payload),
      }), 8_000);
      if (saved.error || saved.data?.success !== true) return;
    }
  } catch {
    // Keep the backend request pending for the next foreground/reconnect check.
    // Never surface diagnostics failures or credentials in the worker's UI/logs.
  } finally {
    checking = false;
  }
}
