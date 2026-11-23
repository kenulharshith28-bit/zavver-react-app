-- Read-only preflight for the supplied team/activity fix. No session values.
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name in (
  'projects', 'project_team', 'project_cleaners', 'team_members',
  'job_reviews', 'job_activity_logs', 'mobile_review_team_snapshots'
) and column_name in (
  'id', 'project_id', 'team_member_id', 'is_actual_supervisor', 'cleaner_id',
  'project_coordinator_id', 'name', 'role', 'sign_in_time', 'sign_out_time',
  'job_review_id', 'staff_id', 'event_type', 'event_time', 'latitude', 'longitude',
  'inside_zone', 'note', 'gps_accuracy_metres', 'gps_observed_at', 'gps_event_key',
  'mobile_zone_event_key', 'review_id', 'captured_at', 'basis', 'members'
)
order by table_name, ordinal_position;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_function_result(p.oid) as result, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'mobile_get_session', 'mobile_get_job_history_detail', 'mobile_get_project_team',
  'mobile_get_history_team', 'mobile_get_history_activity', '_mobile_team_for_project',
  '_mobile_snapshot_review_team'
) order by p.proname;

select event_type, count(*) as saved_events from public.job_activity_logs
group by event_type order by event_type;
select count(*) as assigned_members, count(distinct project_id) as assigned_projects
from public.project_team;
select tgname, pg_get_triggerdef(oid) as definition from pg_trigger
where tgrelid = 'public.job_reviews'::regclass and not tgisinternal;
