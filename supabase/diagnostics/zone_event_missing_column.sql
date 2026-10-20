-- Read-only. Run in the target project's Supabase SQL Editor.
-- Full definitions, with line numbers. Include the preserved live implementation
-- because mobile_log_zone_event may delegate to it after the recovery migration.
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as function_arguments,
  s.line_number,
  s.sql_line
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral regexp_split_to_table(
  pg_get_functiondef(p.oid), E'\n'
) with ordinality as s(sql_line, line_number)
where n.nspname = 'public'
  and p.proname in (
    'mobile_log_zone_event',
    '_mobile_session_context',
    '_mobile_review_accessible',
    '_mobile_log_zone_event_validated_v1'
  )
order by p.proname, p.oid, s.line_number;

-- Confirm the actual table names; do not rename/add columns based on assumptions.
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'job_activity_logs'
order by ordinal_position;

select public.mobile_zone_event_capabilities();
-- Expected: {"idempotency_version":1,"fractional_timestamps":true}
