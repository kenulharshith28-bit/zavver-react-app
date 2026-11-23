# Zevvers mobile fixes and iPhone verification

The four features are implemented in the local source. Signing credentials were not modified. No database changes or IPA builds were submitted as part of these feature edits.

## What changed

| Issue | Cause | Change |
| --- | --- | --- |
| GPS stopped logging when locked or away from Timesheet | The native task only printed fixes. Its outbox belonged to a screen, and a loading state could stop native tracking. | An RPC-confirmed active shift now persists its staff, review, project, occurrence, start time and work zone. A module-scope native task reads that context and uses the shared durable zone queue. Native tracking outlives screen navigation. |
| Print/PDF placeholder | No native print action was implemented. The preview also contained sample financial/contact details. | SDK-compatible `expo-print` and `expo-sharing` generate a real PDF, open native printing and share/save the PDF. Drafts use actual selected work records and explicit missing details. |
| Completed team missing | The existing history-detail payload does not contain assigned-team records. | A separately authorized history-team RPC and read-only card were added, with immutable review snapshots for future shifts and an honest current-assignment fallback for older jobs. |
| Home bell | A notification button and dot were rendered without a working notification flow. | Removed the Home bell/dot and retained the three-dot menu and sign-out. |

Tracking retains original GPS timestamps (including fractional milliseconds), stable event keys and per-staff/review ordering. Foreground actions reject stale fixes; delayed native observations from the active shift are assessed at their original observation times. Inaccurate and uncertain fixes do not create transitions. Polygon zones include accuracy uncertainty at edges and exclusion holes. Pending events are stored before submission; foreground and background callbacks share one writer. Recovery runs on native fixes, reconnect, session changes and app activation. There is no permanent background polling loop. Network requests have finite deadlines; backoff timers are used only while the app is active. See [the background zone follow-up](background-zone-tracking.md) for the reproduced batch-age/startup defects, native observation ownership and current device test steps.

The queue is flushed before server sign-out. If location events are still pending, the app asks the worker to reconnect and retry sign-out rather than silently discard them. Successful completion stops native and foreground tracking, removes active context and removes the completed review from the retry index. Explicit logout stops collection and preserves unsent events for the same staff account to recover later. Session expiry or denied review access stops tracking.

## Required database deployment

The current project connection confirmed `mobile_zone_event_capabilities` returns `idempotency_version: 1` and `fractional_timestamps: true`. The existing history-detail RPC rejects an invalid session as expected. The new `mobile_get_history_team` RPC is not yet deployed (PostgREST `PGRST202`). Anonymous OpenAPI metadata access was denied, so the live function body could not be inspected from this workspace.

1. Open the correct Supabase project's SQL editor. Run `supabase/diagnostics/history_team_contract.sql` and review the live history function and table columns. Confirm it takes named `p_review_id` (UUID) and `p_token` (text) arguments and returns the existing `success / data / job / reviewId / projectId` JSON contract.
2. Review and run `supabase/migrations/202610200001_mobile_history_team.sql` once. It adds a private RLS-protected snapshot table, a trigger, private helpers and `mobile_get_history_team`. It does not replace the original history RPC or weaken its session, ownership or completion checks. The migration calls the original RPC before retrieving any team data.
3. Verify from the installed app that the Assigned Team card loads. It must show a denied/error state for an expired session or an inaccessible review, without affecting the rest of the completed-job screen.

`project_team` supplies project roles when assignments exist; otherwise the existing `projects.project_coordinator_id` / `project_cleaners.cleaner_id` relationships provide the legacy fallback. Only staff IDs, names and roles are returned. New reviews capture their assigned team at sign-in. Shifts already active at deployment capture at completion if they lack a snapshot. Already completed jobs are **not backfilled as historical facts**; their card explicitly labels current assignments. No Edge Function needs deployment for these changes. Do not re-run the older zone-idempotency migrations blindly; their capability is already present.

## Local verification

Run from the project root in PowerShell:

```powershell
.\scripts\verify-mobile-fixes.ps1
```

This runs Expo's SDK dependency check, TypeScript, lint, all Node tests and a macOS/ARM64 clean-install dry run. None of these checks uploads the project or accesses signing secrets.

PostgreSQL integration tests use an isolated PGlite installation outside the application. It is a test tool, not a mobile dependency. Install it on another workstation if needed:

```powershell
$sqlTestToolRoot = Join-Path $env:TEMP 'zevvers-sql-test-tools'
npm install --prefix $sqlTestToolRoot @electric-sql/pglite --no-audit --no-fund
$env:ZONE_SQL_PGLITE_PATH = Join-Path $sqlTestToolRoot 'node_modules/@electric-sql/pglite'
node --test tests/*.test.cjs
```

Tests exercise real queue, context, geofence, renderer and service code with mocked native/network boundaries. SQL tests run the actual migration against PostgreSQL fixtures and check both history argument orders, RLS, session rejection, snapshots, project roles and legacy/current-assignment fallbacks. These are not physical-device or production-database test results.

## Invoice data limits

