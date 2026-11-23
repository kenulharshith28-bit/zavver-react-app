begin;

create or replace function public.mobile_get_scheduled_job(
  p_token text,
  p_project_id uuid,
  p_occurrence_id uuid,
  p_review_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_session record;
  v_project public.projects%rowtype;
  v_occurrence public.project_occurrences%rowtype;
  v_review public.job_reviews%rowtype;
  v_is_project_supervisor boolean;
begin
  if nullif(btrim(p_token), '') is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select session.staff_id, session.staff_role into v_session
  from public._mobile_session_context(p_token) session
  join public.team_members member on member.id = session.staff_id
  where member.status = 'Active' and member.role in ('Cleaner', 'Supervisor');

  if not found then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select coalesce(team.is_actual_supervisor, false) into v_is_project_supervisor
  from public.project_team team
  where team.project_id = p_project_id and team.team_member_id = v_session.staff_id
  order by team.created_at desc, team.is_actual_supervisor desc nulls last
  limit 1;

  -- Match Home and Jobs when opening a scheduled job on a legacy project.
  -- Resuming a Timesheet continues to require a current project team assignment.
  if v_is_project_supervisor is null and p_review_id is null and not exists (
    select 1 from public.project_team team where team.project_id = p_project_id
  ) then
    v_is_project_supervisor := case
      when exists (
        select 1 from public.project_cleaners cleaner
        where cleaner.project_id = p_project_id and cleaner.cleaner_id = v_session.staff_id
      ) then false
      when exists (
        select 1 from public.projects project
        where project.id = p_project_id and project.project_coordinator_id = v_session.staff_id
      ) then true
    end;
  end if;

  if v_is_project_supervisor is null then
    raise exception 'You are not assigned to this project.';
  end if;

  select * into v_project from public.projects where id = p_project_id;
  if not found then
    raise exception 'Unable to load project details.';
  end if;

  select * into v_occurrence
  from public.project_occurrences
  where id = p_occurrence_id and project_id = p_project_id;
  if not found then
    raise exception 'Unable to load the scheduled job.';
  end if;

  if p_review_id is not null then
    if public._mobile_review_accessible(v_session.staff_id, v_session.staff_role, p_review_id) is not true then
      raise exception 'You do not have access to this Timesheet.';
    end if;

    select * into v_review
    from public.job_reviews
    where id = p_review_id and project_id = p_project_id;
    if not found or (
      v_review.occurrence_id is distinct from p_occurrence_id
      and (v_review.occurrence_id is not null or v_review.scheduled_date is distinct from v_occurrence.occurrence_date)
    ) then
      raise exception 'This Timesheet does not match the selected scheduled job. Reopen it from Jobs.';
    end if;

    if v_review.occurrence_id is null and exists (
      select 1 from public.project_occurrences other
      where other.project_id = p_project_id
        and other.occurrence_date = v_review.scheduled_date
        and other.id <> p_occurrence_id
    ) then
      raise exception 'This older Timesheet is not linked to a unique scheduled job. Ask your project supervisor to check its schedule.';
    end if;
  end if;

  return jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_project.id,
      'code', v_project.code,
      'name', v_project.name,
      'project_title', v_project.project_title,
      'project_type', v_project.project_type,
      'remarks', v_project.remarks,
      'address', v_project.address,
      'location', v_project.location,
      'postal_code', v_project.postal_code,
      'latitude', v_project.latitude,
      'longitude', v_project.longitude,
      'zone_radius_m', v_project.zone_radius_m,
      'zone_polygon', v_project.zone_polygon,
      'project_coordinator_id', v_project.project_coordinator_id
    ),
    'occurrence', jsonb_build_object(
      'id', v_occurrence.id,
      'occurrence_date', v_occurrence.occurrence_date,
      'start_time', v_occurrence.start_time,
      'end_time', v_occurrence.end_time
    ),
    'isProjectSupervisor', v_is_project_supervisor,
    'members', case when p_review_id is null then public._mobile_team_for_project(p_project_id) end
  );
end;
$function$;

revoke all on function public.mobile_get_scheduled_job(text, uuid, uuid, uuid) from public;
grant execute on function public.mobile_get_scheduled_job(text, uuid, uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
