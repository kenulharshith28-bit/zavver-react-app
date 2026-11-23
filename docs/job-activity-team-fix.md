# Assigned team and completed activity fix

Applied the supplied guidance on 23 October 2026.

`jobDetailsService.ts` now loads project, exact occurrence, and assigned team in
parallel. Team data comes from `mobile_get_project_team` using the current mobile
session token. Staff are grouped using project roles returned by the RPC, while
their normal HR roles remain available in the staff objects. Direct legacy team
queries are removed from the client; the SQL resolver handles legacy fallback.

The supplied SQL is preserved in
`supabase/migrations/202610230002_mobile_job_activity_team_fix.sql` and was applied
to the linked project using `supabase db query --linked --file ...`, matching the
guidance's SQL Editor deployment. The older pending migrations were not applied.
The resulting functions are `mobile_get_project_team`, `mobile_get_history_team`,
`mobile_get_history_activity`, and `_mobile_team_for_project`. New reviews capture
the assigned team when work starts; existing active reviews can capture it on
completion. Older completed reviews honestly show current assignments because
their historical team was not saved.

Live verification after deployment:

- All four functions exist with the expected named arguments.
- Eight `project_team` assignments across two projects resolve to eight members.
- All 59 saved activity rows are preserved: 11 sign-ins, 4 sign-outs, 6 break
  starts, 6 break ends, 18 zone entries, and 14 zone exits.
- The snapshot trigger is installed once; historical snapshots were not invented.
- All three public RPCs reject invalid sessions through their real access checks.
- The existing `gps_event_key` schema is preserved; `mobile_zone_event_key` was
  not added, and zone-event write functions were not changed.

The supplied combined SQL was also tested in isolated PostgreSQL, including a
second application to verify repeatability, project/HR role differences,
authorization, legacy fallback, immutable snapshots, and saved event precision.
Expo lint, application TypeScript, and all 163 automated tests passed, including
the optional PostgreSQL integration tests (zero skipped tests).

Expo was restarted on port 8081 with its Metro cache cleared. Reconnect/reload
the mobile app and check Staff Allocation, completed Assigned Team, and Work &
Location Logs with your signed-in account. No app logout was forced and no
worker session token was used for live verification.
