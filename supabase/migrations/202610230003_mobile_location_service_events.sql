begin;

create or replace function public.mobile_log_location_service_event(
  p_token text,
  p_review_id uuid,
  p_event_type text,
  p_event_key text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ctx record;
  v_existing public.job_activity_logs%rowtype;
  v_log public.job_activity_logs%rowtype;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  if p_review_id is null
     or public._mobile_review_accessible(v_ctx.staff_id, v_ctx.staff_role, p_review_id) is not true then
    raise exception 'You cannot update this timesheet.';
  end if;

  -- Lock the active review so sign-out cannot race the active-shift check/insert.
  perform 1 from public.job_reviews jr
  where jr.id = p_review_id and jr.sign_in_time is not null and jr.sign_out_time is null
  for update;
  if not found then
    raise exception 'Location-service events can only be logged during an active shift.';
  end if;

  if p_event_type is null or p_event_type not in ('location_off', 'location_restored') then
    raise exception 'Invalid location-service event type.';
  end if;
  if p_event_key is null or length(p_event_key) < 10 or length(p_event_key) > 200
     or p_event_key !~ '^location:(off|restored):[A-Za-z0-9._:-]+$'
     or split_part(p_event_key, ':', 2) is distinct from
        (case when p_event_type = 'location_off' then 'off' else 'restored' end) then
    raise exception 'Invalid location-service event key.';
  end if;
  if length(coalesce(p_note, '')) > 500 then
    raise exception 'Location-service note is too long.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_review_id::text || ':' || v_ctx.staff_id::text || ':location-service', 0)
  );
  select * into v_existing from public.job_activity_logs
  where job_review_id = p_review_id and staff_id = v_ctx.staff_id and gps_event_key = p_event_key
  limit 1;
  if found then
    if v_existing.event_type is distinct from p_event_type then
      raise exception 'Location-service event key was reused with a different event type.';
    end if;
    return jsonb_build_object('success', true, 'log_id', v_existing.id, 'event_type', v_existing.event_type);
  end if;

  insert into public.job_activity_logs (
    job_review_id, staff_id, event_type, event_time, latitude, longitude, inside_zone,
    note, gps_event_key, gps_accuracy_metres, gps_observed_at
  ) values (
    p_review_id, v_ctx.staff_id, p_event_type, clock_timestamp(), null, null, null,
    coalesce(p_note, ''), p_event_key, null, null
  ) returning * into v_log;

  return jsonb_build_object('success', true, 'log_id', v_log.id, 'event_type', v_log.event_type);
end;
$function$;

revoke all on function public.mobile_log_location_service_event(text,uuid,text,text,text) from public;
grant execute on function public.mobile_log_location_service_event(text,uuid,text,text,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
