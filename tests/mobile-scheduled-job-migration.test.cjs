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

test('property condition, Anytime schedules and supervisor photo requirements work in PostgreSQL', {
  skip: !postgresPackage,
}, async () => {
  const {PGlite} = require(postgresPackage);
  const db = new PGlite();
  const [staff, otherStaff, project, otherProject, flexible, fixed, supervisorReview, cleanerReview, incompleteReview] =
    Array.from({length: 9}, (_, index) => id(index + 20));

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema storage;
      create table storage.objects(bucket_id text, name text);
      create table public.team_members(id uuid primary key, code text, name text, username text, role text, status text);
      create table public.projects(
        id uuid primary key, code text, name text, project_title text, project_type text,
        remarks text, address text, location text, postal_code text, latitude numeric, longitude numeric,
        zone_radius_m numeric, zone_polygon jsonb, project_coordinator_id uuid
      );
      create table public.project_team(project_id uuid, team_member_id uuid, is_actual_supervisor boolean, created_at timestamptz);
      create table public.project_cleaners(project_id uuid, cleaner_id uuid);
      create table public.project_occurrences(
        id uuid primary key, project_id uuid, occurrence_date date, start_time text, end_time text,
        is_gps_off boolean not null default false
      );
      create type week_day as enum ('Monday');
      create table public.project_schedule_days(
        project_id uuid, day_of_week week_day, start_time text, end_time text, is_any_time boolean
      );
      create table public.project_media(id uuid, project_id uuid, media_type text, file_path text, uploaded_at timestamptz);
      create type review_status as enum ('Complete', 'Incomplete');
      create table public.job_reviews(
        id uuid primary key, project_id uuid, occurrence_id uuid, scheduled_date date, cleaner_id uuid,
        project_coordinator_id uuid, status review_status default 'Complete', sign_in_time timestamptz, sign_out_time timestamptz
      );
      create table public.job_inspection_media(
        job_review_id uuid, inspection_type text, mime_type text, storage_bucket text, storage_path text
      );
      create function public._mobile_session_context(p_token text) returns table(staff_id uuid, staff_role text)
        language sql as $$select id, role from public.team_members where username = p_token$$;
      create function public._mobile_team_for_project(uuid) returns jsonb language sql as $$select '[]'::jsonb$$;
      create function public._mobile_review_accessible(uuid, text, uuid) returns boolean language sql as $$select true$$;
      insert into public.team_members (id, username, role, status) values
        ('${staff}', 'worker-session', 'Cleaner', 'Active'), ('${otherStaff}', 'other-session', 'Supervisor', 'Active');
      insert into public.projects (id, project_coordinator_id) values
        ('${project}', '${otherStaff}'), ('${otherProject}', '${otherStaff}');
      insert into public.project_team values ('${project}', '${staff}', true, now());
      insert into public.project_occurrences (id, project_id, occurrence_date, start_time, end_time, is_gps_off) values
        ('${flexible}', '${project}', '2026-11-23', '08:00', '09:00', true),
        ('${fixed}', '${project}', '2026-11-23', '11:00', '12:00', default);
      insert into public.project_schedule_days values
        ('${project}', 'Monday', '08:00', '09:00', true),
        ('${project}', 'Monday', '11:00', '12:00', false);
      insert into public.project_media values
        ('${id(30)}','${project}','image','https://example.com/photo.jpg', '2026-11-15T00:00:00Z'),
        ('${id(31)}','${project}','video','https://example.com/video.mp4', '2026-11-16'),
        ('${id(32)}','${otherProject}','image','https://example.com/other.jpg', '2026-11-15');
    `);
    for (const filename of [
      '202611230001_mobile_assigned_schedule.sql',
      '202611230002_mobile_scheduled_job.sql',
      '202611230003_property_condition_anytime.sql',
      '202612010002_restore_scheduled_job_gps_off.sql',
    ]) {
      await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations', filename), 'utf8'));
    }

    await db.exec('set role anon');
    const property = async token => (await db.query(
      'select public.mobile_get_project_condition($1, $2) as result', [project, token],
    )).rows[0].result;
    await assert.rejects(property('expired'), /Invalid or expired/);
    await assert.rejects(property('other-session'), /not assigned/);
    const media = (await property('worker-session')).data.media;
    assert.deepEqual(media.map(item => item.mediaType), ['image', 'video']);
    assert.equal(Date.parse(media[0].uploadedAt), Date.parse('2026-11-15T00:00:00Z'));
    await assert.rejects(db.exec('select * from public.project_media'), /permission denied/);
    const schedule = (await db.query(
      "select public.mobile_get_assigned_schedule('worker-session') as result",
    )).rows[0].result;
    assert.deepEqual(schedule.jobs.map(job => [job.startTime, job.endTime, job.isAnyTime]), [
      ['08:00', '09:00', true], ['11:00', '12:00', false],
    ]);
    for (const [occurrence, anyTime] of [[flexible, true], [fixed, false]]) {
      const details = (await db.query(
        "select public.mobile_get_scheduled_job('worker-session', $1, $2) as result", [project, occurrence],
      )).rows[0].result;
      assert.equal(details.occurrence.is_any_time, anyTime);
      assert.equal(details.occurrence.is_gps_off, occurrence === flexible);
    }
    await assert.rejects(
      db.query("select public.mobile_get_scheduled_job('other-session', $1, $2)", [project, flexible]),
      /not assigned/,
    );

    await db.exec(`reset role;
      insert into public.job_reviews (id, project_id, project_coordinator_id, cleaner_id, sign_in_time) values
        ('${supervisorReview}', '${project}', '${staff}', null, now()),
        ('${incompleteReview}', '${project}', '${staff}', null, now()),
        ('${cleanerReview}', '${project}', '${staff}', '${otherStaff}', now());
    `);
    const finish = reviewId => db.query('update public.job_reviews set sign_out_time = now() where id = $1', [reviewId]);
    await assert.rejects(finish(supervisorReview), /requires at least one pre-inspection photo and one post-inspection photo/);
    await finish(cleanerReview);
    await db.query("update public.job_reviews set status = 'Incomplete', sign_out_time = now() where id = $1", [incompleteReview]);
    await assert.rejects(db.query("update public.job_reviews set status = 'Complete' where id = $1", [incompleteReview]),
      /requires at least one pre-inspection photo/);
    await db.exec(`
      insert into public.job_inspection_media values
        ('${supervisorReview}', 'pre', 'image/jpeg', 'job-inspections', 'pre.jpg'),
        ('${supervisorReview}', 'post', 'image/jpeg', 'job-inspections', 'post.jpg');
      insert into storage.objects values ('job-inspections', 'pre.jpg');
    `);
    await assert.rejects(finish(supervisorReview), /requires at least one pre-inspection photo/);
    await db.exec("insert into storage.objects values ('job-inspections', 'post.jpg')");
    await finish(supervisorReview);
  } finally {
    await db.close();
  }
});
