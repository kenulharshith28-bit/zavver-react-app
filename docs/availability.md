# Availability repair and verification

The React Native screen keeps the 14-day selection and repeat-next-week option.
Its cycle start now matches Flutter: the current week's Monday plus 14 days
(26 October–8 November on the inspection date), so it reopens the saved period.
Notes come only from `note`; legacy time fields never become notes or event titles.
Loads validate every expected date before enabling submission. A failed refresh
retains the last saved data/draft and disables edits and submission until reload.

The deployed RPCs were inspected in project `snvgomnzrmmpcnwhelhq` on 16 October
2026. `mobile_get_availability(p_period_start date, p_token text)` returns **14
days**; `mobile_save_availability(p_period_start date, p_days jsonb, p_token text)`
requires **14 days**. The phone sends one fortnight to this backend. If a backend
instead returns a complete seven-day period, the client loads the next week and
saves each period using its own start date. Incomplete responses are rejected.

The existing database already provides the required persistence and security:

- `_mobile_session_context` resolves the staff identity from the token.
- Periods upsert on `(person_id, period_start_date)`; days upsert on
  `(availability_period_id, date)` and retain their IDs.
- Notes are trimmed, limited to 500 characters, and cleared on unavailable days.
- A note edit retains the Google event ID and queues `pending_upsert`.
- Unchecking a saved event queues `pending_delete` and retains its ID until deletion.
- The editing cutoff is evaluated by the server in `Australia/Melbourne`.

No table recreation or replacement RPC migration was needed. The phone sends
`date`, `isAvailable`, `is_available`, `available_time: null`, and the optional note;
it does not send a worker ID.

The calendar function was redeployed as **version 21** on 16 October 2026. It
prefers trimmed Edge Function environment secrets, falling back to Vault only
when the corresponding environment value is absent or blank. It validates
the custom mobile session, restricts reads to that worker's period, uses the title
`<staff name> — Available`, and includes `Note: ...` in the description. Events use
`start.date` and the following day's exclusive `end.date`, following the
[Google Calendar event contract](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).
Existing IDs are updated; unchecked days delete their events. New IDs are persisted
before creation so an interrupted request can reuse the same event. Failed syncs
can be retried by resubmitting. Concurrent resubmissions retain newer notes and
queue reconciliation if an older Google request finishes afterward.

Validation completed:

- `node --test tests/availability.test.cjs`: 16 passing regression tests, covering
  persistence, response validation, failed loads, editing locks, event updates and
  deletion, lost responses, concurrent syncs, invalid Google credentials,
  environment precedence, Vault fallback/failures, and safe OAuth error logging.
- `npx tsc --noEmit`: passed.
- `npx expo lint`: zero errors; one existing hook dependency warning in `app/jobs.tsx`.
- Deno typecheck of the Edge Function: passed in an isolated temporary workspace.
- `supabase/diagnostics/availability_round_trip.sql`: passed against the deployed
  RPCs, including stable period/day IDs, note persistence, pending calendar changes,
  authenticated identity, invalid session rejection, and the editing cutoff.
  All writes, including the temporary test session, were rolled back.
- The deployed function returns 400 for missing input and 401 for an invalid
  session. The app's configured API key reaches the mobile RPC successfully.

Earlier verification of the saved Vault refresh token returned HTTP 400,
`invalid_grant`. Version 21 now uses the configured Edge Function secrets first;
their presence was confirmed without reading or changing their values. Deployment
preserved the existing `verify_jwt: false` setting and custom mobile-session
validation. Live smoke checks returned 400 for missing input and 401 for an invalid
mobile session. No calendar events were changed during this verification.

The 31 October row for the worker in the OAuth guide has `is_available: true`,
note `Hello`, `calendar_sync_status: pending_upsert`, no Google event ID, and no
saved sync error. Resubmit Availability from the phone to exercise the new
credentials and inspect the row again. Successful Google synchronization has
not yet been verified. OAuth failures log `[GOOGLE OAUTH FAILURE]` with only the
HTTP status and Google error code; tokens and error descriptions are omitted.

The database currently has four selected days with saved event IDs in the period
starting 26 October; a `synced` database flag does not prove those Google events
can still be read. Actual event inspection and a phone-driven end-to-end test must
be repeated after reconnecting the administrator's Google account.

To reconnect using the existing Google OAuth client:

1. In Google Cloud, open that client's credentials and allow the redirect URI
   `https://developers.google.com/oauthplayground` if it is not already allowed.
2. Open [OAuth Playground](https://developers.google.com/oauthplayground), enable
   **Use your own OAuth credentials** in settings, and use the same client ID and
   secret configured in Edge Function secrets (or Vault for a fallback-only
   deployment). Request offline access with consent and scope
   `https://www.googleapis.com/auth/calendar.events`.
3. Sign in as the account with write access to the shared calendar, approve access,
   and exchange the authorization code for tokens.
4. Save the matching client ID, client secret, refresh token, and calendar ID in
   the intended project's Edge Function secrets as `GOOGLE_CLIENT_ID`,
   `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, and `GOOGLE_CALENDAR_ID`.
   Keep credentials out of source control and chat. For a deployment relying
   exclusively on Vault, the existing refresh-token helper remains available:

   ```sql
   select public._server_save_google_refresh_token('NEW_REFRESH_TOKEN');
   ```

   This updates `google_calendar_refresh_token` in Vault. An existing nonblank
   `GOOGLE_REFRESH_TOKEN` environment secret takes precedence over that value.
5. Resubmit availability to retry synchronization. No function redeployment is
   necessary after updating secrets.

Google documents that external OAuth apps in **Testing** receive refresh tokens
that expire after seven days for Calendar scopes. Check the app's publishing status
if reconnection is repeatedly required. This is a possible cause of the observed
failure, not a confirmed diagnosis of the Google Cloud configuration. See
[Google refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration).

For the final device test, disable repeat-next-week if only two dates should be
selected, select Monday and Wednesday, enter notes, submit, and reopen Availability.
Verify the saved selections and notes, inspect the same two Google event IDs and
all-day dates, then edit Monday's note and confirm its event ID stays the same.
Uncheck Wednesday, resubmit, and confirm the event disappears, its database ID is
cleared, and another resubmission adds no duplicates.

Inspect the saved state with:

```sql
select tm.name, ap.period_start_date, ad.date, ad.is_available, ad.note,
       ad.google_calendar_event_id, ad.calendar_sync_status, ad.calendar_sync_error
from public.availability_periods ap
join public.availability_days ad on ad.availability_period_id = ap.id
join public.team_members tm on tm.id = ap.person_id
where ap.period_start_date = date '2026-10-26'
order by tm.name, ad.date;
```

Use the period start actually displayed on the phone. The previous React Native
calculation opened 19 October while Flutter opened 26 October. Both clients now
use Flutter's cycle calculation. The existing database unique key is per
period/date, not per worker/date; this fix prevents repeat submissions of the same
period from duplicating rows/events but does not merge historical overlapping periods.
