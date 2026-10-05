import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type MobileSessionResponse = {
  success: boolean;
  message?: string;
  staff?: {
    id: string;
    name: string;
  };
};

type AvailabilityDayRow = {
  id: string;
  date: string;
  is_available: boolean;
  available_time: string | null;
  note: string | null;
  google_calendar_event_id: string | null;
};

const GOOGLE_TOKEN_URL =
  "https://oauth2.googleapis.com/token";

const corsHeaders = {
  "Access-Control-Allow-Origin":
    "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(
  body: unknown,
  init: ResponseInit = {},
) {
  return new Response(
    JSON.stringify(
      body,
      null,
      2,
    ),
    {
      ...init,
      headers: {
        ...corsHeaders,
        "Content-Type":
          "application/json",
        ...init.headers,
      },
    },
  );
}

function getServiceRoleKey() {
  const legacyKey =
    Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );

  if (legacyKey) {
    return legacyKey;
  }

  const secretKeys =
    Deno.env.get(
      "SUPABASE_SECRET_KEYS",
    );

  if (!secretKeys) {
    return null;
  }

  try {
    const parsed =
      JSON.parse(
        secretKeys,
      ) as Record<string, string>;

    return parsed.default ??
      Object.values(
        parsed,
      )[0] ??
      null;
  } catch {
    return null;
  }
}

async function getGoogleAccessToken() {
  const refreshToken =
    Deno.env.get(
      "GOOGLE_REFRESH_TOKEN",
    );

  const clientId =
    Deno.env.get(
      "GOOGLE_CLIENT_ID",
    );

  const clientSecret =
    Deno.env.get(
      "GOOGLE_CLIENT_SECRET",
    );

  if (
    !refreshToken ||
    !clientId ||
    !clientSecret
  ) {
    throw new Error(
      "Google Calendar is not configured.",
    );
  }

  const response =
    await fetch(
      GOOGLE_TOKEN_URL,
      {
        method:
          "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body:
          new URLSearchParams({
            client_id:
              clientId,
            client_secret:
              clientSecret,
            refresh_token:
              refreshToken,
            grant_type:
              "refresh_token",
          }),
      },
    );

  const result =
    await response.json();

  if (!response.ok) {
    throw new Error(
      result.error_description ??
        result.error ??
        "Unable to refresh Google access token.",
    );
  }

  return result.access_token as string;
}

function addOneDay(
  isoDate: string,
) {
  const [
    year,
    month,
    day,
  ] = isoDate
    .split(
      "-",
    )
    .map(
      Number,
    );

  const date =
    new Date(
      Date.UTC(
        year,
        month - 1,
        day + 1,
      ),
    );

  return date
    .toISOString()
    .slice(
      0,
      10,
    );
}

function buildGoogleEvent(
  staffName: string,
  day: AvailabilityDayRow,
) {
  const availabilityText =
    (
      day.available_time ??
      day.note ??
      ""
    ).trim();

  return {
    summary:
      `${staffName} - Available${
        availabilityText
          ? ` ${availabilityText}`
          : ""
      }`,
    description:
      "Availability submitted through Zevvers.",
    start: {
      date:
        day.date,
    },
    end: {
      date:
        addOneDay(
          day.date,
        ),
    },
  };
}

