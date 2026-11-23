begin;

-- Undo a checklist completion using the same mobile-session, project-team and
-- review-ownership checks as mobile_complete_project_task. Completed shifts
-- cannot be edited. The existing completion RPC is preserved for installed apps.
create or replace function public.mobile_uncomplete_project_task(
  p_job_review_id uuid,
  p_project_task_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ctx record;
  v_project_id uuid;
  v_task public.project_tasks%rowtype;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session';
  end if;

  select project_id into v_project_id
  from public.project_tasks where id = p_project_task_id;
  if not found then
    raise exception 'Task not found';
  end if;

  if not exists (
    select 1 from public.project_team
    where project_id = v_project_id and team_member_id = v_ctx.staff_id
  ) then
    raise exception 'You are not assigned to this project';
  end if;

  -- Match the existing task RPC's ownership rule and serialize against sign-out.
  perform 1 from public.job_reviews jr
  where jr.id = p_job_review_id and jr.project_id = v_project_id
    and jr.sign_in_time is not null and jr.sign_out_time is null
    and (jr.cleaner_id = v_ctx.staff_id or
      (jr.project_coordinator_id = v_ctx.staff_id and jr.cleaner_id is null))
  for update;
  if not found then
    raise exception 'An active Timesheet review was not found for this project';
  end if;

  select * into v_task from public.project_tasks
  where id = p_project_task_id for update;
  if not found then
    raise exception 'Task not found';
  end if;

  -- Repeated undo requests have the same result and do not rewrite timestamps.
  if v_task.status <> 'pending' or v_task.completed_by is not null or v_task.completed_at is not null then
    update public.project_tasks
    set status = 'pending', completed_by = null, completed_at = null, updated_at = now()
    where id = p_project_task_id
    returning * into v_task;
  end if;

  return jsonb_build_object('success', true, 'data', jsonb_build_object(
    'taskId', v_task.id, 'status', v_task.status,
    'completedBy', null, 'completedByUsername', null,
    'completedByName', null, 'completedAt', null
  ));
end;
$function$;

revoke all on function public.mobile_uncomplete_project_task(uuid,uuid,text) from public;
grant execute on function public.mobile_uncomplete_project_task(uuid,uuid,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
