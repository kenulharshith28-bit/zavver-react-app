begin;

-- Read-only property condition media for assigned mobile staff.
create or replace function public.mobile_get_project_condition(
  p_project_id uuid,
  p_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_staff_id uuid;
  v_has_current_team boolean;
  v_assigned boolean;
begin
  if nullif(btrim(p_token), '') is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select session.staff_id
  into v_staff_id
  from public._mobile_session_context(p_token) session
  join public.team_members member on member.id = session.staff_id
  where member.status = 'Active' and member.role in ('Cleaner', 'Supervisor');

  if not found then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select exists (
    select 1
    from public.project_team team
    where team.project_id = p_project_id
  ) into v_has_current_team;

  if v_has_current_team then
    select exists (
      select 1
      from public.project_team team
      where team.project_id = p_project_id
        and team.team_member_id = v_staff_id
    ) into v_assigned;
  else
    select (
      exists (
        select 1
        from public.project_cleaners cleaner
        where cleaner.project_id = p_project_id
          and cleaner.cleaner_id = v_staff_id
      )
      or exists (
        select 1
        from public.projects project
        where project.id = p_project_id
          and project.project_coordinator_id = v_staff_id
      )
    ) into v_assigned;
  end if;

  if coalesce(v_assigned, false) is not true then
    raise exception 'You are not assigned to this project.';
  end if;

  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'media', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', media.id,
            'mediaType', media.media_type,
            'filePath', media.file_path,
            'uploadedAt', media.uploaded_at
          )
          order by media.uploaded_at asc, media.id
        )
        from public.project_media media
        where media.project_id = p_project_id
      ), '[]'::jsonb)
    )
  );
end;
$function$;

revoke all on function public.mobile_get_project_condition(uuid, text) from public;
grant execute on function public.mobile_get_project_condition(uuid, text) to anon, authenticated;

create or replace function public._mobile_schedule_is_any_time(
  p_project_id uuid,
  p_date date,
  p_start_time text,
  p_end_time text
)
returns boolean
language sql
stable
set search_path = ''
as $function$
  select coalesce(
    bool_and(coalesce(day.is_any_time, false)) filter (
      where nullif(btrim(day.start_time), '') is not distinct from nullif(btrim(p_start_time), '')
        and nullif(btrim(day.end_time), '') is not distinct from nullif(btrim(p_end_time), '')
    ),
    bool_and(coalesce(day.is_any_time, false)),
    false
  )
  from public.project_schedule_days day
  where day.project_id = p_project_id
    and left(lower(btrim(day.day_of_week::text)), 3) =
      (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from p_date)::int];
$function$;

revoke all on function public._mobile_schedule_is_any_time(uuid, date, text, text)
from public, anon, authenticated;

-- Keep the existing function signature/parameter names; only add the Any Time flag.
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
      'isAnyTime', public._mobile_schedule_is_any_time(
        project.id, occurrence.occurrence_date, occurrence.start_time, occurrence.end_time
      ),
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
      min(jr.id::text) filter (where jr.status::text in ('Complete', 'Completed')) as completed_id,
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

-- Keep the existing function signature/parameter names; only add is_any_time to occurrence JSON.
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
      'end_time', v_occurrence.end_time,
      'is_any_time', public._mobile_schedule_is_any_time(
        p_project_id, v_occurrence.occurrence_date, v_occurrence.start_time, v_occurrence.end_time
      )
    ),
    'isProjectSupervisor', v_is_project_supervisor,
    'members', case when p_review_id is null then public._mobile_team_for_project(p_project_id) end
  );
end;
$function$;

revoke all on function public.mobile_get_scheduled_job(text, uuid, uuid, uuid) from public;
grant execute on function public.mobile_get_scheduled_job(text, uuid, uuid, uuid) to anon, authenticated;


-- Open reviews can already have status Complete. Check when the review closes
-- or becomes complete after closing.
create or replace function public.enforce_supervisor_completion_inspections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.sign_out_time is null
     or coalesce(new.status::text in ('Complete', 'Completed'), false) is false
     or new.cleaner_id is not null
     or new.project_coordinator_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.sign_out_time is not null
     and old.status::text in ('Complete', 'Completed')
     and old.cleaner_id is null and old.project_coordinator_id is not null then
    return new;
  end if;

  if (
    select count(distinct media.inspection_type)
    from public.job_inspection_media media
    join storage.objects object on object.bucket_id = media.storage_bucket and object.name = media.storage_path
    where media.job_review_id = new.id
      and media.inspection_type in ('pre', 'post')
      and media.storage_bucket = 'job-inspections'
      and lower(media.mime_type) like 'image/%'
  ) <> 2 then
    raise exception 'A completed job requires at least one pre-inspection photo and one post-inspection photo.';
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_supervisor_completion_inspections() from public, anon, authenticated;

drop trigger if exists enforce_supervisor_completion_inspections
on public.job_reviews;

create trigger enforce_supervisor_completion_inspections
before insert or update of status, sign_out_time, cleaner_id, project_coordinator_id on public.job_reviews
for each row
execute function public.enforce_supervisor_completion_inspections();

notify pgrst, 'reload schema';
commit;
