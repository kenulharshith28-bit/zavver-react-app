import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type SessionContext = {
  staff_id?: string;
  staff_name?: string | null;
  name?: string | null;
};

type AvailabilityDayRow = {
  id: string;
  date: string;
  is_available: boolean;
  note: string | null;
  updated_at: string;
  google_calendar_event_id: string | null;
  calendar_sync_status: string | null;
};

type GoogleEventBody = {
  summary: string;
  description: string;
  start: {
    date: string;
  };
  end: {
    date: string;
  };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = getServiceRoleKey();

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Supabase service credentials are not configured.");
}

const supabase = createClient(
  supabaseUrl,
  serviceRoleKey,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  if (request.method !== "POST") {
    return jsonResponse(
      {
        success: false,
        message: "Method not allowed.",
      },
      405,
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const token = readRequiredString(body.token);
    const periodStart = readRequiredString(
      body.period_start ?? body.periodStart,
    );

    if (!token || !periodStart) {
      return jsonResponse(
        {
          success: false,
          message: "Missing token or period_start.",
        },
        400,
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) ||
        !Number.isFinite(Date.parse(`${periodStart}T00:00:00Z`)) ||
        new Date(`${periodStart}T00:00:00Z`).toISOString().slice(0, 10) !== periodStart) {
      return jsonResponse({ success: false, message: "Invalid period_start date." }, 400);
    }

    const session = await loadSessionContext(token);
    const staffId = session?.staff_id;

    if (!session || !staffId) {
      return jsonResponse(
        {
          success: false,
          message: "Invalid mobile session.",
        },
        401,
      );
    }

    const period = await loadAvailabilityPeriod(
      staffId,
      periodStart,
    );

    if (!period) {
      return jsonResponse(
        {
          success: false,
          message: "Availability period not found.",
        },
        404,
      );
    }

    const days = await loadAvailabilityDays(period.id);
    const [clientId, clientSecret, refreshToken, calendarId] = await Promise.all([
      getGoogleSecret("google_calendar_client_id", "GOOGLE_CLIENT_ID"),
      getGoogleSecret("google_calendar_client_secret", "GOOGLE_CLIENT_SECRET"),
      getGoogleSecret("google_calendar_refresh_token", "GOOGLE_REFRESH_TOKEN"),
      getGoogleSecret("google_calendar_id", "GOOGLE_CALENDAR_ID"),
    ]);
    const accessToken = await getGoogleAccessToken(clientId, clientSecret, refreshToken);
    const staffName = await resolveStaffName(session);

    let synced = 0;
    let removed = 0;
    let failed = 0;
    let pending = 0;

    for (const day of days) {
      try {
        // Reconcile the saved selection, including retries of failed operations.
        if (!day.is_available) {
          if (!day.google_calendar_event_id &&
              (day.calendar_sync_status === "none" || day.calendar_sync_status === "synced")) continue;
          if (day.google_calendar_event_id) {
            await deleteGoogleEvent(
              accessToken,
              calendarId,
              day.google_calendar_event_id,
            );
          }

          const marked = await markDay(day, {
            google_calendar_event_id: null,
            calendar_sync_status: "synced",
            calendar_sync_error: null,
            updated_at: new Date().toISOString(),
          });

          if (!marked) { await requeueCurrentDay(day.id); pending += 1; continue; }

          synced += 1;
          if (day.google_calendar_event_id) removed += 1;
          continue;
        }

        const eventBody = buildGoogleEvent(
          staffName,
          day,
        );

        if (!day.google_calendar_event_id) {
          // Persist before calling Google: a lost response must reuse this ID.
          if (!await reserveEventId(day)) { pending += 1; continue; }
        }
        try {
          await upsertGoogleEvent(accessToken, calendarId, day.google_calendar_event_id!, eventBody);
        } catch (error) {
          if (!(error instanceof GoogleCalendarError) || error.status !== 410) throw error;
          // Google retains tombstones. A removed event needs a fresh, persisted ID.
          if (!await reserveEventId(day)) { pending += 1; continue; }
          await upsertGoogleEvent(accessToken, calendarId, day.google_calendar_event_id!, eventBody);
        }

        const marked = await markDay(day, {
          google_calendar_event_id: day.google_calendar_event_id,
          calendar_sync_status: "synced",
          calendar_sync_error: null,
          updated_at: new Date().toISOString(),
        });

        if (!marked) { await requeueCurrentDay(day.id); pending += 1; continue; }
        synced += 1;
      } catch (error) {
        failed += 1;

        const marked = await markDay(day, {
          calendar_sync_status: "failed",
          calendar_sync_error: errorMessage(error),
          updated_at: new Date().toISOString(),
        });
        if (!marked) await requeueCurrentDay(day.id);
      }
    }

    return jsonResponse({
      success: failed === 0 && pending === 0,
      synced,
      removed,
      failed,
      pending,
    });
  } catch (error) {
    return jsonResponse(
      {
        success: false,
        message: errorMessage(error),
      },
      500,
    );
  }
});

