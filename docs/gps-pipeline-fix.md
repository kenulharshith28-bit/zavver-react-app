# Active-job GPS pipeline follow-up — 22 October 2026

Implemented against the current SDK 57 repository, including the earlier GPS and
resume merge. Existing native task registration, signing configuration, authorized
RPCs, retry keys and original event timestamps were retained. Apple signing
credentials were not edited. No production database writes were performed.

## Confirmed code findings and fixes

These findings explain failure paths in code and missing presentation. They do
not establish which path affected a particular iPhone without its runtime trace.
Line references below point to the corrected current source.

| Finding before this follow-up | Fix and reference |
| --- | --- |
| Native processing awaited Supabase/capability requests inside the same exclusive operation used to accept the next callback. Later observations could wait behind a slow upload or restore. | Serialize local state/storage separately from uploads. `src/services/backgroundLocationService.ts:60`, `:296`, `:315`, `:396`. Tests hold an upload/restore unresolved and verify the next callback becomes durable first. |
| A null previous zone compared unequal to both Inside and Outside, producing an event on the first known position. | First confirmation becomes a durable baseline without a crossing. `src/services/zoneTransitionQueue.ts:97`. A subsequent genuine change creates one event. |
| An unspecified state during capability refresh could clear a known sign-in baseline before the first observation. | Null reconciliation no longer erases known state. The baseline is persisted before starting collection. `src/services/zoneTransitionQueue.ts:85`, `src/services/backgroundLocationService.ts:281`. |
| Queue observation swallowed storage failure; native processing could continue checkpointing a sample whose transition was not stored. | Storage failure rejects observation processing. The callback cannot advance its context checkpoint beyond that failed write. `src/services/zoneTransitionQueue.ts:107`, `src/services/backgroundLocationService.ts:389`. |
| Foreground fallback depended on Timesheet mounting. The screen also maintained a second GPS watcher even when the native task already owned observations. | The service owns foreground fallback and native processing. Timesheet reads shared state and subscribes to save notifications. `src/services/backgroundLocationService.ts:153`, `app/jobs/[jobId]/timesheet.tsx:213`, `:358`. |
| History's Timesheet timeline used sign-in, breaks and sign-out, while ignoring `detail.activityLogs`. Saved GPS events were therefore invisible there. | Added a separate Work & Location Logs section rendering every activity row returned by the existing authenticated RPC, sorted by original time with seconds shown. `app/history/[reviewId].tsx:317`, `:401`, `src/utils/historyActivity.ts:5`. |
| An old restore response or delayed native sample could affect newer lifecycle/foreground state once network work was separated. | Lifecycle revision checks discard stale restore responses; observation time, rather than callback arrival, selects the latest zone. `src/services/backgroundLocationService.ts:434`. Regression tests cover both cases. |
| Diagnostics did not include distance, installed native build, valid-observation time or explicit sync outcome. | Added an expandable internal diagnostics section and persisted observation evidence. `src/utils/trackingDiagnostics.ts:8`, `src/components/GpsTrackingStatus.tsx:47`. |

The guide's example of **6 m distance ±5 m accuracy in a 10 m radius** remains
Uncertain: the uncertainty envelope overlaps the boundary. That is not a defect
and has an explicit regression test. The older TODO-only background service is
not the current repository's implementation.

## Background implementation

```mermaid
flowchart TD
  N[Expo native location task] --> P[Shared observation processor]
  F[Service-owned foreground fallback] --> P
  P --> V[Validate real time, coordinates, accuracy and movement]
  V --> G[Assess configured zone]
  G --> Q[Persist baseline or ordered transition outbox]
  Q --> C[Checkpoint observation diagnostics]
  Q --> S[Single upload writer, outside observation lock]
  S --> R[Session-validated mobile_log_zone_event]
  R --> A[Persist acknowledgement]
  C --> UI[Timesheet and internal diagnostics]
  A --> UI
```

- The existing task `zevvers-active-shift-location` remains defined at module scope
  and imported by `app/_layout.tsx` at startup. Active-review context is stored
  before collection starts and survives suspension/restart.
- Native options remain Highest accuracy, 5 m distance, iOS Fitness, automatic
  pausing disabled and the background indicator enabled. Older registrations
  missing the indicator are refreshed while foregrounded. Android uses the
  existing 10-second hint and foreground-service notification. No fixed iOS
  update frequency is assumed and no background polling timer was added.
- Existing `app.json` already has iOS location background mode, permission text,
  and Expo location background/foreground-service plugins. It needed no change.
- If native tracking is unavailable but foreground permission is granted, one
  service-owned foreground watch uses the same processor and outbox. It runs only
  while the app is active, stops when the app leaves the foreground, and is removed
  when native collection takes over. It cannot provide locked-phone coverage.
