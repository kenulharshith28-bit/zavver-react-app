const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const packagePath = process.env.TASK_SQL_PGLITE_PATH;
const migration = fs.readFileSync(path.join(__dirname,
  '../supabase/migrations/202611120001_multi_user_project_task_completions.sql'), 'utf8');
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const outsider = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const project = '11111111-1111-4111-8111-111111111111';
const otherProject = '22222222-2222-4222-8222-222222222222';
const task = '33333333-3333-4333-8333-333333333333';
const legacy = '33333333-3333-4333-8333-333333333334';
const reviewAlice = '44444444-4444-4444-8444-444444444444';
const reviewBob = '55555555-5555-4555-8555-555555555555';
const closed = '66666666-6666-4666-8666-666666666666';
const unstarted = '77777777-7777-4777-8777-777777777777';
const foreign = '88888888-8888-4888-8888-888888888888';
const coordinator = '99999999-9999-4999-8999-999999999999';

test('multi-user migration preserves legacy ticks, isolates each worker and protects RPC/table access',
  {skip: !packagePath}, async () => {
    const {PGlite} = require(packagePath);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated; create role unrelated;
        alter default privileges in schema public grant execute on functions to anon, authenticated;
        alter default privileges in schema public grant all on tables to anon, authenticated;
        create schema extensions;
        create function extensions.digest(text,text) returns bytea language sql immutable
          as $$ select decode(md5($1),'hex') $$;
        create table public.team_members(id uuid primary key, name text, username text);
        create table public.tasks(id uuid primary key, name text, description text);
        create table public.project_tasks(id uuid primary key,project_id uuid not null,task_id uuid,
          status text not null check(status in ('pending','completed')),completed_by uuid,
          completed_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now());
        create table public.project_team(project_id uuid,team_member_id uuid);
        create table public.job_reviews(id uuid primary key,project_id uuid,cleaner_id uuid,
          project_coordinator_id uuid,sign_in_time timestamptz,sign_out_time timestamptz);
        create table public.mobile_staff_sessions(token_hash bytea,last_seen_at timestamptz);
        insert into public.team_members values
          ('${alice}','Alice','alice'),('${bob}','Bob','bob'),('${outsider}','Outsider',null);
        insert into public.tasks values('${task}','Bedrooms',null);
        insert into public.project_tasks(id,project_id,task_id,status,completed_by,completed_at) values
          ('${task}','${project}','${task}','pending',null,null),
          ('${legacy}','${project}','${task}','completed','${alice}','2026-11-11T10:00:00Z');
        insert into public.project_team values('${project}','${alice}'),('${project}','${bob}');
        insert into public.job_reviews values
          ('${reviewAlice}','${project}','${alice}',null,now(),null),
          ('${reviewBob}','${project}','${bob}','${alice}',now(),null),
          ('${closed}','${project}','${alice}',null,now(),now()),
          ('${unstarted}','${project}','${alice}',null,null,null),
          ('${foreign}','${otherProject}','${alice}',null,now(),null),
          ('${coordinator}','${project}',null,'${alice}',now(),null);
        create function public._mobile_session_context(p_token text)
          returns table(staff_id uuid,staff_role text) language sql security definer as $$
          select case p_token when 'alice' then '${alice}'::uuid when 'bob' then '${bob}'::uuid
            when 'outsider' then '${outsider}'::uuid else null::uuid end, 'cleaner'::text
          where p_token in ('alice','bob','outsider','null-staff') $$;
        create function public._mobile_review_accessible(p_staff_id uuid,p_role text,p_review_id uuid)
          returns boolean language sql security definer as $$ select exists (
          select 1 from public.job_reviews where id=p_review_id and
            (cleaner_id=p_staff_id or project_coordinator_id=p_staff_id)) $$;
        revoke all on public.project_tasks,public.team_members,public.tasks,public.project_team,
          public.job_reviews,public.mobile_staff_sessions from public,anon,authenticated;
      `);
      await db.exec(migration);
      await db.exec(migration);
      const rpc = async (name,token='alice',review=reviewAlice,taskId=task) =>
        (await db.query(`select public.${name}($1::uuid,$2::uuid,$3::text) as result`,
          [review,taskId,token])).rows[0].result.data;
      const preview = async (token='alice',projectId=project) =>
        (await db.query('select public.mobile_preview_project_tasks($1::uuid,$2::text) as result',
          [projectId,token])).rows[0].result.data;
      const list = async (token='alice',review=reviewAlice) =>
        (await db.query('select public.mobile_list_project_tasks($1::uuid,$2::uuid,$3::text) as result',
          [review,project,token])).rows[0].result.data;
      const summary = async () => (await db.query('select status,completed_by,completed_at from public.project_tasks where id=$1', [task])).rows[0];
      assert.equal((await db.query('select count(*)::int as n from public.project_task_completions')).rows[0].n,1);
      assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.project_task_completions'::regclass")).rows[0].relrowsecurity,true);
      await db.exec('set role anon');
      const old = (await preview()).find(item=>item.id===legacy);
      assert.equal(old.completedByCurrentUser,true);
      assert.equal(old.completions[0].name,'Alice');
      assert.equal(old.completions[0].completedAt,'2026-11-11T10:00:00+00:00');
      for(const role of ['anon','authenticated']) {
        await db.exec(`set role ${role}`);
        for(const query of [
          'select * from public.project_task_completions',
          `insert into public.project_task_completions(project_task_id,staff_id) values('${task}','${bob}')`,
          'delete from public.project_task_completions',
          `select public._mobile_project_task_completions_json('${task}')`,
        ]) await assert.rejects(db.exec(query),/permission denied/);
      }
      for(const method of ['mobile_complete_project_task','mobile_uncomplete_project_task']) {
        for(const token of ['invalid','null-staff']) await assert.rejects(rpc(method,token),/Invalid or expired/);
        await assert.rejects(rpc(method,'outsider'),/not assigned/);
        for(const review of [closed,unstarted,foreign,reviewBob,null])
          await assert.rejects(rpc(method,'alice',review),/active Timesheet/);
        await assert.rejects(rpc(method,'alice',reviewAlice,null),/Task not found/);
      }
      await assert.rejects(preview('outsider'),/not assigned/);
      await assert.rejects(preview('invalid'),/Invalid or expired/);
      await assert.rejects(list('bob',reviewAlice),/Active Timesheet/);
      await assert.rejects(list('alice',foreign),/Active Timesheet/);

      const first = await rpc('mobile_complete_project_task');
      assert.equal(first.status,'completed');
      assert.equal(first.completedByCurrentUser,true);
      assert.deepEqual(first.completions.map(c=>c.name),['Alice']);
      const repeated = await rpc('mobile_complete_project_task');
      assert.equal(repeated.completions[0].completedAt,first.completions[0].completedAt);
      const bobView = (await list('bob',reviewBob)).find(item=>item.id===task);
      assert.equal(bobView.completedByCurrentUser,false);
      assert.deepEqual(bobView.completions.map(c=>c.name),['Alice']);
      const bobNoop = await rpc('mobile_uncomplete_project_task','bob',reviewBob);
      assert.equal(bobNoop.status,'completed');
      assert.deepEqual(bobNoop.completions.map(c=>c.name),['Alice']);
      const both = await rpc('mobile_complete_project_task','bob',reviewBob);
      assert.deepEqual(both.completions.map(c=>c.name),['Alice','Bob']);
      const afterAlice = await rpc('mobile_uncomplete_project_task');
      assert.equal(afterAlice.completedByCurrentUser,false);
      assert.equal(afterAlice.status,'completed');
      assert.equal(afterAlice.completedBy,bob);
      assert.equal(afterAlice.completedByName,'Bob');
      assert.deepEqual(afterAlice.completions.map(c=>c.name),['Bob']);
      await db.exec('reset role');
      assert.equal((await summary()).completed_by,bob);
      await db.exec('set role anon');
      const pending = await rpc('mobile_uncomplete_project_task','bob',reviewBob);
      assert.equal(pending.status,'pending');
      assert.equal(pending.completedBy,null);
      assert.deepEqual(pending.completions,[]);
      assert.deepEqual(await rpc('mobile_uncomplete_project_task','bob',reviewBob),pending);
      await db.exec('reset role');
      assert.deepEqual(await summary(),{status:'pending',completed_by:null,completed_at:null});
      await db.exec('set role anon');
      assert.equal((await rpc('mobile_complete_project_task','alice',coordinator)).completedByCurrentUser,true);
      await db.exec('reset role; set role unrelated');
      await assert.rejects(rpc('mobile_complete_project_task'),/permission denied/);
      await assert.rejects(preview(),/permission denied/);
    } finally { await db.close(); }
  });
