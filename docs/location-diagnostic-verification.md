# Location diagnostic fix: implementation and device verification

Compared on 22 October 2026 against the **working tree**, including its existing
uncommitted tracking, authentication, history and Supabase changes. The ZIP was
extracted outside the repository and treated as a candidate diff. Its README was
reference material, not an instruction to replace files. All candidate changes
were compatible: the GPS ceiling, previous-baseline ordering and stale
measurement labels. No whole-file replacement, dependencies, signing changes,
native project generation, database deployment or credential changes were made.

## Fixed behavior

- Assessments and valid-reading diagnostics use the previous movement baseline.
  The new baseline is assigned only after those decisions. Teleports cannot
  advance the valid-fix time or replace the previous baseline.
- Movement baselines accept accuracy up to 75 m, matching radius-zone exit
  evidence. Inside authorization still requires accuracy at most 25 m and the
  entire accuracy envelope inside the zone. Polygon decisions retain their
  stricter accuracy and boundary checks.
- Timesheet distance and accuracy expire after 30 seconds, even without new GPS.
  Diagnostics label numeric measurements as the last observation. A recently
  received callback cannot make an old observation current.
- A successful start retains its actual, strictly verified GPS fix long enough
  to establish an Inside queue baseline for the returned review when server logs
  provide no confirmed zone. The response project/occurrence must match the
  request. Existing persisted observations and later server zone events retain
  precedence. Baseline establishment writes no `zone_enter` or `zone_exit`, and
  does not fabricate a native callback or observation time. Unknown historical
  sign-ins without GPS evidence remain unknown.
- Repeated/out-of-order confirmed observations are diagnosed without consuming
  events twice. Newer uncertain diagnostics do not consume the queue watermark
  needed by older, delayed native transitions.

## Headless callback trace

`app/_layout.tsx` imports `backgroundLocationService.ts`, which defines
`zevvers-active-shift-location` at module scope. No React view or hook must mount
to execute its TaskManager callback:

1. `TaskManager.defineTask` passes `data.locations`, the error code and the actual
   execution app state to `processBackgroundLocations` / `processTrackingLocations`.
2. The service loads `zevvers_active_shift_v1` from AsyncStorage. That saved active
   job contains staff, review, project, occurrence, shift start and zone geometry.
   It checks the persisted mobile staff/session before processing. It does not
   depend on screen state or a network fetch to retrieve this context.
3. Callback receipt time is stored separately before processing. Samples are
   sorted by GPS observation time and assessed using `assessRecordedWorkZone`.
   Delayed observations from this shift remain historical evidence; pre-shift,
   invalid/future, implausible, inaccurate and uncertain samples cannot invent
   transitions.
4. `getSharedZoneQueue` opens the existing staff/review outbox.
   `ZoneTransitionQueue.observe` compares each confirmed state to its last
   observed/pending state. First unknown confirmation sets a baseline; Inside to
   Outside queues an exit; Outside to Inside queues an entry. Every accepted
   observation and pending transition is persisted before network work.
5. `syncTrackingEntry` checks retry support and drains the same queue.
   `zoneEventStore` calls `logZoneTransition`, which obtains the current token
   and calls the existing **`mobile_log_zone_event`** RPC with its existing seven
   arguments. Original fractional observation timestamps remain in idempotency
   keys and are not replaced by upload times.
6. Success requires the existing success/log-id contract. Upload attempts,
   success/failure completion, pending events and acknowledged times persist in
   the outbox. A failed/ambiguous upload retains the event. Replay is permitted
   only when the existing backend capability advertises safe idempotency.

The active job is cached locally, so callbacks can collect offline. On application
restore, `mobile_refresh_timesheet` independently validates the saved review and
stops tracking for an expired/unauthorized session or a completed review. This
task did not contact or validate the deployed Supabase project.

## Persistent diagnostics in the app

Open **Timesheet → Show Tracking Diagnostics**. It displays native start/stop
times; native and foreground callback times; the last GPS observation and valid
fix time; actual accuracy and distance; historical confirmed zone and fresh
current assessment; last rejected reading, reason and times; pending count;
upload attempt/completion/outcome; acknowledged upload time; errors; and installed
app version/build. The ordinary tracking card also shows Low Power Mode and
whether observations are stale.

- Active observations/rejections: `zevvers_active_shift_v1`.
- Confirmed/pending state and upload outcome:
  `zavver_zone_outbox_v1:<staff>:<review>` (existing storage key).
- Native registration start/stop checkpoints:
  `zevvers_native_tracking_checkpoint_v1`. These two times survive shift cleanup;
  no staff identity, coordinates or credentials are stored in this checkpoint.

