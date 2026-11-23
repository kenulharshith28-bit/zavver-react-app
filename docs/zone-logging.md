# Foreground GPS zone logging fix

> Current pipeline follow-up: [gps-pipeline-fix.md](./gps-pipeline-fix.md).
> Active shifts now use the service-owned native/foreground observation processor.
> The Timesheet hook subscribes to acknowledgements. This document retains the
> earlier hook investigation and database migration details.

## Evidence and limits

The inspected code already called `mobile_log_zone_event` with seven parameters.
The Timesheet passed its loaded `data.review.id`, a stored custom mobile token,
and the live watcher's coordinates, accuracy, timestamp and assessment. There was
no call to `mobile_log_zone_transition_gps` to replace.

The original hook assigned `lastProcessedRef.current = timestamp` before checking
`savingRef.current`. An Inside fix received during an Outside request was consumed
and discarded. Clearing `savingRef` did not schedule the effect again. Failed
requests also consumed the timestamp, retained no outbox, and had no retry timer.
The first logger diagnostic came after the prerequisite guard, hiding missing
tokens/reviews. The original Timesheet also inferred Inside from a sign-in with
unknown location, and launched activity refreshes without handling rejection.

These are reproduced repository defects. The first investigation could not
establish the exact cause of zero live rows without a runtime trace. The subsequent
iPhone trace supplied by the user identifies an additional, decisive blocker:
the integer-only timestamp validation introduced by this fix rejected native
timestamps such as `1792060763933.834`. The same fix was assessed Inside at
4.5098m distance and 5m accuracy, reached a ready logger, then returned as
"invalid or stale GPS observation" before any transition or RPC. This check has
now been corrected in live observation, outbox restore and RPC validation to
accept finite positive fractional milliseconds without changing freshness or
accuracy requirements. Regression tests replay the supplied observation with a
controlled clock; the old code fails these tests and the corrected code passes.

A read-only REST/OpenAPI metadata request using
the workspace configuration returned HTTP 401, so even the live contract could
not be inspected. No credentials were printed, and no database writes were made.
No physical iPhone or custom mobile staff session was available. Nothing was deployed.

The older migration found in the sibling `zevvers-mobile` project returns only
`success`; that does not establish the deployed contract. The client continues to
require both `success: true` and a nonempty `log_id`, as specified in this request.

## Flow after the change

`watchGPSFixes` → `assessWorkZone` → Timesheet location state → logger effect →
staff/review outbox → awaited `logZoneTransition` → `mobile_log_zone_event` →
confirmed `log_id` → persist acknowledgement → refresh Timesheet activity logs.

- Initialization buffers confirmed changes while storage/capability reads run.
- Only fresh, finite GPS observations with acceptable accuracy enter the queue.
  Uncertain/unavailable readings never manufacture an Inside state.
- Exit delay is zero. Distinct confirmed changes are queued in observation order;
  duplicate/out-of-order fixes and consecutive equal classifications are ignored.
- Pending observations, confirmation state and attempted-send markers persist in
  AsyncStorage, scoped to the current staff ID and actual review ID. Tokens are
  never stored in the outbox or printed in diagnostics.
- One writer is shared across unmount/reopen. In-flight acknowledgements persist
  after unmount; detached screens receive no callbacks, timers stop, and further
  sends wait for attachment. Review/session changes select their own outbox.
- With backend idempotency, temporary failures retry the same observation after
  1, 2, 4, 8, 16 and then 30 seconds. Permanent failures pause the queue and show a
  message in Work & Location Logs. Login/reopen can resume after the cause is fixed.
- Without backend idempotency, a successful first attempt works. An ambiguous
  failure or interrupted attempt pauses instead of risking another insert. Reopen
  reconciles request keys already present in the loaded activity logs. Deploy the
  migration and reopen to safely replay unresolved attempts.
- Buffered/retried coordinates are historical observations that were fresh when
  accepted, not newly sampled positions. The migration retains their actual GPS
  time in `event_time`. It never substitutes coordinates or reclassifies old fixes.
- Confirmed saves trigger activity refresh. Refresh errors are displayed and do
  not retry the insert. Append-only logs are merged by ID so overlapping refreshes
  cannot hide a newer event; display order remains ascending by event time.

