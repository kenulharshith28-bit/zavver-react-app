-- Admin read: who had phone Location Services OFF, on which job, and when.
-- event_time is the server save time; note includes the original detection time
-- when the device had to retain/retry an event offline.
select
  l.id,
  l.event_time,
  l.event_type,
  l.staff_id,
  tm.name as staff_name,
  l.job_review_id,
  jr.project_id,
  p.code as project_code,
  l.note
from public.job_activity_logs l
left join public.team_members tm on tm.id = l.staff_id
left join public.job_reviews jr on jr.id = l.job_review_id
left join public.projects p on p.id = jr.project_id
where l.event_type in ('location_off', 'location_restored')
order by l.event_time desc, l.id desc
limit 100;
