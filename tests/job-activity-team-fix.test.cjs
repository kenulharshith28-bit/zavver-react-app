const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const packagePath = process.env.ZONE_SQL_PGLITE_PATH;
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202610230002_mobile_job_activity_team_fix.sql'), 'utf8');
const project = '11111111-1111-4111-8111-111111111111';
const legacyProject = '22222222-2222-4222-8222-222222222222';
const deniedProject = '33333333-3333-4333-8333-333333333333';
const oldReview = '44444444-4444-4444-8444-444444444444';
const newReview = '55555555-5555-4555-8555-555555555555';
const activeReview = '66666666-6666-4666-8666-666666666666';
const lead = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cleaner = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const legacyStaff = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const outsider = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

test('supplied combined SQL is repeatable and preserves authorization, project roles, snapshots and saved activity', {skip: !packagePath}, async () => {
  const {PGlite} = require(packagePath), db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table public.team_members(id uuid primary key,name text,role text);
      create table public.projects(id uuid primary key,project_coordinator_id uuid);
      create table public.project_team(project_id uuid,team_member_id uuid,is_actual_supervisor boolean);
      create table public.project_cleaners(project_id uuid,cleaner_id uuid);
      create table public.job_reviews(id uuid primary key,project_id uuid,cleaner_id uuid,project_coordinator_id uuid,sign_in_time timestamptz,sign_out_time timestamptz);
      create table public.job_activity_logs(id uuid primary key default gen_random_uuid(),job_review_id uuid,event_type text,event_time timestamptz,note text,inside_zone boolean,latitude double precision,longitude double precision,gps_event_key text,gps_accuracy_metres double precision,gps_observed_at timestamptz);
      alter table public.job_activity_logs enable row level security;
      revoke all on public.job_activity_logs from public,anon,authenticated;
      insert into public.team_members values('${lead}','Actual supervisor','Cleaner'),('${cleaner}','Assigned cleaner','Supervisor'),('${legacyStaff}','Legacy staff','Cleaner'),('${outsider}','Outsider','Cleaner');
      insert into public.projects values('${project}','${legacyStaff}'),('${legacyProject}','${legacyStaff}'),('${deniedProject}',null);
      insert into public.project_team values('${project}','${lead}',true),('${project}','${lead}',false),('${project}','${cleaner}',false);
      insert into public.project_cleaners values('${project}','${legacyStaff}'),('${legacyProject}','${legacyStaff}');
      insert into public.job_reviews values('${oldReview}','${project}','${cleaner}',null,now()-interval '2 days',now()-interval '1 day'),('${activeReview}','${project}','${cleaner}',null,now(),null);
      insert into public.job_activity_logs(job_review_id,event_type,event_time,inside_zone,gps_event_key,gps_accuracy_metres,gps_observed_at)
      values('${oldReview}','zone_enter','2026-10-22T01:00:42.900Z',true,'saved-key',8,'2026-10-22T01:00:42.900Z'),('${oldReview}','zone_exit','2026-10-22T01:00:10.123Z',false,null,null,null),('${activeReview}','sign_in',now(),true,null,null,null);
      create function public.mobile_get_session(p_token text) returns jsonb language sql security definer set search_path='' as $$
        select jsonb_build_object('success',p_token in ('lead','cleaner','legacy','outsider'),'staff',jsonb_build_object('id',case p_token when 'lead' then '${lead}' when 'cleaner' then '${cleaner}' when 'legacy' then '${legacyStaff}' when 'outsider' then '${outsider}' else null end)) $$;
      create function public.mobile_get_job_history_detail(p_token text,p_review_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
      begin
        if p_token <> 'cleaner' then raise exception 'Invalid or expired mobile session'; end if;
        if p_review_id not in ('${oldReview}','${newReview}','${activeReview}') then raise exception 'Not authorized'; end if;
        return jsonb_build_object('success',true,'data',jsonb_build_object('job',jsonb_build_object('reviewId',p_review_id,'projectId','${project}')));
      end; $$;
    `);
    await db.exec(migration); await db.exec(migration);
    assert.equal((await db.query("select count(*)::int as count from pg_trigger where tgname='mobile_snapshot_review_team'")).rows[0].count, 1);
    assert.equal((await db.query('select count(*)::int as count from public.mobile_review_team_snapshots')).rows[0].count, 0);
    assert.equal((await db.query("select count(*)::int as count from information_schema.columns where table_name='job_activity_logs' and column_name='mobile_zone_event_key'")).rows[0].count, 0);
    const team = async (id = project, token = 'cleaner') => (await db.query('select public.mobile_get_project_team($1::uuid,$2::text) as result', [id, token])).rows[0].result.data.members;
    const history = async (id = oldReview, token = 'cleaner') => (await db.query('select public.mobile_get_history_team($1::uuid,$2::text) as result', [id, token])).rows[0].result.data;
    await db.exec('set role anon');
    const assigned = await team();
    assert.deepEqual(assigned.map(member => member.id), [lead,cleaner]);
    assert.equal(assigned[0].role, 'Supervisor'); assert.equal(assigned[0].baseRole, 'Cleaner');
    assert.equal(assigned[1].role, 'Cleaner'); assert.equal(assigned[1].baseRole, 'Supervisor');
    assert.equal((await team(project, 'lead')).length, 2);
    const legacy = await team(legacyProject, 'legacy');
    assert.deepEqual(legacy.map(member => member.id), [legacyStaff]); assert.equal(legacy[0].role, 'Supervisor');
    await assert.rejects(team(project, 'expired'), /Invalid or expired/);
    await assert.rejects(team(project, 'outsider'), /do not have access/);
    await assert.rejects(team(deniedProject), /do not have access/);
    await assert.rejects(team(null), /Project is required/);
    assert.equal((await history()).basis, 'current_assignments');
    await assert.rejects(history(oldReview, 'expired'), /Invalid or expired/);
    const activity = (await db.query('select public.mobile_get_history_activity($1::uuid,$2::text) as result', [oldReview, 'cleaner'])).rows[0].result.data;
    assert.deepEqual(activity.map(row => row.eventType), ['zone_exit','zone_enter']);
    assert.equal(Date.parse(activity[0].eventTime), Date.parse('2026-10-22T01:00:10.123Z'));
    assert.equal(activity[1].gpsAccuracyMetres, 8);
    await assert.rejects(db.exec('select * from public.job_activity_logs'), /permission denied/);
    await assert.rejects(db.exec('select * from public.mobile_review_team_snapshots'), /permission denied/);
    await assert.rejects(db.query('select public._mobile_team_for_project($1::uuid)', [project]), /permission denied/);
    await db.exec('reset role');
    await db.query('insert into public.job_reviews values($1,$2,$3,null,now(),null)', [newReview,project,cleaner]);
    await db.query('delete from public.project_team where team_member_id=$1', [lead]);
    await db.query("update public.team_members set name='Renamed after shift' where id=$1", [lead]);
    await db.query('update public.job_reviews set sign_out_time=now() where id in ($1,$2)', [newReview,activeReview]);
    await db.exec('set role authenticated');
    const saved = await history(newReview);
    assert.equal(saved.basis, 'shift_start_snapshot'); assert.equal(saved.members[0].name, 'Actual supervisor');
    assert.deepEqual(saved.members.map(member => member.id), [lead,cleaner]);
    assert.equal((await history(activeReview)).basis, 'completion_snapshot');
    assert.deepEqual((await history()).members.map(member => member.id), [cleaner]);
  } finally { await db.close(); }
});
