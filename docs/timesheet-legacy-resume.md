# Resume older timesheets without a schedule ID

The Home and Jobs lists support older reviews whose `occurrence_id` is null by
matching their project and scheduled date. The shared resume/confirmation loader
required an exact occurrence ID, so it rejected those same reviews with
"This completion page does not match your active Timesheet review."

A read-only check of the linked Supabase database confirmed an active review
dated 2026-11-06 without an occurrence ID, with exactly one scheduled occurrence
for its project/date. The live runtime RPC correctly returns that null value.

The loader now supports that older format after the mobile refresh RPC has
authorized access to the requested review. The review ID and project must still
match exactly. A null occurrence ID is accepted only when the selected occurrence
has the same scheduled date and a separate project/date lookup finds exactly one
occurrence whose ID matches the selected job. An explicit different ID never
uses this fallback. Missing, ambiguous and failed lookups block loading.

The fix is read-only: it preserves the review ID, sign-in time, breaks, activity,
and the stored null occurrence ID. It does not create a shift, end a break,
replay sign-in GPS, or write a guessed database link. Tracking resumes with the
existing review; its context already supports a null occurrence ID. The same
loader supports the confirmation page and keeps its project-role controls.

New regression tests cover legacy resume and confirmation, unchanged sign-in,
no new start/GPS RPC, ambiguous/missing/wrong-date schedules, network failures,
and strict rejection of mismatched review/project/explicit occurrence IDs.
Exactly linked reviews retain their existing fast path.

Delivery is a JavaScript-only iOS preview update with runtime `1.0.0`.
No SQL migration or native build is required.

Validation: Expo lint and TypeScript passed. The full suite had 215 passing
tests, eight unrelated optional database fixtures skipped, and zero failures.
The affected active legacy review also has exactly one current project-team
assignment, so the existing role lookup remains unambiguous.

Published preview group: `869aa7d0-572f-41c7-a574-507f792ce5b9`.
iOS update: `01a1b125-1765-7c2b-99dc-a9ec75c5e6d2`, runtime `1.0.0`.
The live manifest and downloaded bundle were verified, including its SHA-256
hash, legacy resume fix, project-role controls, checklist undo and immediate
Location OFF revision. Zero cloud builds were used. Device interaction with
this update has not been verified.