The existing 25m accuracy ceiling and radius uncertainty envelope are preserved.
For a 10m circle, Inside requires `distance + accuracy <= 10`; Outside requires
`distance - accuracy > 10`. Otherwise the assessment is uncertain. This means
Inside may be impossible until the iPhone reports accuracy better than 10m.

Foreground tracking uses the documented SDK 57 watcher contract:
[Expo Location SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/location/#locationwatchpositionasyncoptions-callback-errorhandler).
That earlier foreground-only investigation is superseded for background tracking
by [the background tracking fix](background-zone-tracking.md). The current native
task processes and durably queues observations; it no longer contains an upload
TODO. Use an installed native build for locked-screen tests.

## Deploy the migration

1. In the Supabase SQL Editor, inspect and save the current live definition:

   ```sql
   select pg_get_functiondef(
     'public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text)'::regprocedure
   );
   ```

2. If not already deployed, run the complete contents of
   `supabase/migrations/202610150001_mobile_zone_event_idempotency.sql` once in the
   intended Supabase project. It is transactional and stops if the expected live
   signature/result or saved implementation is unexpected. It assumes the existing
   `_mobile_session_context` and `_mobile_review_accessible` helpers used by the
   mobile SQL in this repository/sibling project exist; inspect them on the target.
   Do not replay the older success-only migration over the live function.
3. Then run `supabase/migrations/202610150002_mobile_zone_fractional_timestamps.sql`.
   If 001 is already installed, apply only 002. The follow-up updates only the
   known request-key parser and capability flag, preserving live validation and
   grants. It supports both integer and fractional timestamps and can be rerun.
4. Verify:

   ```sql
   select public.mobile_zone_event_capabilities();
   -- Expected: {"idempotency_version": 1, "fractional_timestamps": true}
   ```

The migration copies the **live** function to a non-publicly-executable helper,
preserving its existing validation for new inserts. The public wrapper retains
its owner and existing execution grants, authenticates/authorizes replays, and
serializes requests by review/staff. A unique key on review/staff/observation
prevents retry duplicates. It returns the inserted ID for either older or newer
base response contracts. RLS and table write permissions remain in place.

The seven input parameters do not change. The request key is carried in `p_note`
as `zone_event_key=v1:<GPS timestamp>:<inside|outside>`. Existing clients without
that marker still delegate to the validated implementation. The saved helper is
the previous live implementation: future backend validation changes must update
that helper as well as any wrapper checks.

Native timestamp precision is preserved in request keys and pending observations;
for example `v1:1792060763933.834:inside`. The client only enables retries if the
server advertises `fractional_timestamps: true`. A server with only migration 001
can save a first attempt, but its integer-only parser cannot safely deduplicate a
fractional key. Apply 002 and reopen Timesheet before testing network retries.

## Exact verification SQL

Run in the Supabase SQL Editor. `job_review_id` identifies which current test
Timesheet produced each row; no historical review ID is hardcoded.

```sql
select l.id as log_id, l.job_review_id, l.staff_id,
       l.event_type, l.event_time, l.inside_zone,
       l.latitude, l.longitude, l.note
from public.job_activity_logs as l
join public.job_reviews as r on r.id = l.job_review_id
join public.projects as p on p.id = r.project_id
where p.code = 'PRJ-DC-ASP-001'
  and l.event_type in ('zone_enter', 'zone_exit')
order by l.event_time asc, l.id asc;
```

After migration, check retry duplicates:

```sql
select job_review_id, staff_id, mobile_zone_event_key, count(*)
from public.job_activity_logs
where mobile_zone_event_key is not null
group by job_review_id, staff_id, mobile_zone_event_key
having count(*) > 1;
-- Expected: zero rows.
```

## Physical iPhone / Expo Go test

1. Deploy and verify the migration above. Start Metro with `npx expo start`, open
   the matching Expo Go version on the iPhone, and sign in with a valid worker.
2. Enable Precise Location and foreground location access. Confirm the test project
   is configured at latitude `7.40477257473834`, longitude `80.6126318871975`, radius
   10m; these values are test instructions, never production code constants.
3. Outdoors near the site centre, wait for a confirmed Inside reading, then start
   the job and open its active Timesheet. Keep Expo Go visible and the phone awake.
4. Verify `[GPS FIX RECEIVED]`, `[ZONE ASSESSED]` and `[ZONE LOGGER STATE]` show a
   fresh fix, the expected assessment, `hasToken: true`, the actual review ID and
   eventually `reason: ready`. Initializing is temporary; missing session is an
   actionable failure. Unknown saved sign-in location can produce an initial
   entry event when the first real Inside observation establishes the state.
5. Walk far enough outside that `distance - accuracy > 10m`. Expect the sequence
   `[ZONE TRANSITION DETECTED]` → `[ZONE RPC REQUEST]` → `[ZONE RPC RESPONSE]` with
   `success: true` and a log ID → `[ZONE EVENT SAVED]`. Verify one new `zone_exit`
   row for this review and **Zone Exit — Outside** in Work & Location Logs.
6. Return near the centre and wait until `distance + accuracy <= 10m`. Expect one
   `zone_enter` row and **Zone Entry — Inside**. An uncertain fix should produce
   neither event; do not enlarge the radius or ignore accuracy to force success.
7. Stay still, then close/reopen Timesheet at the same location. Verify no duplicate
   transition is added. Sign In and any break entries must remain visible in order.
8. While GPS still works, temporarily interrupt network access, cross a confirmed
   boundary, then restore connectivity. After migration the same request key must
   eventually save once. Repeat with a quick exit/entry and with Timesheet reopening
   during a pending request. Inspect the SQL and diagnostics for each observation.
9. If any step fails, capture all checkpoint lines through `[ZONE EVENT FAILED]`
   and the SQL result for the actual review. Never capture or share session tokens.

## Local verification

`node --test tests/zone-logging.test.cjs` exercises the actual queue, hook effects
through a small effect driver, GPS assessment and RPC service with mocked native
and network boundaries. It is not a device rendering test.

The optional migration tests use isolated PostgreSQL via PGlite, installed as a
temporary test tool outside this app. Point `ZONE_SQL_PGLITE_PATH` to that package
directory and run `node --test tests/zone-logging-migration.test.cjs`. They test
both live response contracts, duplicate replay, payload collision, auth/access
rejection, preserved extra live validation, observation time, grants and RLS.
They do not verify the target database's helpers/schema or true concurrent
connections; PGlite uses one connection.

Actual local command results are saved in `docs/zone-logging-test-results.txt`.
`docs/zone-logging-save-attempt.txt` contains a real execution of the client save
path against a **mocked** Supabase response, clearly labelled as such. Live RPC
response logs, physical iPhone acceptance and target migration deployment remain
unverified.

## Files changed for this fix

| File | Change |
| --- | --- |
| `src/hooks/useZoneActivityLogger.ts` | Buffered initialization, durable staff/review queue lifecycle, fresh-fix validation and prerequisite diagnostics. |
| `src/services/zoneTransitionQueue.ts` | Serial outbox, persisted attempts/acknowledgements, duplicate suppression, safe retries and detach/reopen handling. |
| `src/services/gpsAuditService.ts` | Seven-parameter RPC, token retrieval, response validation, stable keys, retry capability and sanitized diagnostics. |
| `src/services/gpsService.ts` | Reject invalid latitude/longitude before geofence assessment; retain existing accuracy logic. |
| `src/utils/zoneActivity.ts` | Evidence-based saved baseline, request-key extraction and explicit event labels including Unknown. |
| `app/jobs/[jobId]/timesheet.tsx` | Enable only after active review loading, reset old observations, assess diagnostics, refresh/error handling, merged logs and labels. |
| `supabase/migrations/202610150001_mobile_zone_event_idempotency.sql` | Compatible idempotency wrapper retaining live validation and access controls; not deployed. |
| `supabase/migrations/202610150002_mobile_zone_fractional_timestamps.sql` | Follow-up accepting native fractional timestamp keys; applicable after 001 without replaying it. Not deployed here. |
| `tests/zone-logging.test.cjs` | Client, hook lifecycle, accuracy, retry, crash and RPC regression tests. |
| `tests/zone-logging-migration.test.cjs` | Optional isolated PostgreSQL migration smoke tests. |
| `docs/zone-logging.md` | Findings, limits, deployment, SQL verification and iPhone test procedure. |
| `docs/zone-logging-test-results.txt` | Captured local verification output. |
| `docs/zone-logging-save-attempt.txt` | Sanitized mocked save-path trace. |

Other edits already present in the working tree were retained.
