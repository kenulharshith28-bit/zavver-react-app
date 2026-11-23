begin;

create or replace function public.mobile_get_assigned_schedule(
  p_token text,
  p_from_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_staff_id uuid;
  v_staff jsonb;
  v_jobs jsonb;
begin
  if nullif(btrim(p_token), '') is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select session.staff_id into v_staff_id
  from public._mobile_session_context(p_token) session;

  select jsonb_build_object(
    'id', member.id,
    'code', member.code,
    'name', member.name,
    'username', member.username,
    'role', member.role
  ) into v_staff
  from public.team_members member
  where member.id = v_staff_id
    and member.status = 'Active'
    and member.role in ('Cleaner', 'Supervisor');

  if not found then
    raise exception 'Invalid or expired mobile session.';
  end if;

  with legacy_assignments as (
    select cleaner.project_id, false as is_supervisor
    from public.project_cleaners cleaner
    where cleaner.cleaner_id = v_staff_id

    union all

    select project.id, true
    from public.projects project
    where project.project_coordinator_id = v_staff_id
  ),
  current_assignments as (
    select distinct on (team.project_id)
      team.project_id,
      coalesce(team.is_actual_supervisor, false) as is_supervisor
    from public.project_team team
    where team.team_member_id = v_staff_id
    order by team.project_id, team.created_at desc, team.is_actual_supervisor desc nulls last
  ),
  assignments as (
    select project_id, is_supervisor
    from current_assignments

    union all

    select legacy.project_id, bool_and(legacy.is_supervisor)
    from legacy_assignments legacy
    where not exists (
      select 1
      from public.project_team team
      where team.project_id = legacy.project_id
    )
    group by legacy.project_id
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'occurrenceId', occurrence.id,
      'projectId', project.id,
      'code', project.code,
      'name', project.name,
      'title', project.project_title,
      'type', project.project_type,
      'address', project.address,
      'location', project.location,
      'date', occurrence.occurrence_date,
      'startTime', occurrence.start_time,
      'endTime', occurrence.end_time,
      'isProjectSupervisor', assignment.is_supervisor,
      'completedReviewId', review.completed_id,
      'activeReviewId', review.active_id,
      'incompleteReviewId', review.incomplete_id,
      'anyReviewId', review.any_id
    ) order by occurrence.occurrence_date, occurrence.start_time, occurrence.id
  ), '[]'::jsonb) into v_jobs
  from assignments assignment
  join public.projects project on project.id = assignment.project_id
  join public.project_occurrences occurrence on occurrence.project_id = project.id
  left join lateral (
    select
      min(jr.id::text) filter (where jr.status in ('Complete', 'Completed')) as completed_id,
      min(jr.id::text) filter (where jr.sign_in_time is not null and jr.sign_out_time is null) as active_id,
      min(jr.id::text) filter (where jr.status = 'Incomplete' and jr.sign_out_time is not null) as incomplete_id,
      min(jr.id::text) as any_id
    from public.job_reviews jr
    where jr.project_id = project.id
      and (
        jr.occurrence_id = occurrence.id
        or (jr.occurrence_id is null and jr.scheduled_date = occurrence.occurrence_date)
      )
      and (
        (assignment.is_supervisor and jr.project_coordinator_id = v_staff_id and jr.cleaner_id is null)
        or (not assignment.is_supervisor and jr.cleaner_id = v_staff_id)
      )
  ) review on true
  where p_from_date is null or occurrence.occurrence_date >= p_from_date;

  return jsonb_build_object('staff', v_staff, 'jobs', v_jobs);
end;
$function$;

revoke all on function public.mobile_get_assigned_schedule(text, date) from public;
grant execute on function public.mobile_get_assigned_schedule(text, date) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
