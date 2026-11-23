begin;

-- Multiple staff members may independently mark the same project task complete.
-- project_tasks.completed_by/completed_at are retained as legacy summary fields
-- so older admin/mobile code does not break.

create table if not exists public.project_task_completions (
  id uuid primary key default gen_random_uuid(),
  project_task_id uuid not null references public.project_tasks(id) on delete cascade,
  staff_id uuid not null references public.team_members(id) on delete cascade,
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint project_task_completions_task_staff_unique unique (project_task_id, staff_id)
);

create index if not exists project_task_completions_project_task_id_idx
  on public.project_task_completions(project_task_id);

create index if not exists project_task_completions_staff_id_idx
  on public.project_task_completions(staff_id);

-- Mobile clients use session-validated RPCs; direct writes could impersonate
-- another worker. Do not expose completion records through the table API.
alter table public.project_task_completions enable row level security;
revoke all on table public.project_task_completions from public, anon, authenticated;

-- Preserve existing single-user completion data.
insert into public.project_task_completions (
  project_task_id,
  staff_id,
  completed_at
)
select
  pt.id,
  pt.completed_by,
  coalesce(pt.completed_at, pt.updated_at, now())
from public.project_tasks pt
where pt.status = 'completed'
  and pt.completed_by is not null
on conflict (project_task_id, staff_id) do nothing;

-- Return a common JSON representation for a task's completion list.
create or replace function public._mobile_project_task_completions_json(
  p_project_task_id uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'staffId', c.staff_id,
        'username', tm.username,
        'name', tm.name,
        'completedAt', c.completed_at
      )
      order by c.completed_at asc, tm.name asc
    ),
    '[]'::jsonb
  )
  from public.project_task_completions c
  join public.team_members tm on tm.id = c.staff_id
  where c.project_task_id = p_project_task_id;
$$;

revoke all on function public._mobile_project_task_completions_json(uuid) from public, anon, authenticated;

