import {
  supabase,
} from "../lib/supabase";

import {
  clearCurrentSession,
  getMobileSessionToken,
} from "../utils/currentUser";

import type {
  AvailabilityPeriod,
  AvailabilityDay,
  SaveAvailabilityDay,
} from "../types/availability";

type RpcResponse<T> = {
  success: boolean;

  message?: string;

  data?: T;
};

type AvailabilityDayResponse =
  AvailabilityDay & {
    availableTime?:
      | string
      | null;
  };

type AvailabilityPeriodResponse =
  Omit<
    AvailabilityPeriod,
    "days"
  > & {
    days: AvailabilityDayResponse[];
  };

type AvailabilityCalendarSyncResponse = {
  success: boolean;

  synced?: number;

  removed?: number;

  failed?: number;

  message?: string;
};

function normalizeAvailabilityPeriod(
  value: AvailabilityPeriodResponse,
): AvailabilityPeriod {
  return {
    ...value,
    days:
      value.days.map(
        (day) => ({
          date:
            day.date,
          dayName:
            day.dayName,
          isAvailable:
            day.isAvailable,
          note:
            day.note ??
            day.availableTime ??
            null,
        }),
      ),
  };
}

async function requireToken() {
  const token =
    await getMobileSessionToken();

  if (!token) {
    throw new Error(
      "Your login session has expired. Please login again.",
    );
  }

  return token;
}

function handleRpcError(
  error: {
    message?: string;

    details?:
      | string
      | null;

    hint?:
      | string
      | null;

    code?: string;
  },
): never {
  console.error(
    "Secure availability RPC error:",
    error,
  );

  const message =
    error.message ??
    "Unable to complete the availability request.";

  if (
    message
      .toLowerCase()
      .includes(
        "invalid or expired mobile session",
      )
  ) {
    void clearCurrentSession();

    throw new Error(
      "Your session has expired. Please login again.",
    );
  }

  throw new Error(
    message,
  );
}

export async function loadAvailability(
  periodStart: string,
): Promise<AvailabilityPeriod> {
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_get_availability",
    {
      p_period_start:
        periodStart,
      p_token:
        token,
    },
  );

  if (error) {
    handleRpcError(
      error,
    );
  }

  const response =
    data as RpcResponse<AvailabilityPeriodResponse>;

  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to load availability.",
    );
  }

  return normalizeAvailabilityPeriod(
    response.data,
  );
}

export async function saveAvailability(
  periodStart: string,
  days: SaveAvailabilityDay[],
): Promise<AvailabilityPeriod> {
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_save_availability",
    {
      p_period_start:
        periodStart,
      p_days:
        days,
      p_token:
        token,
    },
  );

  if (error) {
    handleRpcError(
      error,
    );
  }

  const response =
    data as RpcResponse<AvailabilityPeriodResponse>;

  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to save availability.",
    );
  }

  return normalizeAvailabilityPeriod(
    response.data,
  );
}

export async function syncAvailabilityCalendar(
  periodStart: string,
): Promise<AvailabilityCalendarSyncResponse> {
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.functions.invoke(
    "sync-availability-calendar",
    {
      body: {
        token,
        periodStart,
      },
    },
  );

  if (error) {
    console.error(
      "Google Calendar availability sync error:",
      error,
    );

    return {
      success:
        false,
      failed:
        1,
      message:
        error.message,
    };
  }

  return data as AvailabilityCalendarSyncResponse;
}