Start/stop times record successful app calls to the native registration API.
They cannot record an OS termination while JavaScript is not running, and
Registered does not prove recent delivery. Other diagnostics are scoped to the
active shift; logout/finished-shift cleanup clears that active context. Upload
outcomes remain in the existing durable review outbox. No raw native/server
errors or authentication payloads were added to persistent diagnostics.

Screen locking and backgrounding invoke only `pauseForegroundTracking` from the
root lifecycle listener. That removes the fallback watcher, not native tracking.
Root cleanup removes listeners. Timesheet/hook cleanup removes screen listeners
and retains the service-owned queue. Native stop remains reserved for explicit
logout/stop, completed or invalid shifts, authorization changes or invalid zone
configuration. Existing native registration is retained while backgrounded;
options updates and new registration wait for the foreground.

Start/resume actions still pass `getVerifiedInsideGPSFix` before any start or
end-break RPC. It checks permission, current zone geometry, freshness and strict
Inside classification. Viewing an existing review is read-only and does not
start work or end a break, including when viewed outside the site.

## Files changed in this task

| File | Change |
| --- | --- |
| `src/services/gpsService.ts` | Movement baseline accuracy ceiling; strict Inside assessment retained |
| `src/services/backgroundLocationService.ts` | Previous-baseline assessment, rejection and lifecycle diagnostics, start baseline, restored upload diagnostics |
| `src/services/activeTrackingContext.ts` | Persist and validate the last rejected reading |
| `src/services/nativeTrackingCheckpoint.ts` | New serialized persistent native lifecycle checkpoint |
| `src/services/timesheetService.ts` | Carry verified start evidence and check returned project/occurrence |
| `src/services/zoneTransitionQueue.ts` | Persist upload attempts/outcomes and expose confirmed observation watermark |
| `src/services/zoneEventStore.ts` | Validate backward-compatible optional upload diagnostics |
| `src/utils/trackingDiagnostics.ts` | Display all checkpoints with historical measurement labels |
| `src/components/GpsTrackingStatus.tsx` | Keep diagnostic access when stopped |
| `app/jobs/[jobId]/timesheet.tsx` | Expire distance/accuracy and retain stopped diagnostic card |
| `tests/background-tracking.test.cjs` | Sign-in, coarse baseline, rejection, lifecycle, offline outcome and delayed-batch regressions |
| `tests/gps-quality.test.cjs` | GPS movement baseline ceiling limits |
| `tests/timesheet-loading.test.cjs` | Verified GPS evidence reaches activation |
| `tests/history-activity-and-diagnostics.test.cjs` | Historical measurement label expectation |
| `tests/helpers/load-ts.cjs` | Compile TSX for actual root/screen logic tests |
| `tests/timesheet-gps-display.test.cjs` | Render real Timesheet GPS rows before expiry, after expiry and after recovery |
| `docs/location-diagnostic-verification.md` | This report and device procedure |

## Local checks

```powershell
npx tsc --noEmit
npx expo lint
$env:ZONE_SQL_PGLITE_PATH = Join-Path $env:TEMP 'zevvers-sql-test-tools/node_modules/@electric-sql/pglite'
node --test tests/*.test.cjs
```

The PostgreSQL test dependency already exists outside this repository; it was
not added to the app. Local checks exercise the real TypeScript services, queue,
RPC adapter, hooks, root lifecycle and Timesheet display using mocked OS/network
boundaries, plus the existing PostgreSQL migration fixtures. They cannot prove
physical iOS delivery, installed IPA configuration or production Supabase state.

Final results on 22 October 2026: **124 passed, 0 failed, 0 skipped**; TypeScript
passed; Expo lint exited successfully with 0 errors and one existing
`react-hooks/exhaustive-deps` warning at `app/jobs.tsx:156`. Eight tests were added
for this task. Full runner output is also saved outside the repository at
`$env:TEMP/zevvers-location-tests-20261022.txt`.

## Exact physical iPhone verification procedure

1. Build this working tree with the existing iOS profile, for example
   `npx eas-cli@latest build --platform ios --profile adhoc`, and install the
   resulting IPA on an already registered physical iPhone. Use the existing
   credentials. Record the app version/build shown in diagnostics. Expo Go is
   unsuitable for this test. Do not test an older installed IPA.
2. Verify the deployed retry backend separately with the existing authenticated
   tooling: `mobile_zone_event_capabilities` must return
   `idempotency_version: 1` and `fractional_timestamps: true`. Its zone logging
   RPC must return `success: true` with `log_id`. Do not put tokens in screenshots
   or shared logs. If capabilities are absent, expect ambiguous retries to block
   safely; do not interpret that as permission to duplicate events.
