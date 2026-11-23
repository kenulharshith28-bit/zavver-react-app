# GPS and Timesheet resume merge — 22 October 2026

Compared the candidate ZIP's README and changes.patch with the working repository.
Merged compatible behavior into the current files; no ZIP replacement files were
copied over newer source. Existing unrelated local edits were retained.

## Behavior and files changed in this pass

| Files | Change |
| --- | --- |
| `app/jobs/[jobId]/timesheet.tsx` | Starts Timesheet, zone and session requests together with allSettled; shares the responses with tracking; retains the returned review ID for focus/retry loading. |
| `src/services/timesheetService.ts` | Reuses shared zone/session promises instead of a second zone fetch. Existing reviews use the current session-validated read-only loader. New starts verify Inside immediately before the start RPC. Ending a break verifies Inside before its RPC. |
| `src/utils/requestTiming.ts` | Logs operation, duration and fulfilled/rejected outcome for initialization, Timesheet, session, work zone, start/refresh RPC, start GPS and tracking activation. Metrics exclude payloads and errors. |
| `app/jobs/[jobId].tsx` | Uses verified recent GPS on Start, fails closed for missing zones, and supplies the existing review ID when viewing a Timesheet. Existing-review navigation is disabled without that ID. |
| `app/jobs/[jobId]/inspection/[type].tsx` | Preserves the review ID when returning to the Timesheet, avoiding a mutating start request. |
| `src/services/gpsService.ts` | Reuses the latest foreground observation only while <10 seconds old, not future-dated and still Inside the current zone; checks services/permissions. A newer Outside/uncertain observation replaces the old cache. Radius-only Outside permits <=75 m accuracy with distance minus accuracy strictly greater than radius. Inside and polygon decisions keep the 25 m ceiling. |
| `src/hooks/useZoneActivityLogger.ts`, `src/services/zoneEventStore.ts` | Foreground validation and durable outbox restore accept confirmed Outside up to 75 m; Inside remains <=25 m. Existing authorization, storage keys and idempotency are retained. |
| `tests/gps-quality.test.cjs`, `tests/zone-logging.test.cjs`, `tests/background-tracking.test.cjs`, `tests/timesheet-loading.test.cjs` | Classification, cache expiry/invalidation, concurrent loading, direct-route guards, break resume, foreground logging and coarse native offline restart/replay coverage. |
| `package.json`, `package-lock.json` | SDK-compatible patch updates through expo install: Expo 57.0.31, @expo/ui 57.0.26, expo-location 57.0.22, expo-network 57.0.3, expo-router 57.0.29, expo-sharing 57.0.24. Repaired two missing transitive peer lock entries required by EAS npm 10; no direct dependency was added. |
| `.easignore` | Excludes app.zip, src.zip and supabase.zip from cloud build uploads. |
| `docs/gps-accuracy.md`, this document | Updates the accuracy policy and records results/limits. |

“Resume Job” reopens an already-running review without creating a sign-in or
ending a break. Viewing its logs outside is allowed so exits remain inspectable.
Starting a job and resuming from a break require a verified Inside observation.
Direct new-start navigation runs the same location guard in the service, rather
than relying on the Start button alone. Failed starts do not send the start RPC.

## Resume timing before and after

Device/server timings before and after are **not measured** in this environment.
No claim is made that a multi-minute backend RPC has been fixed.

Previously, initialization awaited the start/load RPC, a service-level work-zone
read and tracking activation, then made another work-zone read alongside a session
read. Now active-review RPC/loading, zone and session begin together, and tracking
uses the same zone response. The existing read-only review loader also loads the
project/occurrence/role; actual endpoint and network latency must be measured.

The concurrency test holds the zone request unresolved and confirms the read-only
RPC already ran; it then confirms exactly one zone response reaches tracking.
This tests request ordering rather than assuming an artificial millisecond gain.

Use `[RESUME PERFORMANCE]` logs on the same device/network to compare
`initialization`, `timesheet`, `refreshRPC`, `workZone`, `session` and
`trackingActivation`. `initialization` measures settled initialization requests;
React rendering and the separately loaded task list are outside that metric.

## GPS classification checks

| Distance | Accuracy | Radius | Expected and tested |
| --- | --- | --- | --- |
| 2 m | 5 m | 10 m | Inside |
| 15 m | 10 m | 10 m | Uncertain |
| 100 m | 40 m | 10 m | Outside |
| 200 m | 90 m | 10 m | Uncertain |
| 100 m | 75 m | 10 m | Outside |
| 100 m | 75.01 m | 10 m | Uncertain |

