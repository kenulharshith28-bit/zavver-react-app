-- Apply after 202610150001, including on databases where 001 is already deployed.
-- Preserve fractional milliseconds from native iPhone GPS observations.
begin;

do $migration$
declare
  v_function oid := to_regprocedure('public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text)');
  v_definition text;
  v_old_pattern text := 'zone_event_key=(v1:[0-9]{1,16}:(?:inside|outside))$';
  v_new_pattern text := 'zone_event_key=(v1:[0-9]{1,16}(?:[.][0-9]{1,6})?:(?:inside|outside))$';
begin
  if v_function is null
     or to_regprocedure('public.mobile_zone_event_capabilities()') is null
     or to_regprocedure('public._mobile_log_zone_event_validated_v1(text,uuid,text,double precision,double precision,boolean,text)') is null then
    raise exception 'Apply 202610150001_mobile_zone_event_idempotency.sql first.';
  end if;
  v_definition := pg_get_functiondef(v_function);
  if position(v_new_pattern in v_definition) > 0 then
    null; -- Safe to re-run; the existing fractional-key parser is already correct.
  elsif position(v_old_pattern in v_definition) > 0 then
    -- Change only this known parser, retaining the live wrapper and all validation.
    execute replace(v_definition, v_old_pattern, v_new_pattern);
  else
    raise exception 'Unexpected live zone-event parser. Review the deployed definition before applying this migration.';
  end if;
end;
$migration$;

create or replace function public.mobile_zone_event_capabilities()
returns jsonb language sql immutable set search_path = ''
as $$ select '{"idempotency_version":1,"fractional_timestamps":true}'::jsonb $$;

notify pgrst, 'reload schema';
commit;
