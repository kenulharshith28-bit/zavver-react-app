# Phone Location Services audit log

During an active job, the first reading that phone Location Services are OFF
immediately persists the detection time locally and queues a `location_off` row
for upload to `public.job_activity_logs`. There is no minimum outage duration.
Short observed OFF/ON cycles are retained too.
Repeated OFF readings do not create additional rows for the same outage. The
next ON reading saves one `location_restored` row for that outage.
If the app wakes after a detected five-minute outage with services already ON,
it uploads OFF followed by restoration, retaining the original detection time
and approximate duration in the notes.

The monitor also checks Zevvers's foreground location permission. Denying app
permission starts an outage even if the phone-wide switch remains ON. The note
explicitly says permission was denied; it does not claim the global switch was
OFF. The existing `location_off` / `location_restored` RPC contract is retained.
Unreadable sensor state does not prove OFF or restoration, but no longer prevents
already-confirmed pending activity from uploading.

The tracking card subscribes to the monitor's live state: global switch, app
permission, detected outage duration, pending/saved/error status and
pending event count. Network, authorization, missing-RPC and response-contract
failures remain visible while their original idempotent events stay on the phone.
Health readings also recover the foreground GPS watcher without requiring an
AppState transition. See `docs/location-foreground-fix-2026-11-06.md`.

This audit feature requires the native Android/iOS app. A localhost web browser
cannot read the device-wide Location Services switch. In the installed Expo
SDK 57 web implementation, both provider status and `hasServicesEnabledAsync`
return whether `navigator.geolocation` exists, which remains true when browser
location access is blocked. The web preview now explicitly explains this limit
and does not poll those APIs or save misleading phone OFF/ON events. Browser
permission denial is a different condition from a phone Location Services toggle.
Native Expo development builds can connect to the local Metro server; viewing
that server's website in a browser is a separate runtime.

The existing authenticated `mobile_log_location_service_event` RPC assigns the
staff ID from the mobile session and scopes the entry to the active job review.
Rows contain the event type, staff ID, review ID, server save time, and a readable
note. The note includes the original UTC detection time, so an admin can
distinguish an offline observation from its later upload. Restoration notes
include the observed ON time and approximate interval between readings. GPS
coordinates, accuracy, observation time, and zone classification remain null.

Admins can use `supabase/diagnostics/location_service_activity.sql` to read
these events with staff names and project codes. The existing Timesheet,
Completion, and History activity lists show the OFF/restored labels and notes.

The monitor checks
`Location.getProviderStatusAsync().locationServicesEnabled` first, with
`hasServicesEnabledAsync()` as fallback. It polls every five seconds whenever
JavaScript can execute, including inactive/background AppState values. AppState
changes and Android blur/focus events trigger immediate checks and a coalesced
1.5-second recheck for Settings/notification-drawer interactions. Native
location-task deliveries also check the switch. Missing provider readings do
not become OFF events; app permission, zone uncertainty, and unavailable GPS
coordinates are not used to infer the device-wide switch.

Local state is tied to both staff and review and saved before upload. Multiple
offline outages retain their original observation times and idempotency keys.
Lost replies safely retry the same event. Upgrade reads preserve entries from
previous monitor formats and use their original keys, including short outages.
Already-uploaded OFF rows still receive a restoration even if they were short.
Sign-out flushes all unsynced events, including short outages. Logout and tracking stop invalidate pending
checks, remove listeners/timers, and prevent late acknowledgements from
recreating cleared state. No new native dependency or database column is needed.

No remote SQL was executed or verified for this reliability update. The existing
location-service RPC's original migration is
`supabase/migrations/202610230003_mobile_location_service_events.sql`.
It retains mobile-session access checks, active-review locking, private table
permissions, and uniqueness through the existing `gps_event_key` index.

Diagnostics include `[LOCATION SERVICES] health monitor started`,
`Provider state changed`, `OFF detected; activity queued`, `RPC saved`,
and `RPC failed`. RPC error messages redact session tokens and the API key.

Physical-phone testing remains necessary. Reload the app, start a job, disable
Location Services in Settings/quick settings, and look for `RPC saved` with
`eventType: location_off`. Restore services and confirm the paired restored
row. A short observed outage should also produce an OFF/restored pair. Repeat
while offline and then reconnect; each observed outage retains one pair.
Also suspend the app after OFF detection and restore services before reopening
after five minutes; the saved observation should recover the same pair.

Mobile OSes can suspend or terminate JavaScript, so a switch change cannot be
guaranteed observable at the exact instant it happens. An OFF state is logged
on the first observed OFF reading, with five-second polling and immediate checks
on lifecycle changes, native task delivery and foreground watcher errors. A complete OFF/ON cycle that happens
entirely while execution is suspended cannot be reconstructed.

API references checked for Expo SDK 57 and React Native 0.86:
[Expo Location](https://docs.expo.dev/versions/v57.0.0/sdk/location/) and
[AppState](https://reactnative.dev/docs/0.86/appstate).
