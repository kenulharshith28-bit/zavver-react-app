# Completed inspection photo access

History previously called `mobile-inspection-media` with `action: list`. That
endpoint derives review ownership from today's `project_team.is_actual_supervisor`
flag. A worker who completed a job as a cleaner and later became a supervisor
could therefore receive `403: This inspection does not belong to your current
job review.` The same current-assignment check can reject former team members.

History now calls the read-only `mobile-history-inspection` Edge Function for
initial loads and preview retries. It authorizes the exact review through the
existing session-validated `mobile_get_job_history_detail` RPC before reading
`job_inspection_media` or creating expiring signed URLs from the private
`job-inspections` bucket. Media queries include both review ID and inspection type.
The function supports only `list`; all existing active inspection uploads,
deletes, remarks and their authorization remain in `mobile-inspection-media`.
Preview failures show an unavailable message instead of claiming no photos exist.

The function was deployed to the linked Supabase project on 23 October 2026.
For subsequent deployments before releasing updated mobile code:

```powershell
npx supabase functions deploy mobile-history-inspection --no-verify-jwt
```

Run from this project against the linked Supabase project. The configuration
disables the Supabase JWT gateway check because this application uses custom
mobile session tokens in the request body. The history RPC validates that token
and review access on every request. Service-role credentials are read only in
the Edge Function environment and are never sent to the mobile app.

No database migration is required for this photo fix. A live device check
remains necessary: open pre/post photos on an accessible completed
job after changing the worker's current role, check preview retries, and verify
that a different worker's unauthorized review is still rejected.

Validation: Expo lint, application TypeScript, the Deno Edge Function typecheck,
and 14 focused tests passed. After deployment, live requests without a token or
with an invalid session returned 401; a delete action returned 400. No actual
worker session or private inspection photos were used for the live checks.
