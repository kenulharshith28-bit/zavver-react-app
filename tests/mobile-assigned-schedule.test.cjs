const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

test('Home and Jobs load the assigned schedule with the mobile token and keep their own status rules', async () => {
  const calls = [];
  const staff = {id: 'staff', name: 'Staff member', code: 'ST-1', role: 'Cleaner', username: 'cleaner'};
  const {load} = createLoader({
    '../lib/supabase': {supabase: {
      rpc: async (name, args) => {
        calls.push({name, args});
        const date = args.p_from_date ?? '2026-11-23';
        const job = {
          date,
          projectId: 'project',
          isProjectSupervisor: true,
          activeReviewId: null,
          completedReviewId: null,
          incompleteReviewId: null,
          anyReviewId: null,
        };
        return {data: {staff, jobs: [
          {...job, occurrenceId: 'active', activeReviewId: 'active-review'},
          {...job, occurrenceId: 'complete', completedReviewId: 'complete-review'},
          {...job, occurrenceId: 'incomplete', incompleteReviewId: 'incomplete-review', anyReviewId: 'incomplete-review'},
        ]}, error: null};
      },
    }},
  });

  const home = await load('src/services/homeService.ts').getHomeData('mobile-session');
  const jobs = await load('src/services/jobsService.ts').getJobsForUser('mobile-session');

  assert.deepEqual(home.todayJobs.map(job => [job.reviewId, job.status, job.projectRole]), [
    ['active-review', 'active', 'Supervisor'],
    ['complete-review', 'completed', 'Supervisor'],
    ['incomplete-review', 'pending', 'Supervisor'],
  ]);
  assert.deepEqual(jobs.jobs.map(job => [job.reviewId, job.status]), [
    ['active-review', 'In Progress'],
    ['incomplete-review', 'Incomplete'],
  ]);
  assert.deepEqual(jobs.staff, {id: staff.id, name: staff.name, role: staff.role});
  assert.equal(calls.length, 2);
  for (const {name, args} of calls) {
    assert.equal(name, 'mobile_get_assigned_schedule');
    assert.equal(args.p_token, 'mobile-session');
  }
  assert.match(calls[0].args.p_from_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(calls[1].args.p_from_date, null);
});

test('a rejected mobile session produces a sign-in error', async () => {
  const {load} = createLoader({
    '../lib/supabase': {supabase: {
      rpc: async () => ({data: null, error: {message: 'Invalid or expired mobile session.'}}),
    }},
  });
  await assert.rejects(load('src/services/homeService.ts').getHomeData('expired'), /Please sign in again/);
});

const postgresPackage = process.env.ZONE_SQL_PGLITE_PATH;

test('the schedule migration authorizes the mobile session and scopes project assignments and reviews', {
  skip: !postgresPackage,
}, async () => {
  const {PGlite} = require(postgresPackage);
  const db = new PGlite();
  const lead = '11111111-1111-4111-8111-111111111111';
  const cleaner = '22222222-2222-4222-8222-222222222222';

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.team_members(
        id uuid primary key, code text, name text, username text, role text, status text
      );
      create table public.projects(
        id text primary key, code text, name text, project_title text, project_type text,
        address text, location text, project_coordinator_id uuid
      );
      create table public.project_team(
        project_id text, team_member_id uuid, is_actual_supervisor boolean, created_at timestamptz
      );
      create table public.project_cleaners(project_id text, cleaner_id uuid);
      create table public.project_occurrences(
        id text primary key, project_id text, occurrence_date date, start_time time, end_time time
      );
      create table public.job_reviews(
        id text primary key, project_id text, occurrence_id text, scheduled_date date,
        cleaner_id uuid, project_coordinator_id uuid, sign_in_time timestamptz,
        sign_out_time timestamptz, status text
      );
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid)
        language sql as $$
          select case p_token when 'lead-session' then '${lead}'::uuid else '${cleaner}'::uuid end
          where p_token in ('lead-session', 'cleaner-session')
        $$;
      revoke all on function public._mobile_session_context(text) from public;

      insert into public.team_members values
        ('${lead}', 'LEAD', 'Team lead', 'lead', 'Cleaner', 'Active'),
        ('${cleaner}', 'CLEANER', 'Team cleaner', 'cleaner', 'Supervisor', 'Active');
      insert into public.projects (id, project_coordinator_id) values
        ('shared', null), ('legacy', '${lead}'), ('cleaner-only', null);
      insert into public.project_team values
        ('shared', '${lead}', false, '2026-01-01'),
        ('shared', '${lead}', true, '2026-02-01'),
        ('shared', '${cleaner}', false, '2026-03-01'),
        ('cleaner-only', '${cleaner}', false, '2026-03-01');
      insert into public.project_cleaners values ('cleaner-only', '${lead}');
      insert into public.project_occurrences values
        ('legacy-occurrence', 'legacy', '2026-11-22', '09:00', '10:00'),
        ('first', 'shared', '2026-11-23', '09:00', '10:00'),
        ('second', 'shared', '2026-11-23', '11:00', '12:00'),
        ('other', 'cleaner-only', '2026-11-24', '09:00', '10:00');
      insert into public.job_reviews values
        ('lead-active', 'shared', 'first', '2026-11-23', null, '${lead}', now(), null, 'Pending'),
        ('cleaner-complete', 'shared', 'first', '2026-11-23', '${cleaner}', '${lead}', now(), now(), 'Complete'),
        ('legacy-review', 'legacy', null, '2026-11-22', null, '${lead}', now(), now(), 'Incomplete');
    `);
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/202611230001_mobile_assigned_schedule.sql'), 'utf8'));
    const fetchSchedule = async (token, fromDate = null) => (await db.query(
      'select public.mobile_get_assigned_schedule($1::text, $2::date) as schedule',
      [token, fromDate],
    )).rows[0].schedule;

    await db.exec('set role anon');
    await assert.rejects(db.exec('select * from public.team_members'), /permission denied/);
    await assert.rejects(fetchSchedule('expired'), /Invalid or expired mobile session/);
    await assert.rejects(fetchSchedule(null), /Invalid or expired mobile session/);

    const leadSchedule = await fetchSchedule('lead-session');
    assert.equal(leadSchedule.staff.id, lead);
    assert.deepEqual(leadSchedule.jobs.map(job => job.occurrenceId), ['legacy-occurrence', 'first', 'second']);
    assert.equal(leadSchedule.jobs[0].incompleteReviewId, 'legacy-review');
    assert.equal(leadSchedule.jobs[1].isProjectSupervisor, true);
    assert.equal(leadSchedule.jobs[1].activeReviewId, 'lead-active');
    assert.equal(leadSchedule.jobs[1].completedReviewId, null);
    assert.equal(leadSchedule.jobs[2].anyReviewId, null);

    const cleanerSchedule = await fetchSchedule('cleaner-session', '2026-11-23');
    assert.equal(cleanerSchedule.staff.id, cleaner);
    assert.deepEqual(cleanerSchedule.jobs.map(job => job.occurrenceId), ['first', 'second', 'other']);
    assert.equal(cleanerSchedule.jobs[0].completedReviewId, 'cleaner-complete');
    assert.equal(cleanerSchedule.jobs[0].activeReviewId, null);
    assert.equal(cleanerSchedule.jobs[0].isProjectSupervisor, false);
    assert.deepEqual((await fetchSchedule('lead-session', '2026-11-24')).jobs, []);

    await db.exec("reset role; update public.team_members set status = 'Inactive' where username = 'lead'; set role anon");
    await assert.rejects(fetchSchedule('lead-session'), /Invalid or expired mobile session/);
  } finally {
    await db.close();
  }
});
