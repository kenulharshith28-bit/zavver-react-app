const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const postgresPackage = process.env.ZONE_SQL_PGLITE_PATH;
const id = number => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;

test('scheduled-job reads require a valid session, matching occurrence and current authorization', {
  skip: !postgresPackage,
}, async () => {
  const {PGlite} = require(postgresPackage);
  const db = new PGlite();
  const [worker, teammate, project, legacyProject, occurrence, legacyOccurrence, sameDayOccurrence, workerReview, teammateReview] =
    Array.from({length: 9}, (_, index) => id(index + 1));

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.team_members(id uuid primary key, role text, status text);
      create table public.projects(
        id uuid primary key, code text, name text, project_title text, project_type text,
        remarks text, address text, location text, postal_code text, latitude numeric, longitude numeric,
        zone_radius_m numeric, zone_polygon jsonb, project_coordinator_id uuid
      );
      create table public.project_team(
        project_id uuid, team_member_id uuid, is_actual_supervisor boolean, created_at timestamptz
      );
      create table public.project_cleaners(project_id uuid, cleaner_id uuid);
      create table public.project_occurrences(
        id uuid primary key, project_id uuid, occurrence_date date, start_time time, end_time time
      );
      create table public.job_reviews(
        id uuid primary key, project_id uuid, occurrence_id uuid, scheduled_date date, cleaner_id uuid
      );
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid, staff_role text)
        language sql as $$
          select id, role from public.team_members where id = case
            when p_token = 'worker-session' then '${worker}'::uuid
            when p_token = 'teammate-session' then '${teammate}'::uuid
          end
        $$;
      create function public._mobile_review_accessible(p_staff uuid, p_role text, p_review uuid)
        returns boolean language sql as $$
          select exists (select 1 from public.job_reviews where id = p_review and cleaner_id = p_staff)
        $$;
      create function public._mobile_team_for_project(p_project uuid)
        returns jsonb language sql as $$
          select jsonb_build_array(jsonb_build_object('id', '${worker}', 'projectId', p_project))
        $$;
      revoke all on function public._mobile_session_context(text) from public;
      revoke all on function public._mobile_review_accessible(uuid, text, uuid) from public;
      revoke all on function public._mobile_team_for_project(uuid) from public;

      insert into public.team_members values
        ('${worker}', 'Cleaner', 'Active'), ('${teammate}', 'Supervisor', 'Active');
      insert into public.projects (id, name, latitude, zone_radius_m, project_coordinator_id) values
        ('${project}', 'Assigned job', 7.4, 25, '${teammate}'),
        ('${legacyProject}', 'Legacy job', 8.4, 15, '${teammate}');
      insert into public.project_team values
        ('${project}', '${worker}', false, '2026-01-01'),
        ('${project}', '${worker}', true, '2026-02-01');
      insert into public.project_occurrences values
        ('${occurrence}', '${project}', '2026-11-23', '09:00', '10:00'),
        ('${legacyOccurrence}', '${legacyProject}', '2026-11-23', '10:00', '11:00');
      insert into public.job_reviews values
        ('${workerReview}', '${project}', null, '2026-11-23', '${worker}'),
        ('${teammateReview}', '${project}', '${occurrence}', '2026-11-23', '${teammate}');
    `);
    const migration = path.join(__dirname, '../supabase/migrations/202611230002_mobile_scheduled_job.sql');
    await db.exec(fs.readFileSync(migration, 'utf8'));
    const getJob = async (token, projectId = project, occurrenceId = occurrence, reviewId = null) => (await db.query(
      'select public.mobile_get_scheduled_job($1, $2, $3, $4) as job',
      [token, projectId, occurrenceId, reviewId],
    )).rows[0].job;

    await db.exec('set role anon');
    await assert.rejects(db.exec('select * from public.projects'), /permission denied/);
    await assert.rejects(db.exec('select * from public.project_occurrences'), /permission denied/);
    await assert.rejects(getJob('expired'), /Invalid or expired/);
    await assert.rejects(getJob('teammate-session'), /not assigned/);
    await assert.rejects(getJob('worker-session', project, legacyOccurrence), /Unable to load the scheduled job/);
    await assert.rejects(getJob('worker-session', project, occurrence, teammateReview), /do not have access/);

    const assigned = await getJob('worker-session');
    assert.equal(assigned.project.id, project);
    assert.equal(assigned.project.zone_radius_m, 25);
    assert.equal(assigned.occurrence.id, occurrence);
    assert.equal(assigned.isProjectSupervisor, true);
    assert.deepEqual(assigned.members, [{id: worker, projectId: project}]);
    const legacy = await getJob('teammate-session', legacyProject, legacyOccurrence);
    assert.equal(legacy.project.id, legacyProject);
    assert.equal(legacy.isProjectSupervisor, true);

    const resume = await getJob('worker-session', project, occurrence, workerReview);
    assert.equal(resume.occurrence.id, occurrence);
    assert.equal(resume.members, null);
    await db.exec(`reset role;
      insert into public.project_occurrences values ('${sameDayOccurrence}', '${project}', '2026-11-23', '11:00', '12:00');
      set role anon;`);
    await assert.rejects(getJob('worker-session', project, occurrence, workerReview), /unique scheduled job/);
    await db.exec(`reset role;
      update public.job_reviews set occurrence_id = '${occurrence}' where id = '${workerReview}';
      set role anon;`);
    await assert.rejects(getJob('worker-session', project, sameDayOccurrence, workerReview), /does not match/);
    assert.equal((await getJob('worker-session', project, occurrence, workerReview)).occurrence.id, occurrence);

    await db.exec(`reset role;
      update public.team_members set status = 'Inactive' where id = '${worker}';
      set role anon;`);
    await assert.rejects(getJob('worker-session'), /Invalid or expired/);
  } finally {
    await db.close();
  }
});