function getServiceRoleKey() {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (serviceRoleKey) {
    return serviceRoleKey;
  }

  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");

  if (!secretKeys) {
    return null;
  }

  try {
    const parsed = JSON.parse(secretKeys) as Record<string, string>;
    return parsed.default ?? Object.values(parsed)[0] ?? null;
  } catch {
    return null;
  }
}

function readRequiredString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function jsonResponse(
  body: unknown,
  status = 200,
) {
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    },
  );
}

async function loadSessionContext(token: string) {
  const { data, error } = await supabase.rpc(
    "_mobile_session_context",
    {
      p_token: token,
    },
  );

  if (error) {
    if (error.message?.toLowerCase().includes("invalid or expired mobile session")) return null;
    throw error;
  }

  const session = Array.isArray(data) ? data[0] : data;

  if (!session) {
    return null;
  }

  return session as SessionContext;
}

async function loadAvailabilityPeriod(
  staffId: string,
  periodStart: string,
) {
  const { data, error } = await supabase
    .from("availability_periods")
    .select(
      `
      id,
      person_id,
      period_start_date,
      period_end_date
      `,
    )
    .eq("person_id", staffId)
    .eq("period_start_date", periodStart)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as { id: string } | null;
}

async function loadAvailabilityDays(
  periodId: string,
) {
  const { data, error } = await supabase
    .from("availability_days")
    .select(
      `
      id,
      availability_period_id,
      date,
      is_available,
      note,
      updated_at,
      google_calendar_event_id,
      calendar_sync_status,
      calendar_sync_error
      `,
    )
    .eq("availability_period_id", periodId)
    .order("date", {
      ascending: true,
    });

  if (error) {
    throw error;
  }

  return (data ?? []) as AvailabilityDayRow[];
}

async function resolveStaffName(
  session: SessionContext,
) {
  if (session.staff_name?.trim()) {
    return session.staff_name.trim();
  }

  if (session.name?.trim()) {
    return session.name.trim();
  }

  if (!session.staff_id) {
    return "Staff";
  }

  const { data } = await supabase
    .from("team_members")
    .select("name, username")
    .eq("id", session.staff_id)
    .maybeSingle();

  return data?.name?.trim() ??
    data?.username?.trim() ??
    "Staff";
}

async function markDay(
  day: AvailabilityDayRow,
  values: Record<string, unknown>,
) {
  // A concurrent resubmission must retain its pending state and new note.
  const query = supabase
    .from("availability_days")
    .update(values)
    .eq("id", day.id)
    .eq("updated_at", day.updated_at);
  const { data, error } = await (day.google_calendar_event_id
    ? query.eq("google_calendar_event_id", day.google_calendar_event_id)
    : query.is("google_calendar_event_id", null)).select("id").maybeSingle();

  if (error) {
    throw error;
  }
  return Boolean(data);
}

async function reserveEventId(day: AvailabilityDayRow) {
  const id = crypto.randomUUID().replaceAll("-", "");
  if (!await markDay(day, { google_calendar_event_id: id })) return false;
  day.google_calendar_event_id = id;
  return true;
}

