-- Read saved activity even when the existing history summary omits activityLogs.
-- Keep the deployed history RPC as the authority for session and review access.
begin;

do $$
begin
  if to_regprocedure('public.mobile_get_job_history_detail(uuid,text)') is null
     and to_regprocedure('public.mobile_get_job_history_detail(text,uuid)') is null then
    raise exception 'Expected the existing session-validated history-detail RPC.';
  end if;
  if to_regclass('public.job_activity_logs') is null then
    raise exception 'Expected the existing job_activity_logs table.';
  end if;
end;
$$;

create function public.mobile_get_history_activity(p_review_id uuid, p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_detail jsonb;
  v_logs jsonb;
begin
  v_detail := public.mobile_get_job_history_detail(p_review_id => p_review_id, p_token => p_token)::jsonb;
  if p_review_id is null or v_detail->'success' is distinct from 'true'::jsonb
     or v_detail #>> '{data,job,reviewId}' is distinct from p_review_id::text then
    raise exception 'This completed job is not accessible.';
  end if;

  -- Scope to the authorized review, never all occurrences/staff on a project.
  -- to_jsonb accommodates optional GPS fields on older deployed schemas.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'eventType', l.event_type,
    'eventTime', l.event_time,
    'note', null,
    'insideZone', l.inside_zone,
    'latitude', l.latitude,
    'longitude', l.longitude,
    'gpsAccuracyMetres', to_jsonb(l)->'gps_accuracy_metres',
    'gpsObservedAt', to_jsonb(l)->'gps_observed_at'
  ) order by l.event_time, l.id), '[]'::jsonb) into v_logs
  from public.job_activity_logs l where l.job_review_id = p_review_id;

  return jsonb_build_object('success', true, 'data', v_logs);
end;
$function$;
revoke all on function public.mobile_get_history_activity(uuid,text) from public;
grant execute on function public.mobile_get_history_activity(uuid,text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
