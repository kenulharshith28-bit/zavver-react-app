# Backend tracking reports

The Location Tracking card, including diagnostics, current zone, permission
guidance, Retry Tracking and Phone Settings, is hidden from Timesheet. Tracking,
location audit collection and backend report requests continue as before.

## Install

Migration `supabase/migrations/202611120002_backend_tracking_diagnostics.sql` was
applied on 12 November 2026 to the linked ZAVVERS project
`snvgomnzrmmpcnwhelhq`, after a successful rollback rehearsal. Migration history
records `202611120002` as applied. No other pending migrations were pushed.
Distribute the updated mobile application to enable device report responses.

## Request a report

In the Supabase SQL Editor, find the worker's ID:

```sql
select id, name from public.team_members order by name;
```

Replace the example UUID below with that worker's ID, then run:

```sql
select public.backend_request_tracking_diagnostics(
  p_staff_id => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
);
```

Keep the returned request ID. For a report restricted to one review, also supply
`p_review_id => '<job-review-uuid>'::uuid`. A review-specific request waits until
that worker's app is tracking the matching review. Omit it to inspect the current
tracking state, including when tracking is stopped.

The same RPC is available to a trusted backend using a Supabase **service-role**
client. Never put the service-role key in the mobile app. Mobile sessions cannot
create requests, read stored reports, or access another worker's requests.

## Read the report

```sql
select id, staff_id, review_id, requested_at, expires_at, completed_at,
  case
    when completed_at is not null then 'completed'
    when expires_at <= now() then 'expired'
    else 'pending'
  end as status,
  report
from public.mobile_tracking_diagnostic_requests
order by requested_at desc
limit 20;
```

For a single request, add `where id = '<request-uuid>'::uuid` before `order by`.
Reports include the existing tracking checkpoints, native app version/build,
permission state, precise location state, battery saving state and location-audit
health. Times are device observations; `completed_at` is the server receipt time.
Reports use an explicit field list without raw coordinates, native payloads or
session data. Known credential values are redacted from diagnostic error text.

The app checks at launch/resume, login, reconnect, and once per minute while in
the foreground. There is no worker-facing diagnostics switch or report screen.
An offline, locked, suspended or force-closed phone cannot be woken by this
request. It responds after the app is open, signed in and connected. Requests
expire after 24 hours; failures remain pending for retry until then. A lost upload
acknowledgement is safe to retry and never overwrites the first saved report.
If a worker has several devices signed in, the first responding device supplies
the report. Device restore/session changes may defer capture to the next check.

Delete reports when no longer needed, for example from the SQL Editor:

```sql
delete from public.mobile_tracking_diagnostic_requests
where requested_at < now() - interval '7 days';
```

Earlier documents describing **Show Tracking Diagnostics** refer to older builds.
