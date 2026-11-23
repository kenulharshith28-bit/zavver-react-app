const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const packagePath=process.env.ZONE_SQL_PGLITE_PATH;
const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202611120002_backend_tracking_diagnostics.sql'),'utf8');
const staff='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const review='11111111-1111-4111-8111-111111111111';

test('backend diagnostics enforce request/report isolation, expiry, backend-only access and idempotent completion', {skip:!packagePath},async()=>{
  const {PGlite}=require(packagePath),db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.team_members(id uuid primary key);
      create table public.job_reviews(id uuid primary key);
      insert into public.team_members values('${staff}'),('${other}');
      insert into public.job_reviews values('${review}');
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid) language sql security definer as $$
        select case when p_token='other' then '${other}'::uuid else '${staff}'::uuid end where p_token in ('worker','other') $$;
    `);
    await db.exec(migration);await db.exec(migration);
    const request=async(id=staff,reviewId=null)=>(await db.query('select public.backend_request_tracking_diagnostics($1::uuid,$2::uuid) as id',[id,reviewId])).rows[0].id;
    const pending=async(token='worker')=>(await db.query('select public.mobile_get_tracking_diagnostic_requests($1) as data',[token])).rows[0].data.requests;
    const save=async(id,token='worker',report={schemaVersion:1,reviewId:review})=>(await db.query('select public.mobile_submit_tracking_diagnostic_report($1,$2::uuid,$3::jsonb) as data',[token,id,JSON.stringify(report)])).rows[0].data;
    await db.exec('set role service_role');
    const id=await request(staff,review),otherId=await request(other);
    await db.exec('set role anon');
    await assert.rejects(request(),/permission denied/);
    for(const sql of [
      'select * from public.mobile_tracking_diagnostic_requests',
      `insert into public.mobile_tracking_diagnostic_requests(staff_id) values('${staff}')`,
      'delete from public.mobile_tracking_diagnostic_requests',
    ])await assert.rejects(db.exec(sql),/permission denied/);
    assert.deepEqual((await pending()).map(r=>r.id),[id]);
    assert.deepEqual((await pending('other')).map(r=>r.id),[otherId]);
    await assert.rejects(pending('expired-session'),/Invalid or expired/);
    await assert.rejects(save(otherId),/not found/);
    await assert.rejects(save(id,'expired-session'),/Invalid or expired/);
    await assert.rejects(save(id,'worker',{schemaVersion:1,reviewId:'wrong-review'}),/does not match/);
    for(const report of [null,[],{schemaVersion:2},{schemaVersion:1,padding:'x'.repeat(65536)}]) {
      await assert.rejects(save(id,'worker',report),/Invalid diagnostic report/);
    }
    assert.equal((await save(id)).success,true);
    assert.equal((await save(id,'worker',{schemaVersion:1,reviewId:review,changed:true})).success,true);
    assert.deepEqual(await pending(),[]);
    await db.exec('set role service_role');
    const row=(await db.query('select * from public.mobile_tracking_diagnostic_requests where id=$1',[id])).rows[0];
    assert.ok(row.completed_at);assert.equal(row.report.changed,undefined);
    await db.exec('reset role');
    const expired=await request();
    await db.query("update public.mobile_tracking_diagnostic_requests set requested_at=now()-interval '2 days',expires_at=now()-interval '1 day' where id=$1",[expired]);
    await db.exec('set role authenticated');
    assert.deepEqual(await pending(),[]);
    await assert.rejects(save(expired),/expired/);
    await assert.rejects(request(),/permission denied/);
    await assert.rejects(db.exec('select report from public.mobile_tracking_diagnostic_requests'),/permission denied/);
  } finally {await db.close();}
});
