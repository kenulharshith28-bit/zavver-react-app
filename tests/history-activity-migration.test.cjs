const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const packagePath = process.env.ZONE_SQL_PGLITE_PATH;
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202610230001_mobile_history_activity.sql'), 'utf8');
const review = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const empty = '33333333-3333-4333-8333-333333333333';

for (const optionalGPS of [false, true]) {
  test(`completed activity RPC preserves access checks and review isolation (optional GPS: ${optionalGPS})`, {skip: !packagePath}, async () => {
    const {PGlite} = require(packagePath);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated;
        create table public.job_activity_logs (
          id uuid primary key default gen_random_uuid(), job_review_id uuid,
          event_type text, event_time timestamptz, inside_zone boolean,
          latitude double precision, longitude double precision, note text
          ${optionalGPS ? ', gps_accuracy_metres double precision, gps_observed_at timestamptz' : ''}
        );
        alter table public.job_activity_logs enable row level security;
        revoke all on public.job_activity_logs from public, anon, authenticated;
        insert into public.job_activity_logs(job_review_id,event_type,event_time,inside_zone,note)
          values ('${review}','zone_enter','2026-10-22T01:00:42.900Z',true,'internal retry key'),
                 ('${review}','zone_exit','2026-10-22T01:00:10.123Z',false,'internal retry key'),
                 ('${other}','zone_exit',now(),false,'other shift');
        create function public.mobile_get_job_history_detail(${optionalGPS ? 'p_token text,p_review_id uuid' : 'p_review_id uuid,p_token text'})
        returns jsonb language plpgsql security definer set search_path='' as $$
        begin
          if p_token <> 'valid' then raise exception 'Invalid or expired mobile session'; end if;
          if p_review_id = '${other}' then raise exception 'Not authorized'; end if;
          return jsonb_build_object('success',p_token <> 'failure','data',jsonb_build_object('job',jsonb_build_object(
            'reviewId',case when p_token='mismatch' then '${other}'::uuid else p_review_id end)));
        end; $$;
        revoke all on function public.mobile_get_job_history_detail(${optionalGPS ? 'text,uuid' : 'uuid,text'}) from public;
      `);
      if (optionalGPS) await db.exec("update public.job_activity_logs set gps_accuracy_metres=8, gps_observed_at=event_time");
      await db.exec(migration);
      await db.exec('set role anon');
      const fetch = async (id = review, token = 'valid') => (await db.query(
        'select public.mobile_get_history_activity($1::uuid,$2::text) as result', [id, token])).rows[0].result;
      const result = await fetch();
      assert.equal(result.success, true);
      assert.deepEqual(result.data.map(row => row.eventType), ['zone_exit', 'zone_enter']);
      assert.deepEqual(result.data.map(row => row.insideZone), [false, true]);
      assert.equal(Date.parse(result.data[0].eventTime), Date.parse('2026-10-22T01:00:10.123Z'));
      assert.equal(result.data[0].gpsAccuracyMetres, optionalGPS ? 8 : null);
      assert.ok(!JSON.stringify(result).includes('internal retry key'));
      assert.deepEqual((await fetch(empty)).data, []);
      await assert.rejects(fetch(review, 'expired'), /Invalid or expired/);
      await assert.rejects(fetch(other), /Not authorized/);
      await assert.rejects(fetch(null), /not accessible/);
      await assert.rejects(db.exec('select * from public.job_activity_logs'), /permission denied/);
      // Also reject success=false and an RPC returning a different authorized ID.
      await db.exec('reset role');
      await db.exec(`create or replace function public.mobile_get_job_history_detail(${optionalGPS ? 'p_token text,p_review_id uuid' : 'p_review_id uuid,p_token text'})
        returns jsonb language sql security definer set search_path='' as $$
        select jsonb_build_object('success',p_token <> 'failure','data',jsonb_build_object('job',jsonb_build_object(
          'reviewId',case when p_token='mismatch' then '${other}'::uuid else p_review_id end))) $$`);
      await db.exec('set role authenticated');
      await assert.rejects(fetch(review, 'failure'), /not accessible/);
      await assert.rejects(fetch(review, 'mismatch'), /not accessible/);
      assert.equal((await fetch()).data.length, 2);
      await assert.rejects(db.exec('select * from public.job_activity_logs'), /permission denied/);
    } finally { await db.close(); }
  });
}
