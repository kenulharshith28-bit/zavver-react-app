# Location OFF logging and foreground GPS fix — 6 November 2026

Current policy: **log every detected OFF immediately**, including short observed
OFF/ON cycles. This supersedes the earlier two-minute rule. No new build is needed.

## Copy this summary to ChatGPT

I am using Expo SDK 57 / React Native 0.86. My installed preview IPA is Zevvers
1.0.0, native build 13. I reported that Location OFF did not appear in activity
after five minutes while the app stayed open, and GPS only refreshed after
leaving and returning to the app.

Codex changed the following:

1. The active-shift service now keeps a removable BestForNavigation foreground
   watcher while the app is active, even when native background tracking is
   registered. It requests zero distance filtering and a 2-second interval
   (the interval is an Android hint; iOS controls actual delivery).
2. Foreground samples update the Timesheet's live position, distance, accuracy
   and zone. While native tracking is registered, those UI samples do not
   advance the durable zone-event queue or native movement baseline. Delayed
   native exit/return batches therefore retain their original order. Without
   native tracking, the existing foreground fallback still owns audit events.
3. Five-second health checks remove the foreground watcher when Location is
   unavailable, restart it when access returns, and restart an open-app watcher
   that has had no callback for 30 seconds. Watcher setup has an 8-second
   deadline; subscriptions arriving after timeout/stop are removed safely.
4. Location monitoring checks both the global Location Services switch and
   Zevvers's app permission. Denied app permission is recorded with an honest
   cause in the note, rather than being missed because the global switch is ON.
5. After the user clarified that short OFF/ON toggles must be logged, the
   two-minute delay was removed. The first observed OFF reading is saved locally
   and queued for immediate upload. Every observed short cycle is retained;
   outages retry the same event keys and restoration follows OFF acknowledgement.
   Foreground watcher errors trigger an immediate real provider/permission check.
   Unknown provider readings no longer
   prevent previously confirmed pending events from syncing.
6. The tracking card now displays switch state, permission, outage duration,
   pending events and saved/error status. RPC failures are visible instead of
   only appearing in console logs. A stopped monitor ignores late RPC results.
7. Break actions can reuse the newest foreground observation as well as native
   shift GPS. Freshness, accuracy, geofence and permission checks still apply.
8. Tracking Diagnostics includes revision `location-off-immediate-20261106`, making
   it possible to tell whether the phone actually loaded this JavaScript fix.

No new native module, dependency, SQL migration, cloud build, or native
configuration change was made for this fix. These local edits do not change an
already installed standalone IPA until an update is delivered.

## Evidence and limits

- Windows and the USB diagnostic connection detected the iPhone and the target
  app. The app advertises background location support.
- The latest existing EAS preview artifact was downloaded and inspected without
  starting a build. Its embedded code already contains the earlier two-minute
  outage rule. Its Expo.plist enables updates, runtime `1.0.0`, preview channel.
  All three recent EAS iOS builds use native build number 13, so that number alone
  does not identify exactly which artifact is installed.
- A live call with a deliberately invalid mobile token confirmed that the
  deployed `mobile_log_location_service_event` RPC exists and rejects invalid
  sessions. It created no row. This does not prove that a valid active session
  can insert a row or that every deployed constraint/serializer is correct.
- A separate read-only Timesheet refresh using the connected app's valid session
  succeeded. It returned the matching active review and two activities: Sign In
  and Zone Entry. It returned no OFF/restored row at the time checked. The token
  stayed in memory and was never printed or included in the ZIP.
- USB logs confirmed the installed app starts its health monitor. A real
  OFF-for-two-minutes test has not yet been completed, so the exact cause of the
  original missing OFF row is not proven from physical-device evidence.
- A read-only USB check of the relevant app storage confirmed an active context,
  matching worker profile and unexpired session. The last saved native GPS sample
  was approximately ten minutes old and no outage state was saved. No session
  token or coordinates were printed, copied into the report, or included in the ZIP.
- Mocked native/network regression tests cover five minutes OFF while active,
  app permission denial, recovery without AppState changes, stale/late watcher
  cleanup, visible RPC failures, delayed native ordering and actual Timesheet
  rendering. They do not establish physical iOS delivery or a live DB insertion.

## Completed local validation

