# Completed job activity

Completed job details show saved work activity, including every zone-in and
zone-out event, in chronological order. Counts refer only to recorded crossings;
sign-in/out and breaks do not create artificial zone events. Each entry shows its
saved time with seconds and a local date, including for overnight shifts.

The card uses history-summary activity immediately when available and then reads
the persisted activity independently through `mobile_get_history_activity`.
Loading failures preserve those initial rows and show a retry action. A successful
empty response says that no activity was recorded. The card never substitutes the
phone's current position for a historical event.

Deploy `supabase/migrations/202610230001_mobile_history_activity.sql` to enable the
dedicated read. This additive RPC calls the existing
`mobile_get_job_history_detail` with named arguments to retain its live session
and completed-review access checks, then reads `job_activity_logs` for that exact
review. It does not expose other occurrences of the same project or change table
permissions/RLS. Internal notes and retry keys are omitted from the response.
Optional break GPS columns are read if present. No existing logs are modified.

The dedicated read was deployed on 23 October 2026 through the supplied combined
`202610230002_mobile_job_activity_team_fix.sql` script, which also installs the
project-team and completed-team functions. The live database retained all 59
saved activity rows. Do not apply older pending migrations indiscriminately.
The read cannot reconstruct crossings that were never recorded. Verify on a device
using a completed shift with saved `zone_exit` and `zone_enter` records, and check
that refreshing retains all events and their original times.
