# Low Power Mode and active-shift location

## Existing implementation and risks

The Expo SDK 57 app already has a module-scope TaskManager location task, saved
active-shift context, shared durable transition outbox, original GPS timestamps,
permission checks, and shutdown after successful completion or logout. The source
config already enables iOS `UIBackgroundModes: ["location"]` and Always location
permission descriptions. No native background capability change is needed.

The native options already requested `BestForNavigation`, a 5 m distance filter,
no deferred interval, no automatic pause, and the background location indicator.
These are retained. A 10 m distance filter could miss short out-and-back walks
around a 10 m zone. Reducing requested precision may make a usable Inside reading
less likely under the existing accuracy-envelope rules. Neither requested
precision nor a distance filter guarantees delivery. `timeInterval` is Android
only and does not create a fixed iOS sampling interval.

Low Power Mode reduces background activity and disables Background App Refresh.
Core Location background execution is distinct from ordinary app refresh, but
delivery, suspension and relaunch remain subject to iOS. Do not promise complete
zone coverage, including after OS termination or a user force-quit. Expo's native
consumer also uses coarse significant-change monitoring; this is not proof of a
10 m crossing. The existing serialized service can also wait on network work;
power mode is not the only possible cause of delayed processing.

## Changes

- Add the iOS `Fitness` activity hint for walking staff. This is a movement hint,
  not a Low Power Mode workaround. Existing registrations retain their current
  options while backgrounded and update the hint on the next foreground resume.
- New native registrations and permission requests require the foreground. Saved
  context remains available for recovery; existing background registrations and
  native task callbacks continue without a mounted screen.
- Persist the latest callback receipt time, batch size, app state and sanitized
  native error code in the existing shift context. These fields are optional for
  compatibility with saved shifts. No extra precise coordinates or credentials
  are added to diagnostics. Receipt time never replaces the GPS observation time.
- Retain the existing durable observation/transition processing and idempotent
  uploads. Empty/error callbacks cannot create zone events or establish position.
- Replace the tracking card's frozen `checkedAt` age calculation with a clock that
  advances only while the app is active. Warn after two minutes without a GPS
  observation, including shifts that have not received their first observation.
  A stale reading means unverified movement, not proof that native tracking stopped.
- Expire the Timesheet's live Inside/Outside label after its existing 30-second
  live-fix age limit. Historical log rows remain unchanged.
- Add SDK-compatible `expo-battery` (~57.0.3) for event-driven power-mode reporting
  and a foreground refresh. No battery polling, automatic GPS restart, setting
  changes, or accuracy downgrade occur when power mode changes. Unsupported or
  failed battery readings show Unavailable.
- Stop UI clock timers while backgrounded and refresh them immediately on resume.
  These timers are for display only and do not keep the background task alive.

## Release requirement

Install a new development/standalone IPA that includes `expo-battery`. An older
IPA does not contain the new native module. No build, submission, OTA update or
database deployment is part of this change. No native directories were created.

## Physical iPhone verification

1. Use a physical iPhone and the new IPA; enable Always and Precise Location. Note
   iPhone model, iOS version, app/build revision, and actual project zone geometry.
2. With Low Power Mode off, start a shift in the foreground. Confirm native
   registration, recent observation time, callback app state and pending count.
   Walk well outside the zone and back while locked, with time outdoors at each
   position. Compare actual observed exit/entry times and server acknowledgements.
3. Repeat with Low Power Mode enabled before starting, then toggle it during an
   active shift through Control Center and phone Settings. Verify the power-mode
   warning updates on return without resetting the native session or queue.
4. Leave the Timesheet for another screen, switch apps, and lock for 5–10 minutes.
   On resume verify age is computed from original observation time. A newly
   delivered old batch must remain stale even if its callback receipt is recent.
5. If no new usable fix arrives, verify the live badge expires after 30 seconds
   and the tracking card warns after two minutes (within its 15-second display
   refresh). Last-known Inside must not be represented as current position.
6. Disable internet while keeping Location Services on. Repeat the walk. Verify
   confirmed events persist and later synchronize once, in order, with original
   timestamps. If no usable outside fix exists, expect no invented crossing.
7. Test poor accuracy, reduced precision, denied Always permission, and disabled
   Location Services. Verify explanatory status and recovery when foregrounded.
8. A failed completion must leave tracking recoverable. Successful completion and
   logout must stop registration and clear active-shift diagnostics. A late native
   callback must not recreate the context or add another event.
9. Test user force-quit and OS termination separately. Reopen to recover a valid
   saved shift; do not assume the gap was observed. A missing registration must
   wait for foreground start rather than claiming tracking is active.
10. Compare battery drain on equivalent walks/shifts with Low Power Mode on/off.
    High precision has a cost; do not increase sampling or add background timers
    to compensate for missed delivery.

Automated tests mock native/network boundaries and cannot establish iOS Low
Power Mode delivery behavior or battery consumption. Use the device test results
to evaluate the walking activity hint before broad rollout.

## Automated verification (2026-10-21)

- TypeScript: `npx tsc --noEmit --incremental false` passed.
- Lint: `npx expo lint --no-cache` passed with the existing warning at
  `app/jobs.tsx:156` (`react-hooks/exhaustive-deps`).
- Dependency compatibility: `npx expo install --check` passed.
- Full repository suite: 84 tests passed, none skipped. The existing isolated
  PGlite installation was selected through `ZONE_SQL_PGLITE_PATH`; migrations
  were exercised locally, not against the live Supabase database.

## References checked

- https://docs.expo.dev/versions/v57.0.0/sdk/location/
- https://docs.expo.dev/versions/v57.0.0/sdk/task-manager/
- https://docs.expo.dev/versions/v57.0.0/sdk/battery/
- https://reactnative.dev/docs/0.86/appstate
- https://support.apple.com/en-us/101604
- https://developer.apple.com/documentation/corelocation/cllocationmanager/allowsbackgroundlocationupdates
