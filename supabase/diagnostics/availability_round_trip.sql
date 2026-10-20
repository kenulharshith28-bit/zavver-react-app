-- Transaction-only test of the deployed RPCs. No test data is committed and
-- no Google Calendar requests are made. Run with Supabase CLI db query --file.
begin;
do $test$
declare
  staff uuid;
  session_token text := gen_random_uuid()::text;
  start_date date := date_trunc('week', date '2099-01-01')::date + 7;
  payload jsonb;
  saved jsonb;
  reopened jsonb;
  period_id uuid;
  row_ids uuid[];
  new_row_ids uuid[];
  rejected boolean;
begin
  select id into staff from public.team_members
  where status = 'Active' and role in ('Cleaner', 'Supervisor') order by id limit 1;
  if staff is null then raise exception 'No eligible worker for rollback-only test'; end if;
  insert into public.mobile_staff_sessions(staff_id, token_hash, expires_at)
  values (staff, extensions.digest(session_token, 'sha256'), now() + interval '5 minutes');

  select jsonb_agg(jsonb_build_object(
    'date', start_date + i, 'isAvailable', i in (0,2), 'is_available', i in (0,2),
    'available_time', null, 'note', case when i in (0,2) then 'Cleaning in Kandy' else null end,
    'person_id', gen_random_uuid() -- Extra phone data must never control identity.
  ) order by i) into payload from generate_series(0,13) i;

  saved := public.mobile_save_availability(start_date, payload, session_token);
  if saved->>'success' <> 'true' then raise exception 'Save failed'; end if;
  period_id := (saved->'data'->>'periodId')::uuid;
  if not exists (select 1 from public.availability_periods where id=period_id and person_id=staff) then
    raise exception 'Save did not use authenticated staff identity';
  end if;
  select array_agg(id order by date) into row_ids from public.availability_days where availability_period_id=period_id;
  reopened := public.mobile_get_availability(start_date, session_token);
  if jsonb_array_length(reopened->'data'->'days') <> 14 or
     reopened->'data'->'days'->0->>'note' <> 'Cleaning in Kandy' or
     reopened->'data'->'days'->2->>'isAvailable' <> 'true' then
    raise exception 'Selected days and notes did not persist';
  end if;

  -- Simulate IDs returned by Calendar, then edit Monday and uncheck Wednesday.
  update public.availability_days set google_calendar_event_id='rollback-fixture-' || date::text,
    calendar_sync_status='synced' where availability_period_id=period_id and is_available;
  payload := jsonb_set(payload, '{0,note}', '"Updated cleaning note"'::jsonb);
  payload := jsonb_set(payload, '{2,isAvailable}', 'false'::jsonb);
  payload := jsonb_set(payload, '{2,is_available}', 'false'::jsonb);
  saved := public.mobile_save_availability(start_date, payload, session_token);
  select array_agg(id order by date) into new_row_ids from public.availability_days where availability_period_id=period_id;
  if (saved->'data'->>'periodId')::uuid <> period_id or row_ids <> new_row_ids then
    raise exception 'Resubmission created duplicate period/day records';
  end if;
  if not exists (select 1 from public.availability_days where availability_period_id=period_id
    and date=start_date and note='Updated cleaning note' and calendar_sync_status='pending_upsert'
    and google_calendar_event_id is not null) then raise exception 'Note edit did not retain event ID and queue update'; end if;
  if not exists (select 1 from public.availability_days where availability_period_id=period_id
    and date=start_date+2 and not is_available and note is null and calendar_sync_status='pending_delete'
    and google_calendar_event_id is not null) then raise exception 'Unchecking did not queue event deletion'; end if;

  rejected := false;
  begin perform public.mobile_save_availability(start_date, payload, 'invalid-test-token');
  exception when others then
    if sqlerrm not ilike '%Invalid or expired mobile session%' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'Invalid session was accepted'; end if;
  rejected := false;
  begin perform public.mobile_save_availability(date_trunc('week', now())::date, payload, session_token);
  exception when others then
    if sqlerrm not ilike '%already started%' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'Started period was editable'; end if;
end;
$test$;
rollback;
select 'PASS: authenticated save/reopen/resubmit, stable row IDs, notes, pending calendar changes, expired session and editing cutoff; all writes rolled back' as result;
