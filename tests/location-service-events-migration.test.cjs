const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const packagePath = process.env.ZONE_SQL_PGLITE_PATH;
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202610230003_mobile_location_service_events.sql'), 'utf8');
const review = '11111111-1111-4111-8111-111111111111';
const closed = '22222222-2222-4222-8222-222222222222';
const unstarted = '33333333-3333-4333-8333-333333333333';
const denied = '44444444-4444-4444-8444-444444444444';
const staff = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherStaff = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('location-service RPC enforces active/session access, idempotency and null GPS without altering zone rows', {skip: !packagePath}, async () => {
  const {PGlite} = require(packagePath), db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table public.job_reviews(id uuid primary key,sign_in_time timestamptz,sign_out_time timestamptz);
      create table public.job_activity_logs(
        id uuid primary key default gen_random_uuid(), job_review_id uuid not null references public.job_reviews,
        staff_id uuid, event_type text not null, event_time timestamptz, latitude double precision, longitude double precision,
        inside_zone boolean, note text, gps_event_key text, gps_accuracy_metres double precision, gps_observed_at timestamptz
      );
      create unique index job_activity_logs_gps_event_key_unique on public.job_activity_logs(job_review_id,staff_id,gps_event_key) where gps_event_key is not null;
      alter table public.job_activity_logs enable row level security;
      revoke all on public.job_activity_logs from public,anon,authenticated;
      insert into public.job_reviews values('${review}',now(),null),('${closed}',now()-interval '2 hours',now()),('${unstarted}',null,null),('${denied}',now(),null);
      insert into public.job_activity_logs(job_review_id,staff_id,event_type,event_time,latitude,longitude,inside_zone,note,gps_event_key)
        values('${review}','${staff}','zone_enter',now(),7.4,80.6,true,'Original GPS event','zone-original');
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid,staff_role text) language sql security definer as $$
        select case when p_token='other-session' then '${otherStaff}'::uuid else '${staff}'::uuid end,'Cleaner'::text where p_token in ('valid-session','other-session') $$;
      create function public._mobile_review_accessible(p_staff_id uuid,p_role text,p_review_id uuid) returns boolean language sql as $$
        select p_staff_id in ('${staff}','${otherStaff}') and p_review_id in ('${review}','${closed}','${unstarted}') $$;
    `);
    await db.exec(migration); await db.exec(migration);
    const save = async (overrides = {}) => {
      const args = {token: 'valid-session', review, type: 'location_off', key: 'location:off:outage-one', note: 'Location Services remained off for two minutes.', ...overrides};
      return (await db.query('select public.mobile_log_location_service_event($1::text,$2::uuid,$3::text,$4::text,$5::text) as result', [args.token,args.review,args.type,args.key,args.note])).rows[0].result;
    };
    await db.exec('set role anon');
    const first = await save(); assert.equal(first.success, true); assert.equal(first.event_type, 'location_off');
    const replay = await save({note: 'A later retry note'}); assert.equal(replay.log_id, first.log_id);
    const concurrent = await Promise.all([save(),save()]); assert.ok(concurrent.every(row => row.log_id === first.log_id));
    const restored = await save({type: 'location_restored', key: 'location:restored:outage-one', note: null});
    assert.equal(restored.event_type, 'location_restored'); assert.notEqual(restored.log_id, first.log_id);
    const another = await save({token: 'other-session'}); assert.notEqual(another.log_id, first.log_id);
    await assert.rejects(save({token: 'expired'}), /Invalid or expired/);
    await assert.rejects(save({review: denied}), /cannot update/);
    await assert.rejects(save({review: null}), /cannot update/);
    await assert.rejects(save({review: closed}), /active shift/);
    await assert.rejects(save({review: unstarted}), /active shift/);
    for (const type of [null,'zone_exit','other']) await assert.rejects(save({type}), /Invalid location-service event type/);
    for (const key of [null,'short','location:restored:wrong-type','location:off:has space',`location:off:${'a'.repeat(200)}`]) {
      await assert.rejects(save({key}), /Invalid location-service event key/);
    }
    await assert.rejects(save({note: 'a'.repeat(501)}), /note is too long/);
    await assert.rejects(db.exec('select * from public.job_activity_logs'), /permission denied/);
    await db.exec('reset role');
    const rows = (await db.query('select * from public.job_activity_logs order by event_time,id')).rows;
    assert.equal(rows.length, 4);
    const original = rows.find(row => row.event_type === 'zone_enter');
    assert.equal(original.latitude, 7.4); assert.equal(original.longitude, 80.6); assert.equal(original.gps_event_key, 'zone-original');
    for (const row of rows.filter(row => row.event_type !== 'zone_enter')) {
      for (const field of ['latitude','longitude','inside_zone','gps_accuracy_metres','gps_observed_at']) assert.equal(row[field], null);
      assert.ok(row.event_time); assert.ok(row.gps_event_key.startsWith('location:'));
    }
    assert.equal(rows.find(row => row.id === first.log_id).note, 'Location Services remained off for two minutes.');
    assert.equal((await db.query("select relrowsecurity as rls from pg_class where oid='public.job_activity_logs'::regclass")).rows[0].rls, true);
    await db.exec('set role authenticated');
    assert.equal((await save()).log_id, first.log_id);
  } finally { await db.close(); }
});
