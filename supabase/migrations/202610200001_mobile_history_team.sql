-- Additive migration. Review against the deployed schema before applying.
-- Authorization delegates to the existing history-detail RPC; no RLS is relaxed.
begin;

do $$
begin
  if to_regprocedure('public.mobile_get_job_history_detail(uuid,text)') is null
     and to_regprocedure('public.mobile_get_job_history_detail(text,uuid)') is null then
    raise exception 'Expected the existing history-detail RPC with UUID review and text token arguments; inspect its deployed contract first.';
  end if;
  if to_regclass('public.job_reviews') is null or to_regclass('public.project_team') is null then
    raise exception 'Expected existing job_reviews and project_team tables.';
  end if;
end;
$$;

create table public.mobile_review_team_snapshots (
  review_id uuid primary key references public.job_reviews(id) on delete cascade,
  captured_at timestamptz not null default clock_timestamp(),
  basis text not null check (basis in ('shift_start_snapshot', 'completion_snapshot')),
  members jsonb not null check (jsonb_typeof(members) = 'array')
);
alter table public.mobile_review_team_snapshots enable row level security;
revoke all on public.mobile_review_team_snapshots from public, anon, authenticated;

create function public._mobile_team_for_project(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $function$
  with assigned as (
    -- project_team is authoritative when it has assignments for the project.
    select pt.team_member_id as staff_id,
      bool_or(coalesce(pt.is_actual_supervisor, false)) as supervisor
    from public.project_team pt where pt.project_id = p_project_id
    group by pt.team_member_id
    union all
    select legacy.staff_id, bool_or(legacy.supervisor)
    from (
      select p.project_coordinator_id as staff_id, true as supervisor
      from public.projects p where p.id = p_project_id and p.project_coordinator_id is not null
      union all
      select pc.cleaner_id, false from public.project_cleaners pc where pc.project_id = p_project_id
    ) legacy
    where not exists (select 1 from public.project_team pt where pt.project_id = p_project_id)
    group by legacy.staff_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', tm.id, 'name', tm.name,
    'role', case when a.supervisor then 'Supervisor' else 'Cleaner' end,
    'baseRole', tm.role
  ) order by a.supervisor desc, tm.name, tm.id), '[]'::jsonb)
  from assigned a join public.team_members tm on tm.id = a.staff_id;
$function$;
revoke all on function public._mobile_team_for_project(uuid) from public, anon, authenticated, service_role;

create function public._mobile_snapshot_review_team()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_basis text;
begin
  if new.sign_in_time is null then return new; end if;
  if tg_op = 'INSERT' then
    v_basis := case when new.sign_out_time is null then 'shift_start_snapshot' else 'completion_snapshot' end;
  elsif old.sign_in_time is null then
    v_basis := 'shift_start_snapshot';
  elsif old.sign_out_time is null and new.sign_out_time is not null then
    v_basis := 'completion_snapshot';
  else
    return new;
  end if;
  insert into public.mobile_review_team_snapshots(review_id, basis, members)
    values (new.id, v_basis, public._mobile_team_for_project(new.project_id))
    on conflict (review_id) do nothing;
  return new;
end;
$function$;
revoke all on function public._mobile_snapshot_review_team() from public, anon, authenticated, service_role;
create trigger mobile_snapshot_review_team
  after insert or update of sign_in_time, sign_out_time on public.job_reviews
  for each row execute function public._mobile_snapshot_review_team();

create function public.mobile_get_history_team(p_review_id uuid, p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_detail jsonb;
  v_project_id uuid;
  v_snapshot public.mobile_review_team_snapshots%rowtype;
begin
  -- Run the LIVE session/ownership/completion checks before reading anyone's team.
  v_detail := public.mobile_get_job_history_detail(p_review_id => p_review_id, p_token => p_token)::jsonb;
  if v_detail->'success' is distinct from 'true'::jsonb
     or v_detail #>> '{data,job,reviewId}' is distinct from p_review_id::text then
    raise exception 'This completed job is not accessible.';
  end if;
  v_project_id := (v_detail #>> '{data,job,projectId}')::uuid;
  if v_project_id is null then raise exception 'Completed job project is unavailable.'; end if;
  select * into v_snapshot from public.mobile_review_team_snapshots where review_id = p_review_id;
  if found then
    return jsonb_build_object('success', true, 'data', jsonb_build_object(
      'basis', v_snapshot.basis, 'capturedAt', v_snapshot.captured_at, 'members', v_snapshot.members));
  end if;
  -- Do not backfill old records as though current assignments were historical.
  return jsonb_build_object('success', true, 'data', jsonb_build_object(
    'basis', 'current_assignments', 'capturedAt', null,
    'members', public._mobile_team_for_project(v_project_id)));
end;
$function$;
revoke all on function public.mobile_get_history_team(uuid,text) from public;
grant execute on function public.mobile_get_history_team(uuid,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
