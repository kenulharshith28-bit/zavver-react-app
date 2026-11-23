import AsyncStorage from "@react-native-async-storage/async-storage";

// Survives shift cleanup. Contains only lifecycle times, never identity or GPS.
export const NATIVE_TRACKING_CHECKPOINT_KEY = "zevvers_native_tracking_checkpoint_v1";
export type NativeTrackingCheckpoint = { startedAt: number | null; stoppedAt: number | null };
let writes: Promise<unknown> = Promise.resolve();

export async function readNativeTrackingCheckpoint(): Promise<NativeTrackingCheckpoint> {
  const raw = await AsyncStorage.getItem(NATIVE_TRACKING_CHECKPOINT_KEY);
  if (!raw) return { startedAt: null, stoppedAt: null };
  const value = JSON.parse(raw) as NativeTrackingCheckpoint;
  if ([value.startedAt, value.stoppedAt].some(time => time !== null &&
      (!Number.isFinite(time) || time <= 0 || time > Number.MAX_SAFE_INTEGER))) {
    throw new Error("Native tracking checkpoint is invalid.");
  }
  return { startedAt: value.startedAt, stoppedAt: value.stoppedAt };
}

export function recordNativeTrackingCheckpoint(state: "started" | "stopped", at = Date.now()) {
  const next = writes.catch(() => undefined).then(async () => {
    const value = await readNativeTrackingCheckpoint();
    value[state === "started" ? "startedAt" : "stoppedAt"] = at;
    await AsyncStorage.setItem(NATIVE_TRACKING_CHECKPOINT_KEY, JSON.stringify(value));
    return value;
  });
  writes = next;
  return next;
}
