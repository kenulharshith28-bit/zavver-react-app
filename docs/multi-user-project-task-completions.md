# Multi-user project task completions

Each assigned worker can complete the same project task independently. The
checkbox represents the current worker's completion, while the caption lists
everyone who completed it. Unticking removes only the current worker's row.
The task remains completed until the last worker unticks it.

The shared Job Details and Timesheet screens use `completedByCurrentUser` to
choose the completion or undo RPC. The service validates this personal state
separately from the shared task status: an undo may return `status: completed`
when another worker's tick remains. Both screens reload tasks after saving.

## Database and compatibility

Migration: `supabase/migrations/202611120001_multi_user_project_task_completions.sql`.

`project_tasks` remains in place. `project_task_completions` has one row per
`(project_task_id, staff_id)`, with foreign keys and completion timestamps.
Existing staff completions are backfilled without duplicates. The legacy
`status`, `completed_by`, and `completed_at` fields reflect the earliest remaining
completion; they reset to pending/null when nobody remains.

Mobile writes require an assigned worker's valid session and their own active,
signed-in review. Coordinator reviews are allowed when `cleaner_id` is null.
The RPCs lock the review against sign-out and the shared task before changing
completion rows. Repeated ticks retain their original timestamp, and unchanged
summaries do not rewrite the task timestamp. RLS is enabled and direct mobile
table access is revoked; the internal JSON helper is private.

The supplied ZIP was integrated with these corrections:

- Preserve the deployed list RPC's parameter order so `CREATE OR REPLACE`
  succeeds without dropping the function.
- Accept a successful personal undo while other workers keep the task completed.
- Serialize different workers' changes to keep compatibility fields consistent.
- Preserve existing review ownership checks and protect the new table/helper.
- Return remaining completion metadata after an undo.

## Deployment and validation

Applied on 2026-11-12 to the linked ZAVVERS project `snvgomnzrmmpcnwhelhq`,
using the Supabase CLI's authenticated Management API, equivalent to running the
SQL in SQL Editor. The transaction was first exercised with rollback. Migration
`202611120001` is recorded as applied. Other pending migrations were not pushed.

Live verification confirmed five preserved completions, zero differences between
the compatibility summaries and completion rows, enabled RLS, denied direct
client writes, and denied public execution of the internal helper. All four
task RPCs were reachable through the app's public API and rejected an invalid
session without changing tasks.

`npx expo lint` and `npx tsc --noEmit` passed. The full Node suite passed 228
tests, including the new task PostgreSQL fixture; eight unrelated optional
database fixtures were skipped. The checklist/service tests cover Alice and
Bob's independent ticks and Alice's undo while Bob remains. The PostgreSQL
fixture also covers backfill, repeatable migration, authorization, signed-out
and foreign reviews, direct table access, repeated actions and legacy summaries.

Run the task database tests with a disposable PGlite installation outside the
repository, setting `TASK_SQL_PGLITE_PATH` to its package directory. The existing
`scripts/verify-mobile-fixes.ps1` discovers the standard temporary installation.

Both platforms use the same React Native changes. Load the updated bundle on
Android and iOS to verify with two assigned accounts: Alice ticks, Bob sees
Alice and ticks, Alice unticks leaving Bob, and Bob unticks leaving Pending.
Physical-device acceptance testing and publishing a release/OTA update remain
separate from the local implementation and database deployment.

## Repair after standalone SQL changes

A subsequent live inspection found the list and preview RPCs present, but both
three-argument write RPCs missing despite the migration being recorded as
applied. The list endpoint already rejected invalid sessions correctly; the
completion and untick endpoints returned `PGRST202`. This is database schema
drift, so changing the order of keys in the app's RPC argument object cannot
repair it.

Restore the full checked-in migration in one transaction instead of applying
isolated function snippets. It recreates missing functions, preserves existing
completion rows, restores grants, and notifies PostgREST to reload its schema.
The migration record alone does not prove the endpoints still exist.

Verify all four endpoints through the same API URL/key as the app:

```powershell
node --env-file=.env.local scripts/verify-project-task-rpcs.cjs
```

Each endpoint must report `reachable; invalid session rejected`. This probe
uses only a synthetic invalid token and cannot change task records. Reload the
Timesheet screen afterward; no native rebuild is needed for database changes.