3. In iOS Settings → Privacy & Security → Location Services → Zevvers, enable
   **Always** and **Precise Location**. Keep Location Services on. Begin with Low
   Power Mode off. Use an assigned, known site/zone in open sky; record its radius
   and the shown horizontal accuracy. For a 10 m radius, entry needs accuracy
   below 10 m near the centre; being at the centre with ±40 m cannot prove Inside.
4. While clearly inside, start the project normally. Immediately open Tracking
   Diagnostics **before walking**. Expect Registered, a native start timestamp
   and last confirmed zone Inside, with no fabricated Zone Entry row. It is valid
   for last native callback/GPS observation to remain absent until iOS delivers
   one. Wait for a fresh actual callback before the movement test and note its
   observation time. Repeated inside readings must add no zone events.
5. Lock the phone using the side button. Walk at least 100–150 m away for a 10 m
   zone and remain outside for 2–3 minutes. Return near the centre and remain
   there for another 2–3 minutes. Exit evidence must satisfy
   `distance - accuracy > radius` and accuracy ≤75 m; return evidence must satisfy
   `distance + accuracy <= radius` and accuracy ≤25 m. Unlock and inspect the
   Timesheet. With those actual samples, expect exactly one Zone Exit followed
   by one Zone Entry, original observation times, zero pending events when online,
   a successful upload checkpoint and no native stop between them. GPS timing is
   controlled by iOS; dwell time is a test interval, not a delivery guarantee.
6. Repeat step 5 after navigating away from Timesheet to another app screen, then
   after switching to another app before locking. Return to Timesheet and compare
   native start/stop timestamps and callback times. Navigation/unmount/lock must
   not add a stop checkpoint. Do not swipe Zevvers away in this test.
7. Disable internet using cellular-data and Wi-Fi settings while leaving Location
   Services enabled. Repeat the exit/return route. Reopen Timesheet still offline:
   look for pending transitions and a failed/unacknowledged upload outcome. Relaunch
   while offline to verify that pending evidence and failure survive. Re-enable
   internet, reopen Zevvers or tap Retry Tracking; expect pending count zero,
   successful upload and one copy of each event in order. Original GPS times
   must survive retry. Do not finish the shift until its pending queue is empty.
8. Test staleness by removing location availability temporarily (or observing a
   genuine delivery gap). After 31 seconds without an observation, Timesheet
   distance and accuracy must read **Stale — waiting for GPS**, and current zone
   must become Unknown/unverified. Callback receipt alone must not refresh old
   GPS. Restore permission/location and tap Retry Tracking. This permission-change
   test is separate from lock/navigation continuity.
9. Outside the site, attempt a new project start and ending a break. Both must
   reject without a start/resume RPC. Near an uncertain boundary, with poor
   accuracy or with permission denied, the actions must also fail closed. Return
   clearly inside with good accuracy and verify the legitimate action succeeds.
10. Repeat the route with Low Power Mode on and record callback/observation gaps.
    Test force-quit separately: swipe the app away, walk away/back, then reopen.
    No events may be invented for an unobserved excursion. On a valid active
    review, foreground restore should re-register collection. Finally complete
    the shift online, verify a stopped checkpoint, then reopen the app and verify
    tracking does not restart for the completed review. Logout must also stop it.

If a movement test fails, compare: no callback → native delivery/configuration;
callback with no usable sample → timestamps/accuracy/rejection reason; confirmed
crossing with pending queue → connectivity/session/retry capability; acknowledged
upload without a visible row → backend/history presentation. Preserve evidence
from before tapping Retry Tracking so the restart does not obscure the incident.

## Remaining native iOS limitations and references

- Always permission and a native binary containing `UIBackgroundModes: location`
  are required. The current app config/plugin already declares this; local tests
  cannot inspect the installed binary.
- Continuous background GPS stops after user termination. This app uses continuous
  updates, not region monitoring for relaunch. Do not assume geofencing restart
  behavior applies to this task.
- Requested Highest accuracy, Fitness activity and disabling automatic pauses
  do not promise exact accuracy or callback cadence. iOS scheduling, power saving,
  suspension and reception can create gaps or delayed batches. No app code can
  reconstruct crossings that were never observed.
- A registered task and historical Inside baseline are diagnostic evidence, not
  current authorization. Strict fresh Inside verification remains mandatory for
  actions that start/resume work.

Sources checked against the installed Expo SDK 57:
[Location](https://docs.expo.dev/versions/v57.0.0/sdk/location/),
[TaskManager](https://docs.expo.dev/versions/v57.0.0/sdk/task-manager/), and the
[Expo documentation index](https://docs.expo.dev/llms.txt).