- Native registration owns observations whenever it is available. Removing the
  Timesheet watcher avoids consuming timestamps ahead of a delayed native batch.
- Local observation persistence no longer waits for an in-flight zone upload or
  server restore response. Native tasks still await synchronization attempts after
  recording their observations; the queue keeps one upload writer per review.
- Logout stops both collectors and clears active context; successful completion
  stops them after pending events are acknowledged. Failed completion retains
  tracking. Expired sessions/confirmed closed reviews stop collection. Late
  foreground callbacks and stale restore replies cannot reopen or stop a newer
  activation incorrectly.

## Zone classification and state

The earlier conservative policy is retained:

| Radius-zone rule | Result |
| --- | --- |
| Accuracy <=25 m and distance + accuracy <= radius | Confirmed Inside |
| Accuracy <=75 m and distance - accuracy > radius | Confirmed Outside |
| Envelope overlaps the boundary, or quality is insufficient | Uncertain |
| Missing/invalid zone, coordinates or live timestamp | Unavailable |

Polygon geometry retains its existing 25 m ceiling and boundary/holes handling.
Strict Inside verification for new job starts and break resume remains unchanged.
Delayed native samples are checked against their actual observation time and shift
start; they do not prove current position. Stale current-zone labels become Unknown.

Uncertain/unavailable samples do not change the confirmed transition state.
The outbox's pending tail represents the latest confirmed observed zone, even
before an upload acknowledges it. The UI therefore distinguishes a confirmed
observation from sync acknowledgement. An unknown first observation establishes
only a baseline, rather than inventing an earlier exit or entry.

## Queue, RPC and database contract

Each observation mutation persists one outbox snapshot containing confirmation,
the observation watermark and pending transitions before it can be uploaded.
The persisted pending tail and last acknowledged state form the crash recovery
protocol. Attempt markers precede requests. Acknowledgements persist before an
event is considered delivered. Original coordinates, accuracy, fractional GPS
timestamp and `v1:<timestamp>:<state>` key are reused for retries.

`mobile_log_zone_event` still receives its original seven parameters and uses the
current mobile session. Staff identity is checked again before sending. No direct
activity-table inserts or privileged keys were added to the mobile app.

No new SQL migration was necessary. Existing migrations
`202610150001_mobile_zone_event_idempotency.sql:127` and
`202610150002_mobile_zone_fractional_timestamps.sql:31` preserve observation time
in `event_time`, validate/scoped-deduplicate requests and advertise fractional-key
retry support. Existing SQL tests pass against local PGlite. This does **not**
verify the production migration state or deployed History RPC completeness.
The History UI now displays all activity rows that its authorized RPC returns.

## Internal diagnostics

Open **Show Tracking Diagnostics** on the tracking card. It includes foreground
collection and permission, background collection/permission, native registration,
last GPS callback receipt, last valid GPS observation, reported accuracy, distance
from project centre, latest confirmed observed zone, current zone, pending count,
sync state/error, last acknowledged sync, last tracking error and installed native
app version/build. Callback receipt is kept distinct from observation time.

Valid-observation time means a real, plausible, time/coordinate-valid observation
with reported accuracy <=75 m; it does not imply confirmed Inside. The stricter
movement baseline remains separate. Old saved contexts remain readable because
the new fields are optional. Missing distance/build values stay explicitly unknown.
The diagnostics mapper exposes an explicit field list and does not serialize
tokens, arbitrary native/server errors or the full tracking context.

## Exact files changed in this follow-up

- `src/services/backgroundLocationService.ts`
- `src/services/activeTrackingContext.ts`
- `src/services/zoneTransitionQueue.ts`
- `src/hooks/useZoneActivityLogger.ts`
- `src/components/GpsTrackingStatus.tsx`
- `src/utils/trackingDiagnostics.ts` (new)
- `src/utils/historyActivity.ts` (new)
- `src/utils/zoneActivity.ts` (shared label accepts the History activity shape)
- `app/_layout.tsx`
- `app/jobs/[jobId]/timesheet.tsx`
- `app/history/[reviewId].tsx`
- `package.json`, `package-lock.json` (SDK-compatible expo-application for the
  actual installed build version; retained the npm 10 transitive peer lock repair)
