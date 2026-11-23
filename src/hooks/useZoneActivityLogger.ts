import { useEffect, useRef } from "react";

import { MAX_ACCEPTABLE_ACCURACY_M, MAX_OUTSIDE_EVENT_ACCURACY_M, MAX_FIX_AGE_MS, type ZoneAssessment } from "../services/gpsService";
import type { PendingZoneTransition } from "../services/zoneTransitionQueue";
import { getSharedZoneQueue, refreshZoneQueue, type ZoneQueueEntry as Entry } from "../services/zoneEventStore";
import { getCurrentStaff } from "../utils/currentUser";
import { subscribeLocationServiceEvents } from "../services/locationServiceEvents";

type Props = {
  enabled: boolean;
  observeLocations?: boolean;
  token: string | null;
  reviewId: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  timestamp: number | null;
  assessmentState: ZoneAssessment["state"] | null;
  initialConfirmedState?: boolean | null;
  savedEventKeys?: string[];
  onLogged?: () => void;
  onError?: (message: string | null) => void;
};

export function useZoneActivityLogger(props: Props) {
  const latest = useRef(props);
  const entryRef = useRef<Entry | null>(null);
  const initializingFixes = useRef<PendingZoneTransition[]>([]);
  const observeRef = useRef<() => void>(() => undefined);

  // Run before lifecycle/observation effects; callbacks never capture old screen data.
  useEffect(() => { latest.current = props; });

  useEffect(() => {
    if (!props.enabled || !props.reviewId) return;
    return subscribeLocationServiceEvents(reviewId => {
      if (latest.current.enabled && latest.current.reviewId === reviewId) latest.current.onLogged?.();
    });
  }, [props.enabled, props.reviewId]);

  useEffect(() => {
    let active = true;
    let attached: Entry | null = null;
    const listenerId = Symbol("zone logger");
    initializingFixes.current = [];
    if (!props.enabled) return;
    if (!props.token || !props.reviewId) {
      const message = !props.token ? "Mobile session is missing. Please login again." : "The active Timesheet review is missing.";
      console.error("[ZONE EVENT FAILED]", { message });
      latest.current.onError?.(message);
      return;
    }
    const reviewId = props.reviewId;

    async function initialize() {
      const staff = await getCurrentStaff();
      if (!active) return;
      if (!staff) throw new Error("Mobile staff session is missing. Please login again.");
      const entry = await getSharedZoneQueue(staff.id, reviewId, latest.current.initialConfirmedState ?? null);
      if (!active) return;
      if (latest.current.observeLocations !== false) {
        await refreshZoneQueue(entry, latest.current.initialConfirmedState ?? null, latest.current.savedEventKeys ?? []);
      } else {
        await entry.queue.reconcile(latest.current.initialConfirmedState ?? null,
          new Set(latest.current.savedEventKeys ?? []), entry.retrySafe);
      }
      if (!active || entry.closed) return;
      attached = entry;
      entryRef.current = entry;
      entry.listeners.set(listenerId, {
        onLogged: () => latest.current.onLogged?.(),
        onError: (message) => latest.current.onError?.(message),
      });
      entry.queue.attach();
      for (const observation of initializingFixes.current) {
        if (latest.current.observeLocations !== false) await entry.queue.observe(observation.state, observation.fix);
      }
      initializingFixes.current = [];
      observeRef.current();
    }

    void initialize().catch((error) => {
      if (!active) return;
      const message = error instanceof Error ? error.message : "Unable to initialize zone logging.";
      console.error("[ZONE EVENT FAILED]", { reviewId, message });
      latest.current.onError?.(message);
    });

    return () => {
      active = false;
      if (attached) {
        attached.listeners.delete(listenerId);
        if (!attached.listeners.size && !attached.retained) attached.queue.detach();
      }
      entryRef.current = null;
    };
  }, [props.enabled, props.token, props.reviewId]);

  useEffect(() => {
    const observe = () => {
      // While native tracking is registered it owns observations in foreground
      // too. A newer screen fix must not eclipse an older, delayed native batch.
      if (latest.current.observeLocations === false) {
        initializingFixes.current = [];
        return;
      }
      const { enabled, token, reviewId, latitude, longitude, accuracy, timestamp, assessmentState } = latest.current;
      const reason = !enabled ? "disabled" : !token ? "missing session" : !reviewId ? "missing review"
        : latitude == null || longitude == null || accuracy == null || timestamp == null ? "waiting for GPS"
        : assessmentState !== "inside" && assessmentState !== "outside" ? "GPS not confirmed"
        : !entryRef.current ? "initializing outbox" : "ready";
      console.log("[ZONE LOGGER STATE]", { enabled, hasToken: Boolean(token), reviewId,
        latitude, longitude, accuracy, assessmentState, timestamp, reason, queue: entryRef.current?.queue.getStatus() });
      if ((reason !== "ready" && reason !== "initializing outbox") || latitude == null || longitude == null || accuracy == null || timestamp == null ||
          (assessmentState !== "inside" && assessmentState !== "outside")) return;
      if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
          !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
          !Number.isFinite(accuracy) || accuracy < 0 ||
          accuracy > (assessmentState === "outside" ? MAX_OUTSIDE_EVENT_ACCURACY_M : MAX_ACCEPTABLE_ACCURACY_M) ||
          !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Number.MAX_SAFE_INTEGER ||
          Date.now() - timestamp > MAX_FIX_AGE_MS || timestamp > Date.now() + 5000) {
        console.log("[ZONE LOGGER STATE]", { reviewId, reason: "invalid or stale GPS observation" });
        return;
      }
      // No exit delay. Uncertain observations never change the last confirmed state.
      const fix = { latitude, longitude, accuracyMetres: accuracy, timestamp };
      if (entryRef.current && !entryRef.current.closed) {
        void entryRef.current.queue.observe(assessmentState, fix).catch(() =>
          latest.current.onError?.("Unable to store a location event on this device. Retry tracking."));
      } else if (!entryRef.current) {
        // Capability/storage reads can be slow too; retain changes before attach.
        const tail = initializingFixes.current[initializingFixes.current.length - 1];
        if (!tail || (timestamp > tail.fix.timestamp && tail.state !== assessmentState)) {
          initializingFixes.current.push({ state: assessmentState, fix });
        }
      }
    };
    observeRef.current = observe;
    observe();
  }, [props.enabled, props.observeLocations, props.token, props.reviewId, props.latitude, props.longitude, props.accuracy, props.timestamp, props.assessmentState]);
}
