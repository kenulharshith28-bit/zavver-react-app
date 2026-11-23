# Project completion controls

The assigned project supervisor sees Complete / Incomplete plus Confirm / Cancel
on the confirmation screen. Other project members see only Confirm / Cancel:
the entire Completion Status card and both status options are absent. Confirm
ends their own shift with the same security check. Their
Timesheet status pill says In progress / Shift ended instead of implying that
they selected the project's completion outcome.

Permissions come only from the current `project_team.is_actual_supervisor`
assignment. A staff member's base role and an old coordinator ID on the review
do not grant completion controls. An unreadable or missing assignment prevents
the confirmation page from loading. Already signed-out reviews cannot submit.

The existing server RPC `mobile_finish_timesheet` was inspected on the linked
Supabase project. It authenticates the mobile session, checks project assignment
and review ownership, denies Incomplete for regular members, and prevents
sign-out during an active break. No database change is needed for this UI fix.

`endTimesheet(reviewId)` exposes no status argument. It uses the existing RPC's
required Complete value for a cleaner's ended personal review, preserving the
current history and payroll contract. The RPC updates only that worker's review;
it does not change the project's status or the supervisor's review.

Regression tests cover both role inversions (base Supervisor assigned as Cleaner
and base Cleaner assigned as Supervisor), both supervisor selections, hidden
stale selection state, missing/failed assignments, historical coordinator
snapshots, ended reviews, save failure and the actual Timesheet entry controls.

Delivery is a JavaScript-only iOS preview update. No native dependencies,
configuration, cloud builds, or build credits are required.

Validated with Expo lint, TypeScript, and the full regression suite: 212 passed,
eight unrelated optional database fixtures skipped, zero failures. The six new
tests exercise the actual screens and timesheet service.

Published to iOS preview, runtime `1.0.0`:

- Update group: `2af6ef1e-a29f-47b1-bd90-af08fcf45304`.
- iOS update: `01a1b0ec-23e3-7983-bad5-d726cf9b7860`.
- The live preview manifest returns this update. Its downloaded bundle passed
  SHA-256 verification and contains the role controls, strict assignment check,
  task undo RPC and immediate Location OFF revision.
- Zero cloud builds were used. Device interaction with these new controls has
  not been verified; validation used automated screen/service regression tests.

The screenshot follow-up keeps the literal Confirm / Cancel labels for both
roles and restores the supervisor's original subtitle. Cleaner status choices
remain absent; Confirm still signs out only their own timesheet. All six role
regression tests, Expo lint and typecheck passed again.

- Updated preview group: `2c1b24fb-c007-421e-aabd-9d1709d9563b`.
- iOS update: `01a1b10c-7c56-792f-a64d-e3d9f97fbf78`, runtime `1.0.0`.
- Zero cloud builds used.
