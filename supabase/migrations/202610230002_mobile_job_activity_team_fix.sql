-- Zevvers mobile fix: completed-job activity logs + assigned team
-- Safe/additive for the current schema expected by the uploaded app.

begin;

-- ============================================================
-- 1) SHARED PROJECT-TEAM RESOLVER
-- project_team is authoritative when it contains rows for a project.
-- Legacy fields are used only when that project has no project_team rows.
-- ============================================================

create or replace function public._mobile_team_for_project(p_project_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with assigned as (
    select
      pt.team_member_id as staff_id,
      bool_or(coalesce(pt.is_actual_supervisor, false)) as supervisor
    from public.project_team pt
    where pt.project_id = p_project_id
    group by pt.team_member_id

    union all

    select
      legacy.staff_id,
      bool_or(legacy.supervisor) as supervisor
    from (
      select
        p.project_coordinator_id as staff_id,
        true as supervisor
      from public.projects p
      where p.id = p_project_id
        and p.project_coordinator_id is not null

      union all

      select
        pc.cleaner_id as staff_id,
        false as supervisor
      from public.project_cleaners pc
      where pc.project_id = p_project_id
    ) legacy
    where not exists (
      select 1
      from public.project_team pt
      where pt.project_id = p_project_id
    )
      and legacy.staff_id is not null
    group by legacy.staff_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tm.id,
        'name', tm.name,
        'role', case when a.supervisor then 'Supervisor' else 'Cleaner' end,
        'baseRole', tm.role
      )
      order by a.supervisor desc, tm.name, tm.id
    ),
    '[]'::jsonb
  )
  from assigned a
  join public.team_members tm on tm.id = a.staff_id;
$function$;

revoke all on function public._mobile_team_for_project(uuid)
from public, anon, authenticated, service_role;

-- ============================================================
-- 2) LIVE JOB DETAILS TEAM RPC
-- Uses the custom mobile session and returns the whole assigned team.
-- This avoids RLS hiding teammates from direct project_team reads.
-- ============================================================

create or replace function public.mobile_get_project_team(
  p_project_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session jsonb;
  v_staff_id uuid;
  v_has_access boolean := false;
  v_members jsonb;
begin
  if p_project_id is null then
    raise exception 'Project is required.';
  end if;

  v_session := public.mobile_get_session(p_token => p_token)::jsonb;

  if v_session->'success' is distinct from 'true'::jsonb
     or nullif(v_session #>> '{staff,id}', '') is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  v_staff_id := (v_session #>> '{staff,id}')::uuid;

  select (
    exists (
      select 1
      from public.project_team pt
      where pt.project_id = p_project_id
        and pt.team_member_id = v_staff_id
    )
    or exists (
      select 1
      from public.project_cleaners pc
      where pc.project_id = p_project_id
        and pc.cleaner_id = v_staff_id
    )
    or exists (
      select 1
      from public.projects p
      where p.id = p_project_id
        and p.project_coordinator_id = v_staff_id
    )
    or exists (
      select 1
      from public.job_reviews jr
      where jr.project_id = p_project_id
        and (
          jr.cleaner_id = v_staff_id
          or jr.project_coordinator_id = v_staff_id
        )
    )
  ) into v_has_access;

  if not v_has_access then
    raise exception 'You do not have access to this project team.';
  end if;

  v_members := public._mobile_team_for_project(p_project_id);

  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'members', v_members
    )
  );
end;
$function$;

revoke all on function public.mobile_get_project_team(uuid,text) from public;
grant execute on function public.mobile_get_project_team(uuid,text) to anon, authenticated;

-- ============================================================
-- 3) COMPLETED-JOB TEAM SNAPSHOT SUPPORT
-- ============================================================

create table if not exists public.mobile_review_team_snapshots (
  review_id uuid primary key references public.job_reviews(id) on delete cascade,
  captured_at timestamptz not null default clock_timestamp(),
  basis text not null check (basis in ('shift_start_snapshot', 'completion_snapshot')),
  members jsonb not null check (jsonb_typeof(members) = 'array')
);

alter table public.mobile_review_team_snapshots enable row level security;
revoke all on public.mobile_review_team_snapshots from public, anon, authenticated;