- `scripts/verify-mobile-fixes.ps1` (validates the lock with EAS's npm 10.9.8)
- `tests/background-tracking.test.cjs`
- `tests/zone-logging.test.cjs`
- `tests/gps-quality.test.cjs`
- `tests/history-activity-and-diagnostics.test.cjs` (new)
- `docs/background-zone-tracking.md`, `docs/zone-logging.md` (current-flow pointers)
- `docs/gps-pipeline-fix.md` (this report)

`gpsService.ts`, `gpsAuditService.ts`, `zoneEventStore.ts`, `timesheetService.ts`,
`app.json`, `eas.json`, Supabase migrations and signing credentials were inspected
and retained unchanged in this follow-up. Existing unrelated local work remains.

## Automated verification

- Expo dependency compatibility: passed (`npx expo install --check`).
- TypeScript: passed (`npx tsc --noEmit --incremental false`).
- Expo lint: passed (`npx expo lint --no-cache`), zero errors and one pre-existing
  `app/jobs.tsx:156` hook-dependency warning.
- Full repository suite: **116 passed, zero failed/skipped**. This includes local
  PGlite SQL integration tests through `ZONE_SQL_PGLITE_PATH`, plus mocked native,
  storage and Supabase boundaries. It is not physical iPhone testing.
- npm **10.9.8** macOS arm64 clean-install dry run: passed. npm 11 pruned two
  transitive peer entries during Expo installation; those existing entries were
  restored and checked using the builder's npm version before cloud submission.

Coverage includes Inside/outside/Inside, uncertainty between crossings, unknown
baseline, duplicate/out-of-order/fractional/delayed batches, offline replay, cold
restart, expiry, completion/logout, 5–75 m accuracy in a 10 m radius, no observation
during a trip, storage failure, slow save/restore, fallback/native handover, stale
restore replies, receipt/observation clock separation, History row preservation,
diagnostics redaction and stale labels.

## Physical iPhone verification checklist

1. Install the new Ad Hoc IPA on a device included in its provisioning profile.
   Record the installed version/build from Tracking Diagnostics. Enable Always
   and Precise Location and verify a native task is registered.
2. Outdoors, start a real authorized shift with confirmed Inside GPS in a 10 m
   project zone. Starting with overlapping/uncertain GPS must be rejected.
3. Switch to another app, walk 50–100 m outside, remain there, then return. Repeat
   with the phone locked. Compare callback receipts, original observation times,
   confirmed state, pending count and saved zone_exit/zone_enter rows.
4. Repeat offline. Reconnect and verify ordered upload with original times and
   no duplicate event keys. Reopen the completed History record and check Work &
   Location Logs shows the saved crossings, including seconds.
5. Test uncertainty near the boundary. A 6 m ±5 m observation in a 10 m zone is
   Uncertain; it must not reset the previous confirmed zone or fabricate an event.
6. Deny background permission while retaining foreground access. Verify service
   fallback while the app is open, an explicit background-coverage warning, and
   fallback shutdown on backgrounding. Restore Always access and confirm exactly
   one native producer takes over.
7. Check expired session, logout and successful completion stop collection.
   Pending offline events must prevent completion until acknowledged. Failed
   completion must retain tracking. Ending a break Outside must be rejected.
8. Repeat locked/offscreen trips with Low Power Mode on and off. Record battery
   use and delivery gaps; no battery saving or fixed cadence is promised.
9. Relaunch after suspension and test a period with no delivered fixes. Old GPS
   must stay historical/Unknown as it ages. An unobserved trip must not produce
   reconstructed exit/return events.

## Remaining limits and rebuild

No physical iPhone, real locked-screen walk, battery measurement or live staff
session was available. Actual GPS delivery, RPC deployment and real request timing
still require device/backend validation. A 10 m zone can remain uncertain indoors
even with these code fixes. iOS may delay/suspend delivery; force-quit, disabled
services, missing permissions and poor signal can prevent observations. Neither
Highest accuracy nor a distance/interval hint guarantees precision or cadence.
When no observation was delivered, its movement history cannot be reconstructed.

Exact rebuild command:

```powershell
npx eas-cli@latest build --platform ios --profile adhoc --clear-cache
```

The automated submission uses the same command with `--non-interactive --no-wait`
and the existing local credentials. Cloud result/install link is recorded below
when available. No Apple signing credential changes are required by this fix.

References: [Expo SDK 57 Location](https://docs.expo.dev/versions/v57.0.0/sdk/location/),
[TaskManager](https://docs.expo.dev/versions/v57.0.0/sdk/task-manager/),
[Application build version](https://docs.expo.dev/versions/v57.0.0/sdk/application/),
[Apple background location delivery](https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background).

## Final cloud build result

EAS build **07ad3a37-3640-4b8f-ab10-a7139bc3491e** finished successfully after
the final callback receipt validation fix. It includes the source covered by the
116-test suite above. Cloud npm installation, Expo Doctor, native generation,
CocoaPods, JavaScript bundling, native archive compilation and signing/export passed.

- [Install page / QR code](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/07ad3a37-3640-4b8f-ab10-a7139bc3491e)
- [Download the signed IPA](https://expo.dev/artifacts/eas/yQEj39rLg3_pGsLXgAF-zZPJNhjfkZvU-VWRGdBQc3U.ipa)

The earlier in-progress build was superseded and canceled. Use the build linked
above for the physical iPhone checklist. A successful cloud build does not prove
locked-screen GPS delivery or the production Supabase migration state.
