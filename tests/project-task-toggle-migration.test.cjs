const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const packagePath=process.env.TASK_SQL_PGLITE_PATH;
const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202611060001_mobile_uncomplete_project_task.sql'),'utf8');
const worker='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const project='11111111-1111-4111-8111-111111111111',otherProject='22222222-2222-4222-8222-222222222222';
const task='33333333-3333-4333-8333-333333333333';
const review='44444444-4444-4444-8444-444444444444',closed='55555555-5555-4555-8555-555555555555';
const unstarted='66666666-6666-4666-8666-666666666666',foreign='77777777-7777-4777-8777-777777777777';
const otherReview='88888888-8888-4888-8888-888888888888',coordinator='99999999-9999-4999-8999-999999999999';

test('undo RPC persists pending, clears completion metadata, is idempotent and enforces active owned-review access', {skip:!packagePath},async()=>{
  const {PGlite}=require(packagePath),db=new PGlite();
  try{
    await db.exec(`
      create role anon;create role authenticated;create role unrelated;
      create table public.project_tasks(id uuid primary key,project_id uuid not null,status text not null check(status in ('pending','completed')),completed_by uuid,completed_at timestamptz,updated_at timestamptz not null);
      create table public.project_team(project_id uuid,team_member_id uuid);
      create table public.job_reviews(id uuid primary key,project_id uuid,cleaner_id uuid,project_coordinator_id uuid,sign_in_time timestamptz,sign_out_time timestamptz);
      insert into public.project_tasks values('${task}','${project}','completed','${other}',now()-interval '1 hour',now()-interval '1 hour');
      insert into public.project_team values('${project}','${worker}');
      insert into public.job_reviews values
        ('${review}','${project}','${worker}',null,now(),null),
        ('${closed}','${project}','${worker}',null,now()-interval '2 hours',now()),
        ('${unstarted}','${project}','${worker}',null,null,null),
        ('${foreign}','${otherProject}','${worker}',null,now(),null),
        ('${otherReview}','${project}','${other}',null,now(),null),
        ('${coordinator}','${project}',null,'${worker}',now(),null);
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid) language sql security definer as $$
        select case when p_token='other' then '${other}'::uuid when p_token='null-staff' then null::uuid else '${worker}'::uuid end where p_token in ('valid','other','null-staff') $$;
      alter table public.project_tasks enable row level security;
      revoke all on public.project_tasks,public.job_reviews,public.project_team from public,anon,authenticated;
    `);
    await db.exec(migration);await db.exec(migration);
    const undo=async(overrides={})=>(await db.query('select public.mobile_uncomplete_project_task($1::uuid,$2::uuid,$3::text) as result',
      [overrides.review===undefined?review:overrides.review,overrides.task===undefined?task:overrides.task,overrides.token??'valid'])).rows[0].result;
    await db.exec('set role anon');
    for(const token of ['invalid','null-staff'])await assert.rejects(undo({token}),/Invalid or expired/);
    await assert.rejects(undo({token:'other'}),/not assigned/);
    for(const denied of [closed,unstarted,foreign,otherReview,null])await assert.rejects(undo({review:denied}),/active Timesheet/);
    await assert.rejects(undo({task:null}),/Task not found/);
    await assert.rejects(db.exec("update public.project_tasks set status='pending'"),/permission denied/);
    const first=await undo();
    assert.deepEqual(first,{success:true,data:{taskId:task,status:'pending',completedBy:null,completedByUsername:null,completedByName:null,completedAt:null}});
    await db.exec('reset role');const saved=(await db.query('select * from public.project_tasks')).rows[0];
    assert.equal(saved.status,'pending');assert.equal(saved.completed_by,null);assert.equal(saved.completed_at,null);
    await db.exec('set role authenticated');assert.deepEqual(await undo(),first);
    await db.exec('reset role');assert.equal((await db.query('select updated_at from public.project_tasks')).rows[0].updated_at.toISOString(),saved.updated_at.toISOString());
    await db.exec(`update public.project_tasks set status='completed',completed_by='${worker}',completed_at=now()`);
    await db.exec('set role anon');assert.equal((await undo({review:coordinator})).data.status,'pending');
    await db.exec('reset role');await db.exec('set role unrelated');await assert.rejects(undo(),/permission denied/);
  }finally{await db.close();}
});