Available history data supplies worker identity, job reference, site, work date, recorded hours and hourly rate. The current history contract does not supply verified company billing, worker contact, ABN, bank details, issued invoice numbers, or separately approved hours. The app does not invent those fields or turn recorded hours into an administrative approval. Missing fields are marked `Not provided`, and the document is labeled **Draft / Not issued**. It uses the actual generation date, rounds each line to cents and sums those cents in AUD. The issued billing workflow still needs verified account/company records and an invoice-number source before drafts can become issued invoices. No GST is added or inferred.

## Rebuild the native iPhone app

The new dependencies are `expo-print`, `expo-sharing` and `expo-network`, installed with `npx expo install` for SDK 57. `expo-sharing` added its config plugin. The existing iOS location background mode and location config plugin are preserved. A new native IPA is required; an OTA JavaScript update cannot add these native packages.

After deploying the team migration and passing local checks:

```powershell
npx eas-cli@latest build --platform ios --profile adhoc --clear-cache --non-interactive
```

The working Ad Hoc signing setup and compatible P12 export are unchanged. The test iPhone must be included in the downloaded Ad Hoc profile.

## Physical-iPhone acceptance checklist

These tests still require a physical iPhone and actual Supabase observations. Do not mark them passed from unit tests alone.

- [ ] Install the new Ad Hoc IPA. In iPhone Settings, allow Zevvers **Always** location access and **Precise Location**. Enable Background App Refresh where available.
- [ ] Start/resume a real job inside its configured work zone. Check the Location Tracking card, permissions and last-fix time.
- [ ] Lock the phone for at least 5–10 minutes, walk clearly outside the zone, then return. Verify the corresponding `zone_exit` / `zone_enter` rows in `job_activity_logs`, with original observation times and no duplicates.
- [ ] Switch to another app during the shift, then return. Confirm navigation does not stop native tracking.
- [ ] Repeat zone transitions without internet. Reconnect/reopen and confirm pending events synchronize once, in order.
- [ ] Finish the job. Confirm pending events are acknowledged before sign-out and no new location events arrive after completion.
- [ ] Log out during a shift and verify native location collection stops. Verify permission denial, disabled Location Services and session expiry produce useful status messages.
- [ ] Select real work records for one worker. Save a PDF to Files, share it, open native Print, cancel each action, and retry. Check line amounts, AUD total, dates, escaped names, draft labeling and missing details. Test the native actions on Android too.
- [ ] Open completed details and check supervisor/cleaners, empty/error/retry states and snapshot/current-assignment labels. Change an assignment after a newly captured review and confirm its snapshot stays unchanged.
- [ ] Confirm the Home bell/dot is gone and the three-dot menu and sign-out work.

iOS can delay or suspend location delivery; the app cannot guarantee a fixed sample interval. Poor GPS and observations outside the active shift or accepted ordering are rejected instead of fabricating transitions. Delayed native batches retain their original times. Force-quitting from the app switcher stops continuous background location and must not be treated as a locked-screen test. Reopen the app to restore an active shift. The app does not implement native region-monitoring relaunch or claim force-quit recovery.

## Files changed for these features

- Lifecycle/UI: `app/_layout.tsx`, `app/jobs/[jobId]/timesheet.tsx`, `app/jobs/[jobId]/complete.tsx`, `app/home.tsx`, `src/components/GpsTrackingStatus.tsx`, `src/styles/HomeScreen.styles.ts`.
- Location/auth: `src/services/backgroundLocationService.ts`, `src/services/activeTrackingContext.ts`, `src/services/zoneEventStore.ts`, `src/services/zoneTransitionQueue.ts`, `src/services/gpsService.ts`, `src/services/gpsAuditService.ts`, `src/services/timesheetService.ts`, `src/services/authService.ts`, `src/hooks/useZoneActivityLogger.ts`, `src/utils/currentUser.ts`.
- Invoices: `app/invoice.tsx`, `app/history.tsx`, `src/types/invoice.ts`, `src/utils/invoiceDocument.ts`, `src/utils/invoiceStorage.ts`, `src/services/invoiceOutputService.ts`.
- Completed teams: `app/history/[reviewId].tsx`, `src/components/CompletedJobTeam.tsx`, `src/services/historyService.ts`, `src/utils/historyTeam.ts`, `supabase/migrations/202610200001_mobile_history_team.sql`, `supabase/diagnostics/history_team_contract.sql`.
- Packages/config: `package.json`, `package-lock.json`, `app.json`.
- Verification: `tests/helpers/load-ts.cjs`, `tests/background-tracking.test.cjs`, `tests/invoice-and-history-team.test.cjs`, `tests/history-team-migration.test.cjs`, updated `tests/zone-logging.test.cjs`, `scripts/verify-mobile-fixes.ps1`, this guide.

Existing signing/ignore/lockfile edits from earlier work, and the user's ZIP archives, are preserved.

## Codex prompt for reviewing device results

```text
Read docs/MOBILE_FIXES.md and inspect the current git diff. Run scripts/verify-mobile-fixes.ps1 and report passed, failed and skipped checks honestly. Review the actual iPhone/Supabase test evidence I supply against the acceptance checklist. Diagnose any remaining failures and implement the smallest necessary fixes. Preserve custom session-token authorization, immutable team snapshots, zone-event idempotency, signing credentials and unrelated working features. Never print credentials or secrets. Do not claim an iPhone test passed without device evidence, and do not claim the team RPC is deployed without checking it. Give me the exact Ad Hoc rebuild command after checks pass.
```
