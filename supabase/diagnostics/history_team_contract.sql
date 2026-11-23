-- Read-only inspection before applying 202610200001_mobile_history_team.sql.
-- Run in the project's Supabase SQL editor with an administrative database role.
select p.oid::regprocedure as signature, p.proargnames as argument_names,
       pg_get_function_result(p.oid) as result_type, p.prosecdef as security_definer,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'mobile_get_job_history_detail';

select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name in
  ('job_reviews', 'projects', 'project_team', 'project_cleaners', 'team_members')
order by table_name, ordinal_position;

-- This must report idempotency_version=1 and fractional_timestamps=true.
select public.mobile_zone_event_capabilities();
