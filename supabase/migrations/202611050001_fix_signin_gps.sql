begin;

-- Attach the exact client-verified start GPS fix to the Sign In audit row and
-- create one idempotent initial zone_enter event. This uses the same custom
-- mobile-session authorization model as the rest of the Zavvers mobile RPCs.
create or replace function public.mobile_confirm_sign_in_location(
  p_token text,
  p_review_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_gps_accuracy_metres double precision,
  p_gps_observed_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ctx record;
  v_review public.job_reviews%rowtype;
  v_sign_in public.job_activity_logs%rowtype;
  v_zone public.job_activity_logs%rowtype;
  v_event_key text;
begin
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  if p_review_id is null
     or public._mobile_review_accessible(v_ctx.staff_id, v_ctx.staff_role, p_review_id) is not true then
    raise exception 'You cannot update this timesheet.';
  end if;

  select * into v_review
  from public.job_reviews
  where id = p_review_id;

  if not found or v_review.sign_in_time is null or v_review.sign_out_time is not null then
    raise exception 'The shift is not active.';
  end if;

  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180 then
    raise exception 'Valid GPS coordinates are required.';
  end if;

  if p_gps_accuracy_metres is null or p_gps_accuracy_metres < 0 or p_gps_accuracy_metres > 50 then
    raise exception 'A sufficiently accurate GPS reading is required.';
  end if;

  if p_gps_observed_at is null
     or p_gps_observed_at > clock_timestamp() + interval '5 seconds'
     or p_gps_observed_at < v_review.sign_in_time - interval '2 minutes' then
    raise exception 'The GPS observation time is invalid for this sign in.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_review_id::text || ':' || v_ctx.staff_id::text || ':sign-in-gps', 0));

  -- The existing trigger normally creates this row. Update it instead of
  -- creating a second Sign In line.
  select * into v_sign_in
  from public.job_activity_logs
  where job_review_id = p_review_id
    and event_type = 'sign_in'
    and (staff_id = v_ctx.staff_id or staff_id is null)
  order by event_time asc, id asc
  limit 1;

  if found then
    update public.job_activity_logs
    set staff_id = coalesce(staff_id, v_ctx.staff_id),
        latitude = p_latitude,
        longitude = p_longitude,
        inside_zone = true,
        gps_accuracy_metres = p_gps_accuracy_metres,
        gps_observed_at = p_gps_observed_at,
        note = case
          when coalesce(note, '') = '' then 'Shift started; GPS verified inside project zone.'
          else note
        end
    where id = v_sign_in.id
    returning * into v_sign_in;
  else
    insert into public.job_activity_logs(
      job_review_id, staff_id, event_type, event_time,
      latitude, longitude, inside_zone, note,
      gps_accuracy_metres, gps_observed_at
    ) values (
      p_review_id, v_ctx.staff_id, 'sign_in', v_review.sign_in_time,
      p_latitude, p_longitude, true,
      'Shift started; GPS verified inside project zone.',
      p_gps_accuracy_metres, p_gps_observed_at
    ) returning * into v_sign_in;
  end if;

  -- Your current schema already contains gps_event_key. Use a deterministic key
  -- so retries cannot create duplicate initial inside-zone logs.
  v_event_key := 'signin-zone:' || p_review_id::text || ':' || v_ctx.staff_id::text;

  select * into v_zone
  from public.job_activity_logs
  where job_review_id = p_review_id
    and staff_id = v_ctx.staff_id
    and gps_event_key = v_event_key
  limit 1;

  if not found then
    insert into public.job_activity_logs(
      job_review_id, staff_id, event_type, event_time,
      latitude, longitude, inside_zone, note,
      gps_event_key, gps_accuracy_metres, gps_observed_at
    ) values (
      p_review_id, v_ctx.staff_id, 'zone_enter', greatest(p_gps_observed_at, v_review.sign_in_time),
      p_latitude, p_longitude, true,
      'Initial verified inside-zone GPS at shift start.',
      v_event_key, p_gps_accuracy_metres, p_gps_observed_at
    ) returning * into v_zone;
  end if;

  return jsonb_build_object(
    'success', true,
    'sign_in_log_id', v_sign_in.id,
    'zone_log_id', v_zone.id
  );
end;
$function$;

revoke all on function public.mobile_confirm_sign_in_location(text,uuid,double precision,double precision,double precision,timestamptz) from public;
grant execute on function public.mobile_confirm_sign_in_location(text,uuid,double precision,double precision,double precision,timestamptz) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
