# Task checklist tick / untick

The multi-user behavior added on 2026-11-12 supersedes the single-completion
behavior described below. See [Multi-user project task completions](multi-user-project-task-completions.md)
for the current contract and deployment verification.

Completed tasks previously disabled their checkbox and both screen handlers
ignored presses on completed rows. The service only called the completion RPC.

Both Job Details and Timesheet now toggle a task's saved status: pending becomes
completed, and completed becomes pending. Completion names and timestamps are
cleared when a task is unticked. Rows remain disabled during a save or in a
read-only checklist, and Timesheet prevents changes after sign-out. Counts and
checkbox state reload from the server after a confirmed save.

The existing completion RPC is retained. A new
`mobile_uncomplete_project_task(uuid,uuid,text)` RPC uses the same mobile-session,
project-team and review-owner checks as the live completion contract, and also
requires an active, signed-in review. It locks that review against concurrent
sign-out and the task against competing changes. Repeated undo requests have
the same result. Task status remains project-scoped, matching the existing model.

The additive migration is `supabase/migrations/202611060001_mobile_uncomplete_project_task.sql`.
It was applied directly to the verified linked app project. A live invalid-token
probe confirmed that the new RPC is reachable and rejects an invalid session;
that probe did not change any task.

Validation:

- Expo lint and TypeScript passed.
- 206 runnable tests passed; eight unrelated optional database fixtures skipped.
- The new PostgreSQL fixture ran in a disposable local PGlite database and tested
  persistence, null completion metadata, idempotency, assigned-worker access,
  coordinator access, closed/unstarted/wrong-review denial and table permissions.
- The real checklist component and service tests exercised untick, re-tick,
  read-only/busy rows and rejected/mismatched saves.

Delivery uses a JavaScript-only iOS preview update with runtime `1.0.0`.
No native configuration or package dependency changed and no EAS build was used.

Published to preview for iOS runtime `1.0.0`:

- Update group: `8b451163-3c85-4174-a730-bc93bcfaa1bf`.
- iOS update: `01a1b099-e72e-7374-aad1-46347dd54e39`.
- Live delivery endpoint verified this update, and its bundle contains both the
  task undo RPC and the existing immediate Location OFF fix.

After loading the update, check a task, untick it, re-tick it, and reopen the job
to confirm the saved state and completed count.
