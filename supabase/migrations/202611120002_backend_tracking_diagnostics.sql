begin;

-- Only a trusted backend/SQL editor can request or read reports. Mobile clients
-- use the existing custom session contract through the two restricted RPCs.
create table if not exists public.mobile_tracking_diagnostic_requests (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.team_members(id) on delete cascade,
  review_id uuid references public.job_reviews(id) on delete cascade,
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  completed_at timestamptz,
  report jsonb,
  check (expires_at > requested_at),
  check ((completed_at is null) = (report is null))
);
create index if not exists mobile_tracking_diagnostic_pending
  on public.mobile_tracking_diagnostic_requests(staff_id, requested_at)
  where completed_at is null;
alter table public.mobile_tracking_diagnostic_requests enable row level security;
revoke all on public.mobile_tracking_diagnostic_requests from public, anon, authenticated;
grant select, insert, delete on public.mobile_tracking_diagnostic_requests to service_role;

create or replace function public.backend_request_tracking_diagnostics(p_staff_id uuid, p_review_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_id uuid;
begin
  insert into public.mobile_tracking_diagnostic_requests(staff_id, review_id)
  values (p_staff_id, p_review_id) returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function public.backend_request_tracking_diagnostics(uuid,uuid) from public, anon, authenticated;
grant execute on function public.backend_request_tracking_diagnostics(uuid,uuid) to service_role;

create or replace function public.mobile_get_tracking_diagnostic_requests(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_ctx record; v_requests jsonb;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'review_id', r.review_id)
    order by r.requested_at, r.id), '[]'::jsonb) into v_requests
  from (
    select id, review_id, requested_at from public.mobile_tracking_diagnostic_requests
    where staff_id = v_ctx.staff_id and completed_at is null and expires_at > now()
    order by requested_at, id limit 5
  ) r;
  return jsonb_build_object('success', true, 'requests', v_requests);
end;
$function$;
revoke all on function public.mobile_get_tracking_diagnostic_requests(text) from public;
grant execute on function public.mobile_get_tracking_diagnostic_requests(text) to anon, authenticated;

create or replace function public.mobile_submit_tracking_diagnostic_report(p_token text, p_request_id uuid, p_report jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_ctx record; v_request public.mobile_tracking_diagnostic_requests%rowtype;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;
  select * into v_request from public.mobile_tracking_diagnostic_requests
  where id = p_request_id and staff_id = v_ctx.staff_id for update;
  if not found then raise exception 'Diagnostic request not found.'; end if;
  -- Idempotent retry after a lost acknowledgement; first response wins.
  if v_request.completed_at is not null then return jsonb_build_object('success', true); end if;
  if v_request.expires_at <= now() then raise exception 'Diagnostic request expired.'; end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' or octet_length(p_report::text) > 65536
    or (p_report->>'schemaVersion') is distinct from '1' then
    raise exception 'Invalid diagnostic report.';
  end if;
  if v_request.review_id is not null and
    (p_report->>'reviewId') is distinct from v_request.review_id::text then
    raise exception 'Diagnostic report does not match the requested review.';
  end if;
  update public.mobile_tracking_diagnostic_requests
  set report = p_report, completed_at = clock_timestamp() where id = v_request.id;
  return jsonb_build_object('success', true);
end;
$function$;
revoke all on function public.mobile_submit_tracking_diagnostic_report(text,uuid,jsonb) from public;
grant execute on function public.mobile_submit_tracking_diagnostic_report(text,uuid,jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