async function requeueCurrentDay(dayId: string) {
  // Google may finish an older request after a newer submission has synced.
  // Queue the current selection again without replacing its note or event ID.
  const { data, error } = await supabase.from("availability_days")
    .select("is_available, updated_at").eq("id", dayId).maybeSingle();
  if (error) throw error;
  if (!data) return;
  const { error: updateError } = await supabase.from("availability_days")
    .update({ calendar_sync_status: data.is_available ? "pending_upsert" : "pending_delete" })
    .eq("id", dayId).eq("updated_at", data.updated_at);
  if (updateError) throw updateError;
}

async function getGoogleSecret(name: string, environmentName: string): Promise<string> {
  // Prefer explicitly configured Edge Function secrets over older Vault values.
  const environmentValue = Deno.env.get(environmentName)?.trim();
  if (environmentValue) return environmentValue;

  // Keep Vault as a fallback for deployments without environment secrets.
  const { data, error } = await supabase.rpc("_server_get_vault_secret", { p_name: name });
  if (error) throw new Error(`Unable to read Google configuration: ${name}`);

  const vaultValue = typeof data === "string" ? data.trim() : "";
  if (!vaultValue) throw new Error(`Missing Google configuration: ${environmentName}`);
  return vaultValue;
}

async function getGoogleAccessToken(clientId: string, clientSecret: string, refreshToken: string) {
  const response = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    },
  );

  const data = await response.json();

  if (!response.ok) {
    const googleError = typeof data?.error === "string" ? data.error : "unknown_error";
    console.error("[GOOGLE OAUTH FAILURE]", {
      status: response.status,
      error: googleError,
    });

    if (googleError === "invalid_grant") {
      throw new Error("Google Calendar needs to be reconnected by an administrator (invalid_grant).");
    }
    throw new Error(`Google OAuth failed (${response.status}): ${googleError}`);
  }

  if (!data.access_token) {
    throw new Error("Google did not return an access token.");
  }

  return data.access_token as string;
}

function buildGoogleEvent(
  staffName: string,
  day: AvailabilityDayRow,
): GoogleEventBody {
  const descriptionParts = [
    "Availability submitted through Zavvers.",
  ];

  if (day.note?.trim()) {
    descriptionParts.push(`Note: ${day.note.trim()}`);
  }

  return {
    summary:
      `${staffName} — Available`,
    description: descriptionParts.join("\n"),
    start: {
      date: day.date,
    },
    end: {
      date: nextDate(day.date),
    },
  };
}

async function upsertGoogleEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  body: GoogleEventBody,
) {
  try {
    await updateGoogleEvent(accessToken, calendarId, eventId, body);
  } catch (error) {
    if (!(error instanceof GoogleCalendarError) || error.status !== 404) throw error;
    try {
      await googleRequest(accessToken, calendarId, "POST", "/events", { ...body, id: eventId });
    } catch (createError) {
      if (!(createError instanceof GoogleCalendarError) || createError.status !== 409) throw createError;
      // Another invocation (or a lost POST response) already created this event.
      await updateGoogleEvent(accessToken, calendarId, eventId, body);
    }
  }
}

async function updateGoogleEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  body: GoogleEventBody,
) {
  return googleRequest(
    accessToken,
    calendarId,
    "PUT",
    `/events/${encodeURIComponent(eventId)}`,
    body,
  );
}

async function deleteGoogleEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
) {
  return googleRequest(
    accessToken,
    calendarId,
    "DELETE",
    `/events/${encodeURIComponent(eventId)}`,
  );
}

async function googleRequest(
  accessToken: string,
  calendarId: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${
      encodeURIComponent(calendarId)
    }${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body
          ? {
              "Content-Type": "application/json",
            }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );

  if (
    method === "DELETE" &&
    (response.status === 404 || response.status === 410)
  ) {
    return {};
  }

  if (!response.ok) {
    throw new GoogleCalendarError(response.status,
      `Google Calendar API ${method} failed (${response.status}): ${await response.text()}`,
    );
  }

  if (method === "DELETE") {
    return {};
  }

  return response.json();
}

class GoogleCalendarError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function nextDate(date: string) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);

  return value.toISOString().substring(0, 10);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
