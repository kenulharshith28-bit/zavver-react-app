# GPS quality and small work zones

## Assessment and changes (Expo SDK 57)

Previously foreground watchers requested `BestForNavigation`, 1 m movement and a
2 s Android interval; background tracking requested `BestForNavigation`, 5 m
movement and a 10 s Android interval. Both already used strict accuracy envelopes,
a 25 m accuracy ceiling, invalid-coordinate rejection and timestamp validation.
Native samples from the active shift were intentionally accepted when delivered
late. Persistent confirmed state and idempotent transition uploads already exist.

Background tracking now requests `Highest`, with Fitness, 5 m movement, automatic
pausing disabled and the location indicator retained. Existing registrations
update on foreground resume. Foreground precision remains unchanged. No task name,
permissions, background capability, completion/logout or outbox contract changes.
`Highest` avoids the additional navigation-oriented request during a whole shift;
actual energy use and accuracy still require measurement. It is not a guarantee
of lower battery drain, a fixed GPS error or periodic updates on iOS.

`isUsableGPS` centralizes finite coordinates, latitude/longitude ranges, accuracy
0–25 m, positive safe timestamps, 5 s future tolerance and the 30 s live age limit.
Rejected readings become Unavailable/Uncertain; their accuracy is never rewritten.
Polygon assessments retain these checks before geometry. Radius Inside still
requires accuracy <=25 m and `distance + accuracy <= radius`. Radius Outside
allows accuracy <=75 m only when `distance - accuracy > radius`. A coarser fix
cannot authorize Inside, even in a large zone. Invalid clocks, coordinates,
accuracy and implausible jumps remain rejected. Other fixes cannot create transitions.

A conservative jump check rejects movement exceeding BOTH 100 m beyond the two
reported accuracy envelopes and 100 m/s. This is a starting sanity check for clear
teleports, not evidence that smaller GPS jumps are genuine. It does not impose a
walking-speed limit, average coordinates or require a delay before crossings.
One usable baseline is retained in the active shift context across native task
restarts; the screen watcher maintains its own baseline. Bad fixes do not replace
it. These coordinates stay in existing device-local shift storage, are cleared
with the shift/logout and are not shown in diagnostics. No extra GPS upload is added.
The first fix has no movement baseline. Long gaps and plausible jumps can still
pass; accurate site coordinates and outdoor/device testing remain essential.

Applying a 30 s receipt-time cutoff to native batches would discard real locked-
phone exits/returns. Historical samples are instead checked against their actual
observation time, shift start and callback future bound. Original event timestamps
are preserved. Historical events never prove the cleaner's current position.

The tracking card now separates Current zone (Unknown/Uncertain when appropriate),
last GPS assessment, reported accuracy and last saved confirmed zone (historical).
Current Inside/Outside expires after 30 s; the existing two-minute missing-update
warning remains. Invalid native clocks withdraw current assessment without making
up a GPS timestamp. Queue confirmations remain unchanged by bad/uncertain fixes.

## Practical limits and physical iPhone checks

At the centre of a 10 m zone, even an 11 m accuracy reading cannot confirm Inside.
At 8 m from its centre, reported error must be at most 2 m to confirm Inside.
Indoor reflections can also make the reported accuracy overoptimistic. Filtering
reduces bad decisions; it cannot improve the iPhone's underlying GPS measurement.
Aggressive limits can miss genuine crossings when no usable sample is delivered.

1. Install the new Ad Hoc IPA using its EAS page/QR code. Enable Always and Precise
   Location and start an authorized shift in the foreground.
2. Outdoors, walk beyond the actual boundary and return, with Low Power Mode off
   and on. Repeat while locked and while viewing another screen. Compare real
   crossing times with saved observation times and pending/synced counts.
3. Repeat indoors/near buildings with accuracy varying from 3–90 m. Expect Uncertain
   near boundaries. Radius fixes with 25–75 m accuracy may confirm Outside only
   when their entire uncertainty circle is outside. Polygon fixes above 25 m
   and all fixes above 75 m remain Uncertain. Coarse fixes never confirm entry.
4. Leave the app without new fixes. Verify Current zone becomes Unknown after
   30 s (within the foreground display refresh), while historical confirmation
   remains available and the two-minute stale warning still appears.
5. Test offline exit/return and relaunch: observations must persist and upload
   once, in order, with original timestamps. A rejected jump must not prevent the
   next reliable nearby fix from recovering tracking.
6. Compare battery drain over similar shifts. No new background timers or sampling
   increases were added. iOS scheduling, Low Power Mode and force-quit limitations
   still apply; complete 10 m zone coverage cannot be guaranteed.

Automated tests simulate native/network boundaries, including mixed accuracy,
strict geometry, bad clocks, obvious teleports, cold restart recovery and delayed
offline batches. They cannot measure actual GPS error or battery consumption.

Reference: https://docs.expo.dev/versions/v57.0.0/sdk/location/

## Files changed in this pass

- `src/services/gpsService.ts`
- `src/services/backgroundLocationService.ts`
- `src/services/activeTrackingContext.ts`
- `src/components/GpsTrackingStatus.tsx`
- `src/utils/gpsFreshness.ts`
- `app/jobs/[jobId]/timesheet.tsx`
- `tests/background-tracking.test.cjs`
- `tests/gps-quality.test.cjs`
- `docs/gps-accuracy.md`

The dependency manifest, repaired lockfile, EAS profile, zone transition queue and
all other pre-existing work were preserved.

## Automated verification

- TypeScript: passed (`tsc --noEmit --incremental false`).
- Expo lint: passed with the existing `app/jobs.tsx:156` hook-dependency warning.
- Full repository suite: 90 passed, zero failed/skipped. SQL migration tests ran
  against local PGlite using `ZONE_SQL_PGLITE_PATH`, not the live database.

The subsequent GPS/resume merge and its updated verification are documented in
[`gps-resume-patch.md`](./gps-resume-patch.md).
