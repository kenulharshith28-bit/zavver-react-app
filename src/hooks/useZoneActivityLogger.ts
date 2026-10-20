import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef } from "react";

import { logZoneTransition, supportsZoneEventRetries, ZoneEventError } from "../services/gpsAuditService";
import { MAX_ACCEPTABLE_ACCURACY_M, MAX_FIX_AGE_MS, type ZoneAssessment } from "../services/gpsService";
import { ZoneTransitionQueue, type PendingZoneTransition, type ZoneQueueSnapshot } from "../services/zoneTransitionQueue";
import { getCurrentStaff } from "../utils/currentUser";

type Props = {
  enabled: boolean;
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

type Entry = {
  queue: ZoneTransitionQueue;
  retrySafe: boolean;
  listeners: Map<symbol, { onLogged: () => void; onError: (message: string | null) => void }>;
};

// Share initialization and in-flight writes across unmount/reopen and Strict Mode.
const queues = new Map<string, Promise<Entry>>();

function readSnapshot(raw: string | null, initial: boolean | null): ZoneQueueSnapshot {
  if (raw) {
    const value = JSON.parse(raw) as ZoneQueueSnapshot;
    if (value.version !== 1 || !Array.isArray(value.pending) ||
        ![true, false, null].includes(value.confirmed) || typeof value.blocked !== "boolean" ||
        !(value.lastObservedAt === null || Number.isFinite(value.lastObservedAt)) ||
        value.pending.some(({ state, fix, attempted }) =>
          !["inside", "outside"].includes(state) || !fix ||
          (attempted != null && typeof attempted !== "boolean") ||
          !Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90 ||
          !Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180 ||
          !Number.isFinite(fix.accuracyMetres) || fix.accuracyMetres < 0 ||
          fix.accuracyMetres > MAX_ACCEPTABLE_ACCURACY_M || !Number.isFinite(fix.timestamp) ||
          fix.timestamp <= 0 || fix.timestamp > Number.MAX_SAFE_INTEGER)) {
      throw new Error("Pending zone event storage is invalid. Please contact support.");
    }
    return value;
  }
  return { version: 1, confirmed: initial, lastObservedAt: null, pending: [], blocked: false };
}

export function useZoneActivityLogger(props: Props) {
  const latest = useRef(props);
  const entryRef = useRef<Entry | null>(null);
  const initializingFixes = useRef<PendingZoneTransition[]>([]);
  const observeRef = useRef<() => void>(() => undefined);

  // Run before lifecycle/observation effects; callbacks never capture old screen data.
  useEffect(() => { latest.current = props; });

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
      const key = `zavver_zone_outbox_v1:${staff.id}:${reviewId}`;
      let pending = queues.get(key);
      if (!pending) {
        pending = (async () => {
          const raw = await AsyncStorage.getItem(key);
          const entry: Entry = { retrySafe: false, listeners: new Map(),
            queue: new ZoneTransitionQueue(readSnapshot(raw, latest.current.initialConfirmedState ?? null), {
            persist: (snapshot) => AsyncStorage.setItem(key, JSON.stringify(snapshot)),
            save: ({ state, fix }) => logZoneTransition(reviewId, state, fix, entry.retrySafe),
            retryable: (error) => error instanceof ZoneEventError && error.retryable,
            canReplay: () => entry.retrySafe,
            onSaved: () => { for (const listener of entry.listeners.values()) listener.onLogged(); },
            onError: (message) => { for (const listener of entry.listeners.values()) listener.onError(message); },
            }),
          };
          return entry;
        })();
        queues.set(key, pending);
        void pending.catch(() => { if (queues.get(key) === pending) queues.delete(key); });
      }
      const entry = await pending;
      if (!active) return;
      // A new session/deployment can safely resume a previously blocked outbox.
      const retrySafe = await supportsZoneEventRetries();
      if (!active) return;
      entry.retrySafe = retrySafe;
      await entry.queue.reconcile(latest.current.initialConfirmedState ?? null,
        new Set(latest.current.savedEventKeys ?? []), retrySafe);
      if (!active) return;
      attached = entry;
      entryRef.current = entry;
      entry.listeners.set(listenerId, {
        onLogged: () => latest.current.onLogged?.(),
        onError: (message) => latest.current.onError?.(message),
      });
      entry.queue.attach();
      for (const observation of initializingFixes.current) {
        entry.queue.observe(observation.state, observation.fix);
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
        if (!attached.listeners.size) attached.queue.detach();
      }
      entryRef.current = null;
    };
  }, [props.enabled, props.token, props.reviewId]);

  useEffect(() => {
    const observe = () => {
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
          !Number.isFinite(accuracy) || accuracy < 0 || accuracy > MAX_ACCEPTABLE_ACCURACY_M ||
          !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Number.MAX_SAFE_INTEGER ||
          Date.now() - timestamp > MAX_FIX_AGE_MS || timestamp > Date.now() + 5000) {
        console.log("[ZONE LOGGER STATE]", { reviewId, reason: "invalid or stale GPS observation" });
        return;
      }
      // No exit delay. Uncertain observations never change the last confirmed state.
      const fix = { latitude, longitude, accuracyMetres: accuracy, timestamp };
      if (entryRef.current) {
        entryRef.current.queue.observe(assessmentState, fix);
      } else {
        // Capability/storage reads can be slow too; retain changes before attach.
        const tail = initializingFixes.current[initializingFixes.current.length - 1];
        if (!tail || (timestamp > tail.fix.timestamp && tail.state !== assessmentState)) {
          initializingFixes.current.push({ state: assessmentState, fix });
        }
      }
    };
    observeRef.current = observe;
    observe();
  }, [props.enabled, props.token, props.reviewId, props.latitude, props.longitude, props.accuracy, props.timestamp, props.assessmentState]);
}