create or replace function public._mobile_snapshot_review_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_basis text;
begin
  if new.sign_in_time is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_basis := case
      when new.sign_out_time is null then 'shift_start_snapshot'
      else 'completion_snapshot'
    end;
  elsif old.sign_in_time is null and new.sign_in_time is not null then
    v_basis := 'shift_start_snapshot';
  elsif old.sign_out_time is null and new.sign_out_time is not null then
    v_basis := 'completion_snapshot';
  else
    return new;
  end if;

  insert into public.mobile_review_team_snapshots(
    review_id,
    captured_at,
    basis,
    members
  )
  values (
    new.id,
    clock_timestamp(),
    v_basis,
    public._mobile_team_for_project(new.project_id)
  )
  on conflict (review_id) do nothing;

  return new;
end;
$function$;

revoke all on function public._mobile_snapshot_review_team()
from public, anon, authenticated, service_role;

drop trigger if exists mobile_snapshot_review_team on public.job_reviews;
create trigger mobile_snapshot_review_team
after insert or update of sign_in_time, sign_out_time
on public.job_reviews
for each row
execute function public._mobile_snapshot_review_team();

create or replace function public.mobile_get_history_team(
  p_review_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_detail jsonb;
  v_project_id uuid;
  v_snapshot public.mobile_review_team_snapshots%rowtype;
begin
  v_detail := public.mobile_get_job_history_detail(
    p_review_id => p_review_id,
    p_token => p_token
  )::jsonb;

  if p_review_id is null
     or v_detail->'success' is distinct from 'true'::jsonb
     or v_detail #>> '{data,job,reviewId}' is distinct from p_review_id::text then
    raise exception 'This completed job is not accessible.';
  end if;

  v_project_id := nullif(v_detail #>> '{data,job,projectId}', '')::uuid;

  if v_project_id is null then
    raise exception 'Completed job project is unavailable.';
  end if;

  select *
  into v_snapshot
  from public.mobile_review_team_snapshots
  where review_id = p_review_id;

  if found then
    return jsonb_build_object(
      'success', true,
      'data', jsonb_build_object(
        'basis', v_snapshot.basis,
        'capturedAt', v_snapshot.captured_at,
        'members', v_snapshot.members
      )
    );
  end if;

  -- Existing completed jobs created before this trigger are shown using
  -- current assignments instead of pretending they have a historical snapshot.
  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'basis', 'current_assignments',
      'capturedAt', null,
      'members', public._mobile_team_for_project(v_project_id)
    )
  );
end;
$function$;

revoke all on function public.mobile_get_history_team(uuid,text) from public;
grant execute on function public.mobile_get_history_team(uuid,text) to anon, authenticated;

-- ============================================================
-- 4) COMPLETED-JOB ACTIVITY RPC
-- Reads the actual persisted job_activity_logs rows for the selected review.
-- ============================================================

create or replace function public.mobile_get_history_activity(
  p_review_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_detail jsonb;
  v_logs jsonb;
begin
  v_detail := public.mobile_get_job_history_detail(
    p_review_id => p_review_id,
    p_token => p_token
  )::jsonb;

  if p_review_id is null
     or v_detail->'success' is distinct from 'true'::jsonb
     or v_detail #>> '{data,job,reviewId}' is distinct from p_review_id::text then
    raise exception 'This completed job is not accessible.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'eventType', l.event_type,
        'eventTime', l.event_time,
        'note', l.note,
        'insideZone', l.inside_zone,
        'latitude', l.latitude,
        'longitude', l.longitude,
        'gpsAccuracyMetres', to_jsonb(l)->'gps_accuracy_metres',
        'gpsObservedAt', to_jsonb(l)->'gps_observed_at'
      )
      order by l.event_time, l.id
    ),
    '[]'::jsonb
  )
  into v_logs
  from public.job_activity_logs l
  where l.job_review_id = p_review_id;

  return jsonb_build_object(
    'success', true,
    'data', v_logs
  );
end;
$function$;

revoke all on function public.mobile_get_history_activity(uuid,text) from public;
grant execute on function public.mobile_get_history_activity(uuid,text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
