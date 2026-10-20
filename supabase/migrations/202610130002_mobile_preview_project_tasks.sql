drop function if exists public.mobile_preview_project_tasks(uuid, text);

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
  select *
  into v_ctx
  from public._mobile_session_context(p_token);

  if not found then
    raise exception 'Invalid or expired mobile session';
  end if;

  if not exists (
    select 1
    from public.project_team as pt
    where pt.project_id = p_project_id
      and pt.team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  update public.mobile_staff_sessions
  set last_seen_at = now()
  where token_hash = extensions.digest(p_token, 'sha256');

  return jsonb_build_object(
    'success',
    true,
    'data',
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id',
            project_task.id,
            'projectId',
            project_task.project_id,
            'taskId',
            project_task.task_id,
            'name',
            task.name,
            'description',
            coalesce(task.description, ''),
            'status',
            project_task.status,
            'completedBy',
            project_task.completed_by,
            'completedByUsername',
            team_member.username,
            'completedByName',
            team_member.name,
            'completedAt',
            project_task.completed_at
          )
          order by project_task.created_at asc
        )
        from public.project_tasks as project_task
        join public.tasks as task
          on task.id = project_task.task_id
        left join public.team_members as team_member
          on team_member.id = project_task.completed_by
        where project_task.project_id = p_project_id
      ),
      '[]'::jsonb
    )
  );
end;
$$;

revoke all on function public.mobile_preview_project_tasks(uuid, text) from public;
grant execute on function public.mobile_preview_project_tasks(uuid, text) to anon;

notify pgrst, 'reload schema';
