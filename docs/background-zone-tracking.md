# Background zone exit / return fix

> Current pipeline follow-up: [gps-pipeline-fix.md](./gps-pipeline-fix.md).
> Timesheet now reads service-owned observations; it no longer runs its own GPS
> watcher. Network sync is separate from local recording. The sections below
> document the earlier implementation and its investigation.

The current source already had a module-scope native task, active-shift context,
shared persistent outbox and authenticated `mobile_log_zone_event` uploads. The
TODO described in the pasted investigation was from an older snapshot.

## Reproduced defects

1. `processBackgroundLocations` used `assessWorkZone` with the current wall clock.
   Its 30-second freshness limit discarded genuine delayed native observations.
   An exit ten minutes ago followed by a return five minutes ago produced zero
   events when delivered together. A new regression test failed before this fix.
2. Restore waited for server validation and event synchronization before starting
   native GPS. A slow server left the saved shift without a running registration.
   A second regression test reproduced this and failed before the fix.
3. The foreground hook could advance the shared queue's observation timestamp
   ahead of an older native batch. While native tracking runs, the hook now only
   subscribes to queue results; the native task owns observation writes in both
   foreground and background. The screen watcher continues updating live GPS UI.
4. Background tracking requested `High` accuracy, while foreground tracking used
   `BestForNavigation`. Background tracking now requests the same precision as
   foreground tracking, retaining the actual accuracy envelope and 10 m boundary.
   Requested precision is not a guarantee of delivered accuracy. Existing native
   registrations with older options are updated when the shift resumes.

These are demonstrated code defects. Without a trace from the affected iPhone,
they do not establish whether missing authorization, an older installed IPA or
force-quitting also contributed to the reported incident.

## Current behavior

The native task assesses actual observations against the saved shift start time,
real observation time, coordinates, accuracy and zone geometry. Delayed native
samples from the active shift are historical evidence. They do not need to meet
the live UI's 30-second age rule. Samples from before the shift, invalid/future
samples, duplicates and observations older than the queue's accepted watermark
remain excluded. Uncertain boundary readings never generate a transition.
Foreground sign-in/out and live assessment still require fresh GPS.

Events persist before uploads, retaining their original fractional timestamps.
The existing idempotency keys, retry capability check and authorization remain
in place. Native registration starts before network work. A saved shift can
collect offline; server-confirmed completion or denied access stops it again.
Successful sign-out and logout continue stopping tracking independently of screen
navigation.

The Location Tracking card now shows native registration status, background
permission, precision, the last delivered background observation, accuracy and
zone reading, pending uploads and the last successful event upload. Observation
diagnostics and the successful upload time survive process restart. The card
flags an observation older than two minutes as unverified movement time. No exit
or entry is invented to fill a period without observations. Native registration
being running does not prove that the OS has delivered recent GPS.

No dependency or Supabase migration was added for this fix. The existing zone
retry migrations are still prerequisites for safe replay with original event
times. Check `mobile_zone_event_capabilities()` if the installed backend is
unknown; it should advertise `idempotency_version: 1` and
`fractional_timestamps: true`. This task did not deploy or verify the live server.

## Files changed for this follow-up

- `src/services/gpsService.ts`: separate historical native assessment from fresh
  foreground assessment.
- `src/services/backgroundLocationService.ts`: delayed batch handling, earlier
  registration, precision upgrade and observation diagnostics.
- `src/services/activeTrackingContext.ts`: validate/persist observation diagnostics.
- `src/services/zoneTransitionQueue.ts`, `src/services/zoneEventStore.ts`: persist
  the last acknowledged upload time and expose pending counts.
- `src/hooks/useZoneActivityLogger.ts`, `app/jobs/[jobId]/timesheet.tsx`: native
  ownership of observation writes with foreground fallback when unavailable.
- `src/components/GpsTrackingStatus.tsx`: diagnostics and tracking-gap message.
- `tests/background-tracking.test.cjs`, `tests/zone-logging.test.cjs`: regressions
  for delayed delivery, cold tasks, offline exit/return replay, early registration,
  native option upgrades and foreground/native ownership.
- This guide and `docs/zone-logging.md`: current behavior and device verification.

Unrelated edits already in the working tree are preserved.

## Local verification

Run from the repository root:

```powershell
npx expo install --check
npx tsc --noEmit
npx expo lint
node --test tests/background-tracking.test.cjs tests/zone-logging.test.cjs
```

Verified locally on 2026-10-21: Expo dependency compatibility and TypeScript pass;
lint passes with one existing `react-hooks/exhaustive-deps` warning in
`app/jobs.tsx:156`. All 75 repository tests pass, with no skips, when
`ZONE_SQL_PGLITE_PATH` points to the existing isolated PGlite installation before
running `node --test tests/*.test.cjs`.

The location tests run real service, queue, hook and assessment code against
mocked native/network boundaries. They do not verify iPhone delivery or a live
database. Existing tests also cover permission denial, low precision, uncertain
readings, duplicate delivery, session expiry, failed/successful completion and
late callbacks after stopping.

## Install and test on a physical iPhone

Build the current source using the existing Ad Hoc profile:

```powershell
npx eas-cli@latest build --platform ios --profile adhoc --clear-cache
```

Install the resulting IPA on a registered iPhone. Building was not triggered by
this code fix. Enable **Always** location access and **Precise Location** in iPhone
Settings. Enable Background App Refresh where available, and leave Low Power Mode
off during the initial diagnostic test. Use an installed native app: Expo Go does
not support iOS background location.

1. Start an actual shift inside its configured zone. Wait for the card to show
   background tracking running, permission granted and a recent background GPS
   reading. If permission is denied, use Phone Settings, then Retry Tracking.
2. Lock the phone. Walk clearly outside (50-100 m for the initial small-zone test),
   remain there for a few minutes, return near the centre and wait again.
3. Unlock and check Work & Location Logs for one `zone_exit` followed by one
   `zone_enter`, timestamped at their GPS observations. An uncertain GPS reading
   cannot establish a crossing. Check the accuracy shown on the status card.
4. Repeat after switching to another app, including leaving the Timesheet screen.
5. Repeat with internet disabled but Location Services enabled. After reconnecting,
   pending uploads should reach zero and both events should appear once, in order.
6. Finish the shift and confirm tracking stops. Repeat permission denial and a
   failed sign-out to verify tracking remains recoverable without dropping events.
7. Test force-quitting separately. Reopen to restore a valid active shift, but do
   not expect the continuous service to record an excursion while force-quit.

GPS delivery timing is controlled by the operating system. If the phone supplies
no observations while away, the app cannot reconstruct an exit and return from
the final inside position. It reports the last known observation and a tracking
gap instead. The task uses continuous location; it does not implement geofencing
relaunch. Coarse region events would not prove crossing an exact 10 m boundary.

References checked against this project's Expo SDK 57:

- [Expo Location: background limitations, authorization and task batches](https://docs.expo.dev/versions/v57.0.0/sdk/location/)
- [Expo TaskManager: global task definition and persisted native options](https://docs.expo.dev/versions/v57.0.0/sdk/task-manager/)
