// Optional PostgreSQL smoke test. PGlite is a separate test tool, not an app dependency.
// Set ZONE_SQL_PGLITE_PATH to its installed package directory, then run with node --test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const packagePath = process.env.ZONE_SQL_PGLITE_PATH;
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202610150001_mobile_zone_event_idempotency.sql'), 'utf8');
const fractionalMigration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202610150002_mobile_zone_fractional_timestamps.sql'), 'utf8');
const review = '11111111-1111-4111-8111-111111111111';
const staff = '22222222-2222-4222-8222-222222222222';

for (const contract of ['success-only', 'success-and-log-id']) {
  test(`migration against ${contract} live function: auth, idempotency, contract, RLS and validation`, { skip: !packagePath }, async () => {
    const { PGlite } = require(packagePath);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role;
        create table public.job_activity_logs (
          id uuid primary key default gen_random_uuid(), job_review_id uuid not null,
          staff_id uuid, event_type text, event_time timestamptz, latitude double precision,
          longitude double precision, inside_zone boolean, note text
        );
        alter table public.job_activity_logs enable row level security;
        revoke all on public.job_activity_logs from public, anon, authenticated;
        create function public._mobile_session_context(p_token text)
          returns table(staff_id uuid, staff_role text) language sql security definer as $$
          select '${staff}'::uuid, 'Cleaner'::text where p_token = 'fixture-session'
        $$;
        create function public._mobile_review_accessible(p_staff uuid, p_role text, p_review uuid)
          returns boolean language sql as $$ select p_staff = '${staff}'::uuid and p_review = '${review}'::uuid $$;
        create function public.mobile_log_zone_event(
          p_token text, p_review_id uuid, p_event_type text, p_latitude double precision,
          p_longitude double precision, p_inside_zone boolean, p_note text default ''
        ) returns jsonb language plpgsql security definer set search_path = public as $$
        declare v_id uuid;
        begin
          -- This represents extra checks in the LIVE implementation that must survive.
          if p_note like '%reject-live-rule%' then raise exception 'Preserved live validation'; end if;
          insert into public.job_activity_logs(job_review_id, staff_id, event_type, event_time, latitude, longitude, inside_zone, note)
            values(p_review_id, '${staff}'::uuid, p_event_type, now(), p_latitude, p_longitude, p_inside_zone, p_note)
            returning id into v_id;
          return ${contract === 'success-only' ? "jsonb_build_object('success', true)" : "jsonb_build_object('success', true, 'log_id', v_id, 'event_type', p_event_type)"};
        end;
        $$;
        revoke all on function public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text) from public;
        grant execute on function public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text) to anon;
      `);
      await db.exec(migration);
      assert.equal((await db.query('select public.mobile_zone_event_capabilities() as c')).rows[0].c.fractional_timestamps, undefined);
      await db.exec(fractionalMigration);
      await db.exec(fractionalMigration); // Already-deployed parser can be upgraded/rechecked safely.
      const privileges = (await db.query(`select
        has_function_privilege('anon', 'public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text)', 'execute') as wrapper,
        has_function_privilege('authenticated', 'public.mobile_log_zone_event(text,uuid,text,double precision,double precision,boolean,text)', 'execute') as preserved_acl,
        has_function_privilege('anon', 'public._mobile_log_zone_event_validated_v1(text,uuid,text,double precision,double precision,boolean,text)', 'execute') as implementation,
        (select relrowsecurity from pg_class where oid = 'public.job_activity_logs'::regclass) as rls`)).rows[0];
      assert.deepEqual(privileges, { wrapper: true, preserved_acl: false, implementation: false, rls: true });
      const timestamp = Date.now() - 5000 + 0.834;
      const note = `GPS accuracy: +/-3m; zone_event_key=v1:${timestamp}:outside`;
      const query = 'select public.mobile_log_zone_event($1,$2,$3,$4,$5,$6,$7) as result';
      const parameters = ['fixture-session', review, 'zone_exit', 7.4, 80.6, false, note];
      await db.exec('set role anon');
      const first = (await db.query(query, parameters)).rows[0].result;
      const replay = (await db.query(query, parameters)).rows[0].result;
      assert.equal(first.success, true);
      assert.equal(first.event_type, 'zone_exit');
      assert.match(first.log_id, /^[0-9a-f-]{36}$/);
      assert.deepEqual(replay, first, 'lost reply replay must return the original row');
      assert.equal((await db.query('select public.mobile_zone_event_capabilities() as c')).rows[0].c.idempotency_version, 1);
      assert.equal((await db.query('select public.mobile_zone_event_capabilities() as c')).rows[0].c.fractional_timestamps, true);
      await assert.rejects(db.query(query, ['expired', ...parameters.slice(1)]), /Invalid or expired/);
      await assert.rejects(db.query(query, ['fixture-session', '33333333-3333-4333-8333-333333333333', ...parameters.slice(2)]), /cannot update/);
      await assert.rejects(db.query(query, [...parameters.slice(0, 3), 7.5, ...parameters.slice(4)]), /different payload/);
      await assert.rejects(db.query(query, [...parameters.slice(0, 5), true, note]), /inside-zone/);
      await assert.rejects(db.query(query, [...parameters.slice(0, 3), 200, ...parameters.slice(4)]), /Valid GPS/);
      await assert.rejects(db.query(query, [...parameters.slice(0, 6), 'reject-live-rule']), /Preserved live validation/);
      await assert.rejects(db.exec("insert into public.job_activity_logs(job_review_id) values ('11111111-1111-4111-8111-111111111111')"), /permission denied/);
      const entryNote = `GPS accuracy: +/-3m; zone_event_key=v1:${Math.ceil(timestamp) + 1000}:inside`;
      await db.query(query, ['fixture-session', review, 'zone_enter', 7.4, 80.6, true, entryNote]);
      await db.exec('reset role');
      const rows = (await db.query('select event_type, extract(epoch from event_time) * 1000 as observed_ms, mobile_zone_event_key from public.job_activity_logs order by event_time')).rows;
      assert.equal(rows.length, 2);
      assert.equal(rows[0].event_type, 'zone_exit');
      assert.equal(rows[1].event_type, 'zone_enter');
      assert.ok(Math.abs(Number(rows[0].observed_ms) - timestamp) < 0.002, 'PostgreSQL preserves fractional observation time to microsecond precision');
      assert.equal(rows[0].mobile_zone_event_key, `v1:${timestamp}:outside`);
    } finally {
      await db.close();
    }
  });
}
