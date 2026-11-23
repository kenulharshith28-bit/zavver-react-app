begin;

-- The current data dictionary already has name, address, phone, email, BSB and
-- bank account number on team_members. Account name is the only missing payment
-- field required by the worker-to-company invoice.
alter table public.team_members
  add column if not exists bank_account_name text;

create or replace function public.mobile_get_invoice_worker_profile(
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ctx record;
  v_member public.team_members%rowtype;
begin
  select * into v_ctx
  from public._mobile_session_context(p_token);

  if not found or v_ctx.staff_id is null then
    raise exception 'Invalid or expired mobile session.';
  end if;

  select * into v_member
  from public.team_members
  where id = v_ctx.staff_id;

  if not found then
    raise exception 'Worker profile was not found.';
  end if;

  return jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'id', v_member.id,
      'name', v_member.name,
      'address', nullif(btrim(coalesce(v_member.address, '')), ''),
      'phone', nullif(btrim(coalesce(v_member.phone, '')), ''),
      'email', nullif(btrim(coalesce(v_member.email, '')), ''),
      'abn', nullif(btrim(coalesce(v_member.abn, '')), ''),
      'accountName', nullif(btrim(coalesce(v_member.bank_account_name, '')), ''),
      'bsb', nullif(btrim(coalesce(v_member.bsb, '')), ''),
      'accountNumber', nullif(btrim(coalesce(v_member.bank_account_number, '')), '')
    )
  );
end;
$function$;

revoke all on function public.mobile_get_invoice_worker_profile(text) from public;
grant execute on function public.mobile_get_invoice_worker_profile(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