-- List tasks for the active/relevant job review.
create or replace function public.mobile_list_project_tasks(
  p_job_review_id uuid,
  p_project_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx record;
begin
  select * into v_ctx
  from public._mobile_session_context(p_token);

  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session';
  end if;

  if not exists (
    select 1
    from public.project_team pt
    where pt.project_id = p_project_id
      and pt.team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  if not exists (
    select 1
    from public.job_reviews jr
    where jr.id = p_job_review_id
      and jr.project_id = p_project_id
      and jr.sign_in_time is not null
      and (jr.cleaner_id = v_ctx.staff_id or
        (jr.project_coordinator_id = v_ctx.staff_id and jr.cleaner_id is null))
  ) then
    raise exception 'Active Timesheet review was not found for this project';
  end if;

  update public.mobile_staff_sessions
  set last_seen_at = now()
  where token_hash = extensions.digest(p_token, 'sha256');

  return jsonb_build_object(
    'success', true,
    'data', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pt.id,
          'projectId', pt.project_id,
          'taskId', pt.task_id,
          'name', t.name,
          'description', coalesce(t.description, ''),
          'status', case when exists (
            select 1 from public.project_task_completions c0
            where c0.project_task_id = pt.id
          ) then 'completed' else 'pending' end,
          'completedBy', pt.completed_by,
          'completedByUsername', legacy_tm.username,
          'completedByName', legacy_tm.name,
          'completedAt', pt.completed_at,
          'completedByCurrentUser', exists (
            select 1 from public.project_task_completions mine
            where mine.project_task_id = pt.id
              and mine.staff_id = v_ctx.staff_id
          ),
          'completions', public._mobile_project_task_completions_json(pt.id)
        )
        order by pt.created_at asc
      )
      from public.project_tasks pt
      join public.tasks t on t.id = pt.task_id
      left join public.team_members legacy_tm on legacy_tm.id = pt.completed_by
      where pt.project_id = p_project_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.mobile_list_project_tasks(uuid,uuid,text) from public;
grant execute on function public.mobile_list_project_tasks(uuid,uuid,text) to anon, authenticated;

-- Preview tasks before/without an active timesheet.
create or replace function public.mobile_preview_project_tasks(
  p_project_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx record;
begin
  select * into v_ctx
  from public._mobile_session_context(p_token);

  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session';
  end if;

  if not exists (
    select 1
    from public.project_team pt
    where pt.project_id = p_project_id
      and pt.team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  update public.mobile_staff_sessions
  set last_seen_at = now()
  where token_hash = extensions.digest(p_token, 'sha256');

  return jsonb_build_object(
    'success', true,
    'data', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pt.id,
          'projectId', pt.project_id,
          'taskId', pt.task_id,
          'name', t.name,
          'description', coalesce(t.description, ''),
          'status', case when exists (
            select 1 from public.project_task_completions c0
            where c0.project_task_id = pt.id
          ) then 'completed' else 'pending' end,
          'completedBy', pt.completed_by,
          'completedByUsername', legacy_tm.username,
          'completedByName', legacy_tm.name,
          'completedAt', pt.completed_at,
          'completedByCurrentUser', exists (
            select 1 from public.project_task_completions mine
            where mine.project_task_id = pt.id
              and mine.staff_id = v_ctx.staff_id
          ),
          'completions', public._mobile_project_task_completions_json(pt.id)
        )
        order by pt.created_at asc
      )
      from public.project_tasks pt
      join public.tasks t on t.id = pt.task_id
      left join public.team_members legacy_tm on legacy_tm.id = pt.completed_by
      where pt.project_id = p_project_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.mobile_preview_project_tasks(uuid,text) from public;
grant execute on function public.mobile_preview_project_tasks(uuid,text) to anon, authenticated;

-- Current staff member independently completes a task.
create or replace function public.mobile_complete_project_task(
  p_job_review_id uuid,
  p_project_task_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx record;
  v_project_id uuid;
  v_completed_by uuid;
  v_completed_at timestamptz;
  v_name text;
  v_username text;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session';
  end if;

  select project_id into v_project_id
  from public.project_tasks
  where id = p_project_task_id;

  if not found then
    raise exception 'Task not found';
  end if;

  if not exists (
    select 1 from public.project_team
    where project_id = v_project_id
      and team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  perform 1
  from public.job_reviews jr
  where jr.id = p_job_review_id
    and jr.project_id = v_project_id
    and jr.sign_in_time is not null
    and jr.sign_out_time is null
    and (jr.cleaner_id = v_ctx.staff_id or
      (jr.project_coordinator_id = v_ctx.staff_id and jr.cleaner_id is null))
  for update;

  if not found then
    raise exception 'An active Timesheet review was not found for this project';
  end if;

  -- Workers can have different reviews. Lock the shared task before changing
  -- children so simultaneous ticks/unticks cannot leave a stale summary.
  perform 1 from public.project_tasks
  where id = p_project_task_id for update;
  if not found then
    raise exception 'Task not found';
  end if;

  insert into public.project_task_completions(project_task_id, staff_id, completed_at)
  values (p_project_task_id, v_ctx.staff_id, now())
  on conflict (project_task_id, staff_id) do nothing;

  -- Maintain legacy summary columns using the earliest remaining completion.
  update public.project_tasks pt
  set
    status = 'completed',
    completed_by = first_completion.staff_id,
    completed_at = first_completion.completed_at,
    updated_at = now()
  from (
    select c.staff_id, c.completed_at
    from public.project_task_completions c
    where c.project_task_id = p_project_task_id
    order by c.completed_at asc, c.staff_id asc
    limit 1
  ) first_completion
  where pt.id = p_project_task_id
    and (pt.status, pt.completed_by, pt.completed_at) is distinct from
      ('completed'::text, first_completion.staff_id, first_completion.completed_at);

  select pt.completed_by, tm.name, tm.username, pt.completed_at
  into v_completed_by, v_name, v_username, v_completed_at
  from public.project_tasks pt
  join public.team_members tm on tm.id = pt.completed_by
  where pt.id = p_project_task_id;

  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'taskId', p_project_task_id,
      'status', 'completed',
      'completedBy', v_completed_by,
      'completedByUsername', v_username,
      'completedByName', v_name,
      'completedAt', v_completed_at,
      'completedByCurrentUser', true,
      'completions', public._mobile_project_task_completions_json(p_project_task_id)
    )
  );
end;
$$;

revoke all on function public.mobile_complete_project_task(uuid,uuid,text) from public;
grant execute on function public.mobile_complete_project_task(uuid,uuid,text) to anon, authenticated;

-- Current staff member removes only THEIR OWN completion.
create or replace function public.mobile_uncomplete_project_task(
  p_job_review_id uuid,
  p_project_task_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx record;
  v_project_id uuid;
  v_remaining_count integer;
  v_first_staff_id uuid;
  v_first_completed_at timestamptz;
  v_name text;
  v_username text;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session';
  end if;

  select project_id into v_project_id
  from public.project_tasks
  where id = p_project_task_id;

  if not found then
    raise exception 'Task not found';
  end if;

  if not exists (
    select 1 from public.project_team
    where project_id = v_project_id
      and team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  perform 1
  from public.job_reviews jr
  where jr.id = p_job_review_id
    and jr.project_id = v_project_id
    and jr.sign_in_time is not null
    and jr.sign_out_time is null
    and (jr.cleaner_id = v_ctx.staff_id or
      (jr.project_coordinator_id = v_ctx.staff_id and jr.cleaner_id is null))
  for update;

  if not found then
    raise exception 'An active Timesheet review was not found for this project';
  end if;

  perform 1 from public.project_tasks
  where id = p_project_task_id for update;
  if not found then
    raise exception 'Task not found';
  end if;

  delete from public.project_task_completions
  where project_task_id = p_project_task_id
    and staff_id = v_ctx.staff_id;

  select count(*)::integer
  into v_remaining_count
  from public.project_task_completions c
  where c.project_task_id = p_project_task_id;

  if v_remaining_count = 0 then
    update public.project_tasks
    set status = 'pending', completed_by = null, completed_at = null, updated_at = now()
    where id = p_project_task_id
      and (status, completed_by, completed_at) is distinct from ('pending'::text, null::uuid, null::timestamptz);
  else
    select c.staff_id, c.completed_at
    into v_first_staff_id, v_first_completed_at
    from public.project_task_completions c
    where c.project_task_id = p_project_task_id
    order by c.completed_at asc, c.staff_id asc
    limit 1;

    update public.project_tasks
    set
      status = 'completed',
      completed_by = v_first_staff_id,
      completed_at = v_first_completed_at,
      updated_at = now()
    where id = p_project_task_id
      and (status, completed_by, completed_at) is distinct from
        ('completed'::text, v_first_staff_id, v_first_completed_at);
  end if;

  select tm.name, tm.username
  into v_name, v_username
  from public.team_members tm where tm.id = v_first_staff_id;

  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'taskId', p_project_task_id,
      'status', case when v_remaining_count > 0 then 'completed' else 'pending' end,
      'completedBy', v_first_staff_id,
      'completedByUsername', v_username,
      'completedByName', v_name,
      'completedAt', v_first_completed_at,
      'completedByCurrentUser', false,
      'completions', public._mobile_project_task_completions_json(p_project_task_id)
    )
  );
end;
$$;

revoke all on function public.mobile_uncomplete_project_task(uuid,uuid,text) from public;
grant execute on function public.mobile_uncomplete_project_task(uuid,uuid,text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
