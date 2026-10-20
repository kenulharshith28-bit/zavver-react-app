import { supabase } from "../lib/supabase";
import { clearCurrentSession, getMobileSessionToken } from "../utils/currentUser";
import type { AvailabilityDay, AvailabilityPeriod, SaveAvailabilityDay } from "../types/availability";

type RpcResponse<T> = { success: boolean; message?: string; data?: T };

type AvailabilityPeriodResponse = Omit<Partial<AvailabilityPeriod>, "days"> & {
  period_id?: string | null;
  period_start?: string;
  period_end?: string;
  submitted_at?: string | null;
  days?: (Partial<AvailabilityDay> & { is_available?: boolean; day_name?: string })[];
};

type AvailabilityCalendarSyncResponse = {
  success: boolean;
  synced?: number;
  removed?: number;
  failed?: number;
  message?: string;
};

export function availabilityDateOffset(value: string, offset: number) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid availability date.");
  }
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function normalizeAvailabilityPeriod(value: AvailabilityPeriodResponse): AvailabilityPeriod {
  if (!Array.isArray(value.days)) {
    throw new Error("Availability response is missing its days. Please refresh before submitting.");
  }
  return {
    periodId: value.periodId ?? value.period_id ?? null,
    periodStart: value.periodStart ?? value.period_start ?? "",
    periodEnd: value.periodEnd ?? value.period_end ?? "",
    // An absent editing flag must never grant permission to save.
    editable: value.editable === true,
    submittedAt: value.submittedAt ?? value.submitted_at ?? null,
    days: value.days.map((day) => {
      const isAvailable = day.isAvailable ?? day.is_available;
      if (!day.date || typeof isAvailable !== "boolean" ||
          (day.note != null && typeof day.note !== "string")) {
        throw new Error("Availability response contains an invalid day. Please refresh before submitting.");
      }
      return {
        date: day.date,
        dayName: day.dayName ?? day.day_name ?? new Intl.DateTimeFormat("en-AU", {
          weekday: "long", timeZone: "UTC",
        }).format(new Date(`${day.date}T00:00:00Z`)),
        isAvailable,
        note: day.note ?? null,
      };
    }),
  };
}

function validatePeriod(period: AvailabilityPeriod, expectedStart: string) {
  const length = period.periodEnd === availabilityDateOffset(expectedStart, 6) ? 7 :
    period.periodEnd === availabilityDateOffset(expectedStart, 13) ? 14 : 0;
  const dates = new Set(period.days.map((day) => day.date));
  if (period.periodStart !== expectedStart || !length || dates.size !== length ||
      period.days.length !== length || Array.from({ length }, (_, index) =>
        availabilityDateOffset(expectedStart, index)).some((date) => !dates.has(date))) {
    throw new Error("Availability response is incomplete or has unexpected dates. Please refresh before submitting.");
  }
  return { ...period, days: [...period.days].sort((a, b) => a.date.localeCompare(b.date)) };
}

async function requireToken() {
  const token = await getMobileSessionToken();
  if (!token) throw new Error("Your login session has expired. Please login again.");
  return token;
}

function handleRpcError(error: { message?: string }): never {
  const message = error.message ?? "Unable to complete the availability request.";
  if (message.toLowerCase().includes("invalid or expired mobile session")) {
    void clearCurrentSession();
    throw new Error("Your session has expired. Please login again.");
  }
  throw new Error(message);
}

function readPeriod(data: unknown, periodStart: string, fallback: string) {
  const response = data as RpcResponse<AvailabilityPeriodResponse> | null;
  if (!response?.success || !response.data) {
    handleRpcError({ message: response?.message ?? fallback });
  }
  return validatePeriod(normalizeAvailabilityPeriod(response.data), periodStart);
}

export async function loadAvailability(periodStart: string): Promise<AvailabilityPeriod> {
  const { data, error } = await supabase.rpc("mobile_get_availability", {
    p_period_start: periodStart,
    p_token: await requireToken(),
  });
  if (error) handleRpcError(error);
  return readPeriod(data, periodStart, "Unable to load availability.");
}

export async function loadAvailabilityFortnight(periodStart: string): Promise<AvailabilityPeriod[]> {
  const first = await loadAvailability(periodStart);
  if (first.days.length === 14) return [first];
  const second = await loadAvailability(availabilityDateOffset(periodStart, 7));
  if (second.days.length !== 7) {
    throw new Error("Availability weeks use different date ranges. Please refresh before submitting.");
  }
  return [first, second];
}

export async function saveAvailability(periodStart: string, days: SaveAvailabilityDay[]): Promise<AvailabilityPeriod> {
  // Keep both field names for the existing Flutter and React Native RPC contracts.
  const payload = days.map((day) => ({
    date: day.date,
    isAvailable: day.isAvailable,
    is_available: day.isAvailable,
    available_time: null,
    note: day.isAvailable ? day.note?.trim() || null : null,
  }));
  const { data, error } = await supabase.rpc("mobile_save_availability", {
    p_period_start: periodStart,
    p_days: payload,
    p_token: await requireToken(),
  });
  if (error) handleRpcError(error);
  return readPeriod(data, periodStart, "Unable to save availability.");
}

export async function syncAvailabilityCalendar(periodStart: string): Promise<AvailabilityCalendarSyncResponse> {
  const { data, error } = await supabase.functions.invoke("sync-availability-calendar", {
    body: { token: await requireToken(), period_start: periodStart, periodStart },
  });
  if (error) {
    let message = error.message;
    try {
      const response = await error.context?.json();
      if (typeof response?.message === "string") message = response.message;
    } catch { /* Network errors may have no response body. */ }
    return { success: false, failed: 1, message };
  }
  return data ?? { success: false, failed: 1, message: "Calendar sync returned no result." };
}
