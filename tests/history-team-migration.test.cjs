const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const packagePath=process.env.ZONE_SQL_PGLITE_PATH;
const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/202610200001_mobile_history_team.sql'),'utf8');
const project='11111111-1111-4111-8111-111111111111';
const oldReview='22222222-2222-4222-8222-222222222222';
const newReview='33333333-3333-4333-8333-333333333333';
const activeReview='44444444-4444-4444-8444-444444444444';
const excludedReview='55555555-5555-4555-8555-555555555555';
const lead='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cleaner='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const replacement='cccccccc-cccc-4ccc-8ccc-cccccccccccc';

for(const order of ['uuid,text','text,uuid']){
 test(`history-team migration preserves live authorization, immutable snapshots and honest fallback (${order})`,{skip:!packagePath},async()=>{
  const {PGlite}=require(packagePath);const db=new PGlite();
  try{
   await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create table public.team_members(id uuid primary key,name text,role text);
    create table public.projects(id uuid primary key,project_coordinator_id uuid);
    create table public.project_team(project_id uuid,team_member_id uuid,is_actual_supervisor boolean);
    create table public.project_cleaners(project_id uuid,cleaner_id uuid);
    create table public.job_reviews(id uuid primary key,project_id uuid,sign_in_time timestamptz,sign_out_time timestamptz);
    insert into public.team_members values('${lead}','Project lead','Cleaner'),('${cleaner}','Original cleaner','Supervisor'),('${replacement}','Replacement cleaner','Cleaner');
    insert into public.projects values('${project}','${replacement}');
    insert into public.project_cleaners values('${project}','${replacement}');
    insert into public.project_team values('${project}','${lead}',true),('${project}','${cleaner}',false);
    insert into public.job_reviews values('${oldReview}','${project}',now()-interval '2 days',now()-interval '1 day'),('${activeReview}','${project}',now(),null);
    create function public.mobile_get_job_history_detail(${order==='uuid,text'?'p_review_id uuid,p_token text':'p_token text,p_review_id uuid'})
      returns jsonb language plpgsql security definer set search_path='' as $$
      begin
       if p_token<>'valid-session' then raise exception 'Invalid or expired mobile session';end if;
       if p_review_id='${excludedReview}' or not exists(select 1 from public.job_reviews where id=p_review_id) then raise exception 'Not authorized for this completed job';end if;
       return jsonb_build_object('success',true,'data',jsonb_build_object('job',jsonb_build_object('reviewId',p_review_id,'projectId','${project}')));
      end;$$;
    revoke all on function public.mobile_get_job_history_detail(${order}) from public;
    grant execute on function public.mobile_get_job_history_detail(${order}) to anon;
   `);
   await db.exec(migration);
   const query='select public.mobile_get_history_team($1::uuid,$2::text) as result';
   const fetchTeam=async(id=oldReview,token='valid-session')=>(await db.query(query,[id,token])).rows[0].result.data;
   await db.exec('set role anon');
   const fallback=await fetchTeam();assert.equal(fallback.basis,'current_assignments');assert.equal(fallback.capturedAt,null);
   assert.deepEqual(fallback.members.map(member=>member.id),[lead,cleaner]);
   assert.equal(fallback.members[0].role,'Supervisor');assert.equal(fallback.members[0].baseRole,'Cleaner');
   await assert.rejects(fetchTeam(oldReview,'expired-session'),/Invalid or expired/);
   await assert.rejects(fetchTeam(excludedReview),/Not authorized/);
   await assert.rejects(db.exec('select * from public.mobile_review_team_snapshots'),/permission denied/);
   await assert.rejects(db.query('select public._mobile_team_for_project($1::uuid)',[project]),/permission denied/);
   await db.exec('reset role');
   await db.query('insert into public.job_reviews values($1,$2,now(),null)',[newReview,project]);
   await db.query('delete from public.project_team where team_member_id=$1',[cleaner]);
   await db.query('insert into public.project_team values($1,$2,false)',[project,replacement]);
   await db.query("update public.team_members set name='Renamed cleaner' where id=$1",[cleaner]);
   await db.query('update public.job_reviews set sign_out_time=now() where id in ($1,$2)',[newReview,activeReview]);
   await db.exec('set role anon');
   const historical=await fetchTeam(newReview);assert.equal(historical.basis,'shift_start_snapshot');
   assert.deepEqual(historical.members.map(member=>member.id),[lead,cleaner]);assert.equal(historical.members[1].name,'Original cleaner');assert.ok(historical.capturedAt);
   const atCompletion=await fetchTeam(activeReview);assert.equal(atCompletion.basis,'completion_snapshot');assert.deepEqual(atCompletion.members.map(member=>member.id),[lead,replacement]);
   const stillLive=await fetchTeam(oldReview);assert.equal(stillLive.basis,'current_assignments');assert.deepEqual(stillLive.members.map(member=>member.id),[lead,replacement]);
   await db.exec('reset role');
   await db.exec('delete from public.project_team');
   await db.exec('set role anon');
   const legacy=await fetchTeam();assert.equal(legacy.members.length,1);assert.equal(legacy.members[0].id,replacement);assert.equal(legacy.members[0].role,'Supervisor');
  }finally{await db.close();}
 });
}
