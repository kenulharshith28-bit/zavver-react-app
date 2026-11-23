# Sign-in GPS and break location fix — 2026-11-05

## Sign-in audit

The client retains the exact Inside GPS observation used to authorize a new
shift. After `mobile_start_or_load_timesheet` succeeds, it calls
`mobile_confirm_sign_in_location` with the session token, returned review ID,
coordinates, accuracy and observation time. It then refreshes the Timesheet so
persisted Sign In and initial Zone Entry coordinates are immediately available.
Opening an existing review remains read-only and does not create another sign-in.
An audit save failure reports that the shift has already started; it does not
automatically repeat the start request.

The user confirmed running the supplied SQL in Supabase. An unchanged copy is
stored in `supabase/migrations/202611050001_fix_signin_gps.sql` for source control.
No remote SQL was executed or verified during this change. The function checks
session/review access and GPS inputs, updates the Sign In row, and creates an
initial Zone Entry with a deterministic key for idempotent retries.

## Break capture

Both break actions check existing foreground permission and Location Services,
then prefer a recent accurate fix from the same review's active shift tracker.
After a cold launch, they can reuse persisted tracking observations belonging to
the current worker and review. Otherwise they
try the OS last-known fix and finally a temporary `watchPositionAsync` subscription.
End Break has a 15-second overall deadline; optional Start Break capture has an
8-second deadline. Permission, service and cache lookups consume that same budget.
Temporary watchers are removed on success, error and timeout, including when the
subscription arrives after the caller has finished. Late callbacks are ignored.
The existing background tracking subscription is never stopped or reconfigured
by these break captures.

GPS must have valid finite coordinates, nonnegative accuracy at most 50 metres,
and a reused tracker/cache observation no more than 20 seconds old or five seconds
in the future. Live watcher observations retain the shared 30-second freshness limit.
The existing `assessWorkZone` classifier still enforces the stricter Inside
accuracy and boundary envelope. A newer tracked Outside/uncertain observation
cannot be replaced by an older OS/watcher Inside fix. The watcher may wait for an
improved Inside reading within the deadline. A missing/invalid zone, Outside,
uncertain or unavailable GPS never authorizes End Break. Start Break remains
available with null GPS when capture fails.

The authenticated RPCs remain `mobile_start_break_with_gps` and
`mobile_end_break_with_gps`. Each receives:

```
p_token
p_review_id
p_latitude
p_longitude
p_inside_zone
p_gps_accuracy_metres
p_gps_observed_at
```

The actual GPS observation time is preserved, including fractional milliseconds
to PostgreSQL microsecond precision for break audits. There is no fallback to
older break RPCs or automatic replay on a network failure. Existing server break
RPCs and refresh/history serializers must persist and return the GPS fields;
the supplied sign-in migration does not create those break RPCs.

## iOS configuration and device test

`app.json` already enables `isIosBackgroundLocationEnabled` and includes the
location usage descriptions and background mode. This patch adds no native
configuration or dependencies. Native capabilities must also be present in the
installed iPhone binary; if it predates that configuration, make a new EAS iOS
build. Native plugin changes require a new binary:
[Expo SDK 57 Location docs](https://docs.expo.dev/versions/v57.0.0/sdk/location/).

Clear Metro cache with `npx expo start -c`. On the test iPhone, enable Always
location access and Precise Location, then:

1. Start a new job clearly inside the work zone. Confirm Sign In and initial
   Zone Entry both have the verified coordinates, accuracy and observation time.
2. Start a break, wait a minute and end it while inside, without toggling Location
   Services. The saved End Break must contain the authorized observation.
3. Try End Break clearly outside. It must remain blocked. Test uncertain GPS,
   disabled services and denied permission too.
4. Refresh Timesheet and History after moving elsewhere; saved coordinates must
   remain the original observations.
5. Disable Location Services briefly while the app can observe the OFF state,
   then restore them. Verify one OFF/restored pair even for a short outage,
   including recovery after suspension or an offline retry.

For a standalone preview IPA that does not connect to Metro, build the updated app
with `npx eas-cli@latest build --platform ios --profile preview`.

Verify persisted rows in Supabase after the device test:

```sql
select event_type, event_time, latitude, longitude, inside_zone,
       gps_accuracy_metres, gps_observed_at, note
from public.job_activity_logs
where job_review_id = '<REVIEW_UUID>'
order by event_time, id;
```

Lint and `npx tsc --noEmit` passed. The full Node suite passed 192 checks with
eight optional database fixture tests skipped for this reliability update. Physical iPhone and
live database verification remain outstanding.
