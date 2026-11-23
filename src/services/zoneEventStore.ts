import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";

import { logZoneTransition, supportsZoneEventRetries, ZoneEventError } from "./gpsAuditService";
import { MAX_ACCEPTABLE_ACCURACY_M, MAX_OUTSIDE_EVENT_ACCURACY_M } from "./gpsService";
import { ZoneTransitionQueue, type ZoneQueueSnapshot } from "./zoneTransitionQueue";
import { getCurrentStaff } from "../utils/currentUser";

export type ZoneQueueEntry = {
  queue: ZoneTransitionQueue;
  retrySafe: boolean;
  retained: boolean;
  closed: boolean;
  error: string | null;
  listeners: Map<symbol, { onLogged: () => void; onError: (message: string | null) => void }>;
};

const queues = new Map<string, Promise<ZoneQueueEntry>>();
const observers = new Set<() => void>();
let indexing: Promise<void> = Promise.resolve();
const indexKey = (staffId: string) => `zavver_zone_outboxes_v1:${staffId}`;

export function subscribeZoneQueues(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}

function changed() { for (const listener of observers) listener(); }

export function readZoneSnapshot(raw: string | null, initial: boolean | null): ZoneQueueSnapshot {
  if (!raw) return { version: 1, confirmed: initial, lastObservedAt: null, pending: [], blocked: false };
  const value = JSON.parse(raw) as ZoneQueueSnapshot;
  if (value.version !== 1 || !Array.isArray(value.pending) ||
      ![true, false, null].includes(value.confirmed) || typeof value.blocked !== "boolean" ||
      !(value.lastObservedAt === null || Number.isFinite(value.lastObservedAt)) ||
      !(value.lastSyncedAt == null || (Number.isFinite(value.lastSyncedAt) && value.lastSyncedAt > 0)) ||
      (value.lastUpload != null && (
        !Number.isFinite(value.lastUpload.attemptedAt) || value.lastUpload.attemptedAt <= 0 ||
        !["pending", "success", "failure"].includes(value.lastUpload.outcome) ||
        !(value.lastUpload.completedAt === null || (Number.isFinite(value.lastUpload.completedAt) && value.lastUpload.completedAt > 0)))) ||
      value.pending.some(({ state, fix, attempted }) =>
        !["inside", "outside"].includes(state) || !fix ||
        (attempted != null && typeof attempted !== "boolean") ||
        !Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90 ||
        !Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180 ||
        !Number.isFinite(fix.accuracyMetres) || fix.accuracyMetres < 0 ||
        fix.accuracyMetres > (state === "outside" ? MAX_OUTSIDE_EVENT_ACCURACY_M : MAX_ACCEPTABLE_ACCURACY_M) || !Number.isFinite(fix.timestamp) ||
        fix.timestamp <= 0 || fix.timestamp > Number.MAX_SAFE_INTEGER)) {
    throw new Error("Pending zone event storage is invalid. Please contact support.");
  }
  return value;
}

async function rememberReview(staffId: string, reviewId: string) {
  indexing = indexing.catch(() => undefined).then(async () => {
    const raw = await AsyncStorage.getItem(indexKey(staffId));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) throw new Error("Zone outbox index is invalid.");
    if (!ids.includes(reviewId)) await AsyncStorage.setItem(indexKey(staffId), JSON.stringify([...ids, reviewId]));
  });
  await indexing;
}

/** Foreground hooks and the native task MUST use this same registry and storage key. */
export function getSharedZoneQueue(staffId: string, reviewId: string, initial: boolean | null = null): Promise<ZoneQueueEntry> {
  const key = `zavver_zone_outbox_v1:${staffId}:${reviewId}`;
  let pending = queues.get(key);
  if (!pending) {
    pending = (async () => {
      await rememberReview(staffId, reviewId);
      const snapshot = readZoneSnapshot(await AsyncStorage.getItem(key), initial);
      const entry: ZoneQueueEntry = {
        retrySafe: false, retained: false, closed: false, error: null, listeners: new Map(),
        queue: new ZoneTransitionQueue(snapshot, {
          persist: (value) => AsyncStorage.setItem(key, JSON.stringify(value)),
          save: async ({ state, fix }) => {
            const staff = await getCurrentStaff();
            if (staff?.id !== staffId) throw new ZoneEventError("Mobile staff session changed. Please log in again.");
            return logZoneTransition(reviewId, state, fix, entry.retrySafe);
          },
          retryable: (error) => error instanceof ZoneEventError && error.retryable,
          canReplay: () => entry.retrySafe,
          shouldScheduleRetry: () => AppState.currentState === "active",
          onSaved: () => { for (const listener of entry.listeners.values()) listener.onLogged(); },
          onError: (message) => {
            entry.error = message;
            for (const listener of entry.listeners.values()) listener.onError(message);
            changed();
          },
          onChange: changed,
        }),
      };
      return entry;
    })();
    queues.set(key, pending);
    void pending.catch(() => { if (queues.get(key) === pending) queues.delete(key); });
  }
  return pending;
}

export async function refreshZoneQueue(entry: ZoneQueueEntry, initial: boolean | null = null, savedKeys: string[] = []) {
  entry.error = null;
  entry.retrySafe = await supportsZoneEventRetries() || entry.retrySafe;
  await entry.queue.reconcile(initial, new Set(savedKeys), entry.retrySafe);
}

export async function pauseAllZoneQueues() {
  for (const promise of queues.values()) {
    const entry = await promise.catch(() => null);
    if (entry) { entry.retained = false; entry.closed = true; entry.queue.detach(); }
  }
}

export async function forgetCompletedZoneQueue(staffId: string, reviewId: string) {
  indexing = indexing.catch(() => undefined).then(async () => {
    const raw = await AsyncStorage.getItem(indexKey(staffId));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) throw new Error("Zone outbox index is invalid.");
    await AsyncStorage.setItem(indexKey(staffId), JSON.stringify(ids.filter(id => id !== reviewId)));
  });
  await indexing;
  queues.delete(`zavver_zone_outbox_v1:${staffId}:${reviewId}`);
}

export async function flushStaffZoneEvents(staffId: string) {
  const raw = await AsyncStorage.getItem(indexKey(staffId));
  const ids: unknown = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) throw new Error("Zone outbox index is invalid.");
  for (const id of ids) {
    const entry = await getSharedZoneQueue(staffId, id);
    await refreshZoneQueue(entry);
    entry.queue.attach();
    await entry.queue.flush();
    if (!entry.retained && !entry.listeners.size) entry.queue.detach();
  }
}