- `npx expo lint`: passed.
- `npx tsc --noEmit`: passed.
- `node --test tests/*.test.cjs`: 202 passed, 0 failed, 8 optional DB fixtures skipped.
- `npx expo export --platform ios --output-dir .expo/location-fix-export --max-workers 2`:
  passed; generated the iOS Hermes bundle locally. This is not an EAS build.

## Source files

- `src/services/backgroundLocationService.ts`
- `src/services/locationServiceHealthService.ts`
- `src/services/breakLocationService.ts`
- `src/components/GpsTrackingStatus.tsx`
- `src/utils/liveTrackingObservation.ts`
- `src/utils/trackingDiagnostics.ts`
- `app/jobs/[jobId]/timesheet.tsx`

Regression tests were updated in `tests/background-tracking.test.cjs`,
`tests/location-service-health.test.cjs` and `tests/timesheet-gps-display.test.cjs`.

## Delivery and phone check

The location changes use APIs already present in the preview binary. They can
be delivered through a compatible JavaScript-only preview update, which is a
separate operation from an EAS cloud build. Publishing to the preview channel
affects other compatible preview installations too.

The first foreground GPS fix was published after explicit user approval, before
the later clarification to log short OFF/ON toggles:

- Channel/branch: `preview`.
- Platform/runtime: iOS / `1.0.0`.
- Update group: `fdb1c599-eebd-4b21-a22c-144e14c8a00a`.
- iOS update: `01a1b075-afb1-7663-8f92-86eda37bea1b`.
- EAS cloud builds started: **0**.
- The live update endpoint returned HTTP 200 and this exact update ID for the
  preview channel, iOS and runtime 1.0.0. The published Hermes bundle contains
  the new revision and matches the verified project's public API configuration.
- Confirmed over USB: the connected iPhone downloaded this exact iOS update and
  recorded one successful launch with zero failed launches. The user also saw
  `foreground-health-20261106` in Tracking Diagnostics. At the check, both the
  saved native GPS observation and foreground callback were about 12 seconds old.
  On a later USB check the native sample was 61 seconds old while the foreground
  callback was only 1 second old, confirming that the foreground stream continues
  independently of the native task's delivery cadence. Callback receipt alone
  does not establish the accuracy or observation timestamp of its GPS sample.
  The physical two-minute OFF/ON audit test remains pending.

[Published update](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/updates/fdb1c599-eebd-4b21-a22c-144e14c8a00a).

The later immediate-logging policy update was also published and its live
delivery endpoint verified:

- Revision: `location-off-immediate-20261106`.
- Channel/branch/platform/runtime: `preview` / `preview` / iOS / `1.0.0`.
- Update group: `a2c10c8f-3e77-45e3-8811-4403cbca15d2`.
- iOS update: `01a1b085-2686-7c86-bf0c-8cf63f25ac00`.
- EAS cloud builds started: **0**.
- 202 runnable tests passed, including two-second observed OFF/ON cycles,
  offline short outages, immediate watcher-error checks, and idempotent retries.
- Physical audit verification: the connected phone subsequently acknowledged a
  real `location_off` event, and an authenticated read-only Timesheet refresh
  returned that persisted row. Its note identified denied app permission. This
  occurred on the previous two-minute update at about 147 seconds after detection;
  it verifies the real save/readback path, not the new immediate timing policy.
  A short-cycle phone test on `location-off-immediate-20261106` remains pending.
- Earlier completed cycles that were never observed or were already discarded
  by the old two-minute policy cannot be reconstructed.

[Immediate-logging update](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/updates/a2c10c8f-3e77-45e3-8811-4403cbca15d2).

Close and reopen Zevvers with internet on, allow about 20 seconds to download,
then close and reopen once more so the downloaded update can launch.

After delivery of the immediate-logging update, first check Tracking Diagnostics
for `location-off-immediate-20261106`.
On an active job, turn the global switch OFF, return to Zevvers with it still
OFF, and keep it open for a provider reading (normally within five seconds).
The card should show pending then saved, or a sync error with the event still pending.
Turn Location back ON; a restored event and fresh foreground samples should
arrive without leaving/reopening the app. Repeat with app permission denied,
then with a temporary network outage. Verify the saved rows in Supabase and the
activity list. Exact background detection remains subject to iOS suspension.

References: [Expo SDK 57 Location](https://docs.expo.dev/versions/v57.0.0/sdk/location/),
[React Native 0.86 AppState](https://reactnative.dev/docs/0.86/appstate), and
[Expo Update](https://docs.expo.dev/eas-update/introduction/).
