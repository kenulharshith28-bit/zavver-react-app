import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const GOOGLE_AUTH_URL =
  "https://accounts.google.com/o/oauth2/v2/auth";

const GOOGLE_TOKEN_URL =
  "https://oauth2.googleapis.com/token";

const CALENDAR_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";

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
        "Content-Type":
          "application/json",
        ...init.headers,
      },
    },
  );
}

function getRedirectUri(
  request: Request,
) {
  return Deno.env.get(
    "GOOGLE_REDIRECT_URI",
  ) ??
    new URL(
      request.url,
    ).origin.concat(
      "/functions/v1/google-calendar-auth",
    );
}

Deno.serve(async (request) => {
  const clientId =
    Deno.env.get(
      "GOOGLE_CLIENT_ID",
    );

  const clientSecret =
    Deno.env.get(
      "GOOGLE_CLIENT_SECRET",
    );

  if (
    !clientId ||
    !clientSecret
  ) {
    return jsonResponse(
      {
        error:
          "Google Calendar OAuth is not configured.",
      },
      {
        status:
          500,
      },
    );
  }

  const url =
    new URL(
      request.url,
    );

  const redirectUri =
    getRedirectUri(
      request,
    );

  const code =
    url.searchParams.get(
      "code",
    );

  if (!code) {
    const params =
      new URLSearchParams({
        client_id:
          clientId,
        redirect_uri:
          redirectUri,
        response_type:
          "code",
        access_type:
          "offline",
        prompt:
          "consent",
        scope:
          CALENDAR_SCOPE,
      });

    return Response.redirect(
      `${GOOGLE_AUTH_URL}?${params}`,
      302,
    );
  }

  const tokenResponse =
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
            code,
            grant_type:
              "authorization_code",
            redirect_uri:
              redirectUri,
          }),
      },
    );

  const tokens =
    await tokenResponse.json();

  if (!tokenResponse.ok) {
    return jsonResponse(
      {
        error:
          "Unable to exchange Google authorization code.",
        details:
          tokens,
      },
      {
        status:
          502,
      },
    );
  }

  return jsonResponse({
    message:
      "Google Calendar authorization complete. Store refreshToken as the GOOGLE_REFRESH_TOKEN Supabase secret, then remove it from any temporary notes.",
    refreshToken:
      tokens.refresh_token ?? null,
    hasAccessToken:
      Boolean(
        tokens.access_token,
      ),
  });
});