async function googleCalendarRequest(
  accessToken: string,
  calendarId: string,
  path: string,
  init: RequestInit,
) {
  const response =
    await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${
        encodeURIComponent(
          calendarId,
        )
      }${path}`,
      {
        ...init,
        headers: {
          Authorization:
            `Bearer ${accessToken}`,
          ...(
            init.body
              ? {
                  "Content-Type":
                    "application/json",
                }
              : {}
          ),
          ...init.headers,
        },
      },
    );

  const text =
    await response.text();

  const body =
    text
      ? JSON.parse(
          text,
        )
      : null;

  return {
    response,
    body,
  };
}

Deno.serve(async (request) => {
  if (
    request.method ===
    "OPTIONS"
  ) {
    return new Response(
      "ok",
      {
        headers:
          corsHeaders,
      },
    );
  }

  if (
    request.method !==
    "POST"
  ) {
    return jsonResponse(
      {
        error:
          "Method not allowed.",
      },
      {
        status:
          405,
      },
    );
  }

  try {
    const {
      token,
      periodStart,
    } = await request.json();

    if (
      typeof token !==
        "string" ||
      typeof periodStart !==
        "string"
    ) {
      return jsonResponse(
        {
          error:
            "token and periodStart are required.",
        },
        {
          status:
            400,
        },
      );
    }

    const supabaseUrl =
      Deno.env.get(
        "SUPABASE_URL",
      );
    const serviceRoleKey =
      getServiceRoleKey();

    if (
      !supabaseUrl ||
      !serviceRoleKey
    ) {
      throw new Error(
        "Supabase service credentials are not configured.",
      );
    }

    const calendarId =
      Deno.env.get(
        "GOOGLE_CALENDAR_ID",
      );

    if (!calendarId) {
      throw new Error(
        "GOOGLE_CALENDAR_ID is not configured.",
      );
    }

    const supabase =
      createClient(
        supabaseUrl,
        serviceRoleKey,
      );

    const {
      data:
        sessionData,
      error:
        sessionError,
    } = await supabase.rpc(
      "mobile_get_session",
      {
        p_token:
          token,
      },
    );

    if (sessionError) {
      throw sessionError;
    }

    const session =
      sessionData as MobileSessionResponse;

    if (
      !session.success ||
      !session.staff
    ) {
      return jsonResponse(
        {
          error:
            session.message ??
            "Invalid or expired mobile session.",
        },
        {
          status:
            401,
        },
      );
    }

    const {
      data:
        period,
      error:
        periodError,
    } = await supabase
      .from(
        "availability_periods",
      )
      .select(
        "id",
      )
      .eq(
        "staff_id",
        session.staff.id,
      )
      .eq(
        "period_start",
        periodStart,
      )
      .maybeSingle();

    if (periodError) {
      throw periodError;
    }

    if (!period) {
      return jsonResponse({
        success:
          true,
        synced:
          0,
        removed:
          0,
        failed:
          0,
        message:
          "No availability period found to sync.",
      });
    }

    const {
      data:
        days,
      error:
        daysError,
    } = await supabase
      .from(
        "availability_days",
      )
      .select(
        "id, date, is_available, available_time, note, google_calendar_event_id",
      )
      .eq(
        "availability_period_id",
        period.id,
      )
      .order(
        "date",
        {
          ascending:
            true,
        },
      );

    if (daysError) {
      throw daysError;
    }

    const accessToken =
      await getGoogleAccessToken();

    let synced =
      0;
    let removed =
      0;
    let failed =
      0;

    for (
      const day of (days ?? []) as AvailabilityDayRow[]
    ) {
      await supabase
        .from(
          "availability_days",
        )
        .update({
          calendar_sync_status:
            "pending",
          calendar_sync_error:
            null,
        })
        .eq(
          "id",
          day.id,
        );

      try {
        if (!day.is_available) {
          if (day.google_calendar_event_id) {
            const {
              response,
              body,
            } = await googleCalendarRequest(
              accessToken,
              calendarId,
              `/events/${
                encodeURIComponent(
                  day.google_calendar_event_id,
                )
              }`,
              {
                method:
                  "DELETE",
              },
            );

            if (
              !response.ok &&
              response.status !==
                404 &&
              response.status !==
                410
            ) {
              throw new Error(
                body?.error?.message ??
                  "Unable to delete Google Calendar event.",
              );
            }
          }

          await supabase
            .from(
              "availability_days",
            )
            .update({
              google_calendar_event_id:
                null,
              calendar_sync_status:
                "none",
              calendar_sync_error:
                null,
            })
            .eq(
              "id",
              day.id,
            );

          removed +=
            1;
          continue;
        }

        const event =
          buildGoogleEvent(
            session.staff.name,
            day,
          );

        if (day.google_calendar_event_id) {
          const {
            response,
            body,
          } = await googleCalendarRequest(
            accessToken,
            calendarId,
            `/events/${
              encodeURIComponent(
                day.google_calendar_event_id,
              )
            }`,
            {
              method:
                "PUT",
              body:
                JSON.stringify(
                  event,
                ),
            },
          );

          if (response.status !== 404) {
            if (!response.ok) {
              throw new Error(
                body?.error?.message ??
                  "Unable to update Google Calendar event.",
              );
            }

            await supabase
              .from(
                "availability_days",
              )
              .update({
                calendar_sync_status:
                  "synced",
                calendar_sync_error:
                  null,
              })
              .eq(
                "id",
                day.id,
              );

            synced +=
              1;
            continue;
          }
        }

        const {
          response,
          body,
        } = await googleCalendarRequest(
          accessToken,
          calendarId,
          "/events",
          {
            method:
              "POST",
            body:
              JSON.stringify(
                event,
              ),
          },
        );

        if (!response.ok) {
          throw new Error(
            body?.error?.message ??
              "Unable to create Google Calendar event.",
          );
        }

        await supabase
          .from(
            "availability_days",
          )
          .update({
            google_calendar_event_id:
              body.id,
            calendar_sync_status:
              "synced",
            calendar_sync_error:
              null,
          })
          .eq(
            "id",
            day.id,
          );

        synced +=
          1;
      } catch (error) {
        failed +=
          1;

        await supabase
          .from(
            "availability_days",
          )
          .update({
            calendar_sync_status:
              "failed",
            calendar_sync_error:
              error instanceof Error
                ? error.message
                : "Google Calendar sync failed.",
          })
          .eq(
            "id",
            day.id,
          );
      }
    }

    return jsonResponse({
      success:
        failed === 0,
      synced,
      removed,
      failed,
    });
  } catch (error) {
    return jsonResponse(
      {
        success:
          false,
        failed:
          1,
        error:
          error instanceof Error
            ? error.message
            : "Unable to sync Google Calendar.",
      },
      {
        status:
          500,
      },
    );
  }
});