Tests also cover exact envelope contact, coarse fixes in larger zones, polygon
ceiling, invalid accuracy, stale/future timestamps, implausible movement, missing
or changed zones, cache expiry, newer contradictory fixes and permission failure.

## Queue and background processing results

The CURRENT `backgroundLocationService.ts` already registers its task at module
scope, restores persisted active-shift context, validates session ownership,
sorts genuine native observations and persists transitions before uploading.
It uses the same outbox as the foreground logger and awaits native-task flushing.
It had no TODO-only callback to replace and was left unchanged in this pass.
The shared assessment and restored-outbox threshold changes automatically apply
to background events.

Automated results confirm coarse Outside survives offline delivery, process
restart and retry with the original timestamp and accuracy. Duplicate samples
do not create another exit; coarse Inside does not create an entry; a subsequent
strict Inside creates one return. Existing tests cover missing/expired sessions,
foreground/native shared writers, slow/failed acknowledgements and logout/finish.
No events are invented for periods without location observations.

## Verification

- `npx expo install --check`: passed after the six compatible patch updates.
- `npx tsc --noEmit`: passed.
- `npx expo lint --no-cache`: passed with one pre-existing hook dependency warning
  at `app/jobs.tsx:156`; zero errors. The cached lint process stalled, so it was
  stopped and the complete uncached check was run successfully.
- `node --test tests/*.test.cjs`: **102 passed, zero failed/skipped**.
- SQL migration tests used the existing isolated local PGlite tool via
  `ZONE_SQL_PGLITE_PATH`; application network boundaries used mocked Supabase.
  No live database changes or production GPS event inserts were performed.
- macOS arm64 lockfile dry run: passed under local npm 11, but that check did
  not detect two missing peers later rejected by EAS npm 10. After repair, the
  same `ci --include=dev --dry-run --os=darwin --cpu=arm64 --ignore-scripts
  --no-audit --no-fund --offline` passed with npm **10.9.8**, both in an isolated
  directory without node_modules and against this workspace. The two restored
  entries are @emnapi/core and @emnapi/runtime 1.11.3, using official npm registry
  metadata, tarball URLs and integrity hashes. No other package version changed
  during that lock repair.

## Remaining validation

No physical iPhone, locked-screen walk, battery or real-world GPS tests were
performed. Install the new Ad Hoc build and test a 10 m zone: start Inside,
walk 50–100 m out, return, repeat offline/locked/Low Power Mode, and compare
observed timestamps, zone_exit/zone_enter, pending count and saved confirmations.
Check that ending a break Outside is rejected and Inside succeeds.

Start/end-break GPS guards are in the mobile client. The deployed base definitions
of mobile_start_or_load_timesheet and mobile_end_break are absent from this
repository, so equivalent server-side location enforcement has not been verified.
The existing zone idempotency migrations must be deployed for retry-safe uploads;
local fixture tests do not establish the live database's migration state.

SDK reference consulted: [Expo SDK 57 Location](https://docs.expo.dev/versions/v57.0.0/sdk/location/),
[TaskManager](https://docs.expo.dev/versions/v57.0.0/sdk/task-manager/),
[Router](https://docs.expo.dev/versions/v57.0.0/sdk/router/).

## Ad Hoc iOS build

Submitted with `npx eas-cli@latest build --platform ios --profile adhoc
--clear-cache --non-interactive --no-wait`, using the existing local credentials
and production EAS environment. Upload succeeded (2.4 MB) and EAS created
[build 23e6dd5e-0f90-46e8-a7df-4f08afaa1057](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/23e6dd5e-0f90-46e8-a7df-4f08afaa1057).
That first attempt failed during npm ci, before compilation, because npm 10
required the two transitive peer lock entries described above. They are now
repaired and validated with the builder's npm version. A retry follows the repair;
the replacement build **finished successfully**:

- [Install page / QR — ee18953c-f020-45a5-a5eb-2a0e6160e7cb](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/ee18953c-f020-45a5-a5eb-2a0e6160e7cb)
- [Download the signed IPA](https://expo.dev/artifacts/eas/XQFm0bmY5IZGC2pft-Gsg5ORW4q1ty1OGZtQulZbsTM.ipa)

The replacement passed cloud npm ci, Expo Doctor, native project generation,
CocoaPods, JavaScript bundling, native archive compilation and signing/export.
This confirms the current source builds into an Ad Hoc IPA; it does not establish
device GPS accuracy, locked-screen delivery or actual resume latency.
