-- Deploy BEFORE testing network retries. This migration copies the LIVE function,
-- rather than replacing its validation with an older repository implementation.
-- Both the clone and the public wrapper run in the same transaction.
begin;

do $migration$
declare
  v_function oid := to_regprocedure('public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text)');
  v_definition text;
  v_owner text;
begin
  if v_function is null then
    raise exception 'Deploy the existing session-validated mobile_log_zone_event first.';
  end if;
  if (select prorettype <> 'jsonb'::regtype from pg_proc where oid = v_function) then
    raise exception 'Review the live RPC: expected a jsonb result.';
  end if;
  if to_regprocedure('public._mobile_log_zone_event_validated_v1(text,uuid,text,double precision,double precision,boolean,text)') is not null then
    raise exception 'Zone idempotency migration already installed; do not overwrite the saved live implementation.';
  end if;
  select pg_get_functiondef(v_function), pg_get_userbyid(proowner)
    into v_definition, v_owner from pg_proc where oid = v_function;
  if position('FUNCTION public.mobile_log_zone_event(' in v_definition) = 0 then
    raise exception 'Unexpected live function definition. Review before deployment.';
  end if;
  execute replace(v_definition, 'FUNCTION public.mobile_log_zone_event(',
    'FUNCTION public._mobile_log_zone_event_validated_v1(');
  execute format('alter function public._mobile_log_zone_event_validated_v1(text,uuid,text,double precision,double precision,boolean,text) owner to %I', v_owner);
end;
$migration$;

revoke all on function public._mobile_log_zone_event_validated_v1(text,uuid,text,double precision,double precision,boolean,text)
  from public, anon, authenticated, service_role;

alter table public.job_activity_logs add column mobile_zone_event_key text;
create unique index job_activity_logs_mobile_zone_event_key_idx
  on public.job_activity_logs(job_review_id, staff_id, mobile_zone_event_key)
  where mobile_zone_event_key is not null;

-- CREATE OR REPLACE preserves the deployed function's owner and EXECUTE grants.
create or replace function public.mobile_log_zone_event(
  p_token text,
  p_review_id uuid,
  p_event_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_inside_zone boolean,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ctx record;
  v_key text;
  v_observed_at timestamptz;
  v_log public.job_activity_logs%rowtype;
  v_result jsonb;
  v_before_ids uuid[];
begin
  -- Authenticate and authorize even a replay; never return another worker's log.
  select * into v_ctx from public._mobile_session_context(p_token);
  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;
  if p_review_id is null or public._mobile_review_accessible(v_ctx.staff_id, v_ctx.staff_role, p_review_id) is not true then
    raise exception 'You cannot update this timesheet.';
  end if;
  if p_event_type is null or p_event_type not in ('zone_enter', 'zone_exit')
     or p_inside_zone is distinct from (p_event_type = 'zone_enter') then
    raise exception 'Invalid zone event type or inside-zone value.';
  end if;
  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Valid GPS coordinates are required.';
  end if;

  v_key := substring(coalesce(p_note, '') from '(?:^|; )zone_event_key=(v1:[0-9]{1,16}:(?:inside|outside))$');
  if v_key is not null then
    if split_part(v_key, ':', 3) <> (case when p_inside_zone then 'inside' else 'outside' end) then
      raise exception 'Zone observation key does not match the event.';
    end if;
    v_observed_at := to_timestamp(split_part(v_key, ':', 2)::double precision / 1000);
    if v_observed_at <= '1970-01-01 UTC'::timestamptz or v_observed_at > clock_timestamp() + interval '5 seconds' then
      raise exception 'Invalid GPS observation time.';
    end if;
  end if;

  -- Serialize all requests for this worker/review, including concurrent replays.
  perform pg_advisory_xact_lock(hashtextextended(p_review_id::text || ':' || v_ctx.staff_id::text, 0));
  if v_key is not null then
    select * into v_log from public.job_activity_logs
      where job_review_id = p_review_id and staff_id = v_ctx.staff_id and mobile_zone_event_key = v_key;
    if found then
      if v_log.event_type <> p_event_type or v_log.latitude is distinct from p_latitude
         or v_log.longitude is distinct from p_longitude or v_log.inside_zone is distinct from p_inside_zone
         or v_log.note is distinct from coalesce(p_note, '') then
        raise exception 'Zone observation key reused with a different payload.';
      end if;
      return jsonb_build_object('success', true, 'log_id', v_log.id, 'event_type', v_log.event_type);
    end if;
  end if;

  -- Accommodate the older success-only result without assuming it is deployed.
  select coalesce(array_agg(id), '{}'::uuid[]) into v_before_ids
    from public.job_activity_logs where job_review_id = p_review_id and staff_id = v_ctx.staff_id;
  v_result := public._mobile_log_zone_event_validated_v1(
    p_token, p_review_id, p_event_type, p_latitude, p_longitude, p_inside_zone, coalesce(p_note, ''));
  if v_result->'success' is distinct from 'true'::jsonb then
    raise exception 'The validated zone function did not confirm success.';
  end if;

  select * into v_log from public.job_activity_logs
    where job_review_id = p_review_id and staff_id = v_ctx.staff_id and event_type = p_event_type
      and latitude is not distinct from p_latitude and longitude is not distinct from p_longitude
      and inside_zone is not distinct from p_inside_zone and note is not distinct from coalesce(p_note, '')
      and id <> all(v_before_ids)
      and (v_result->>'log_id' is null or id::text = v_result->>'log_id')
    order by event_time desc limit 1;
  if not found then
    -- Roll back the entire call rather than claim that an unverified insert saved.
    raise exception 'The validated zone function did not produce the expected activity row.';
  end if;
  update public.job_activity_logs set mobile_zone_event_key = v_key,
    event_time = coalesce(v_observed_at, event_time) where id = v_log.id;
  return jsonb_build_object('success', true, 'log_id', v_log.id, 'event_type', v_log.event_type);
end;
$function$;

create function public.mobile_zone_event_capabilities()
returns jsonb language sql immutable set search_path = ''
as $$ select '{"idempotency_version":1}'::jsonb $$;
revoke all on function public.mobile_zone_event_capabilities() from public;
grant execute on function public.mobile_zone_event_capabilities() to anon, authenticated;

notify pgrst, 'reload schema';
commit;
