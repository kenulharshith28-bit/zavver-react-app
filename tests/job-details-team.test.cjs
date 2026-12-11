const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

function harness(overrides = {}) {
  const calls = [];
  const data = {
    project: {id: 'project-one', project_coordinator_id: 'old-supervisor', location: 'Saved address'},
    occurrence: {id: 'occurrence-one', occurrence_date: '2026-10-23', is_gps_off: false},
    isProjectSupervisor: false,
    members: [
      {id: 'lead', name: 'Project lead', role: 'Supervisor', baseRole: 'Cleaner'},
      {id: 'cleaner', name: 'Assigned cleaner', role: 'Cleaner', baseRole: 'Supervisor'},
    ],
    ...overrides.data,
  };
  const {load} = createLoader({
    '../utils/currentUser': {getMobileSessionToken: async () => overrides.token === undefined ? 'mobile-token' : overrides.token},
    '../lib/supabase': {supabase: {
      from: () => assert.fail('Job Details must not read tables directly'),
      rpc: async (name, args) => {
        calls.push({name, args});
        return overrides.error ? {data: null, error: overrides.error} : {data, error: null};
      },
    }},
  });
  return {calls, get: () => load('src/services/jobDetailsService.ts').getJobDetails('project-one', 'occurrence-one')};
}

test('Job Details gets assigned staff through the mobile RPC and groups by project role, preserving HR roles', async () => {
  const h = harness(), result = await h.get();
  assert.deepEqual(h.calls, [{
    name: 'mobile_get_scheduled_job',
    args: {p_project_id: 'project-one', p_occurrence_id: 'occurrence-one', p_review_id: null, p_token: 'mobile-token'},
  }]);
  assert.deepEqual(result.supervisor, {id: 'lead', code: null, name: 'Project lead', role: 'Cleaner'});
  assert.deepEqual(result.cleaners, [{id: 'cleaner', code: null, name: 'Assigned cleaner', role: 'Supervisor'}]);
  assert.equal(result.project.supervisorId, 'lead');
  assert.equal(result.project.address, 'Saved address');
});

test('Job Details tolerates empty teams and filters invalid staff records as guided', async () => {
  for (const members of [[], undefined, [null, {id: 12}, {id: 'x', name: 'Invalid', role: 'Admin'}]]) {
    const result = await harness({data: {members}}).get();
    assert.equal(result.supervisor, null); assert.deepEqual(result.cleaners, []);
    assert.equal(result.project.supervisorId, 'old-supervisor');
  }
});

test('Job Details preserves boolean GPS settings and rejects missing or invalid settings', async () => {
  const getWithOccurrence = occurrence => harness({data: {occurrence: {id: 'occurrence-one', ...occurrence}}}).get();
  for (const is_gps_off of [true, false]) {
    const result = await getWithOccurrence({is_gps_off});
    assert.equal(result.occurrence.isGpsOff, is_gps_off);
  }
  for (const occurrence of [{}, {is_gps_off: null}, {is_gps_off: 'true'}]) {
    await assert.rejects(getWithOccurrence(occurrence), /missing the GPS setting.*latest Supabase migration/);
  }
});

test('Job Details reports missing/expired sessions, unavailable RPCs, and denied assignment access', async () => {
  const missing = harness({token: null});
  await assert.rejects(missing.get(), /session has expired/);
  assert.equal(missing.calls.length, 0);
  for (const [error, message] of [
    [{message: 'Invalid or expired mobile session'}, /session has expired/],
    [{code: 'PGRST202'}, /requires the latest Supabase migration/],
    [{code: '42883'}, /Unable to load the scheduled job/],
    [{code: 'P0001', message: 'You are not assigned to this project.'}, /not assigned/],
  ]) await assert.rejects(harness({error}).get(), message);
});

test('Job Details still rejects missing projects and mismatched scheduled occurrences', async () => {
  await assert.rejects(harness({error: {code: 'P0001', message: 'Unable to load project details.'}}).get(), /Unable to load project details/);
  await assert.rejects(harness({data: {occurrence: {id: 'other'}}}).get(), /Unable to load the scheduled job/);
});

test('property condition accepts photo and video URLs and uses the active mobile session', async () => {
  const calls = [];
  const {load} = createLoader({
    '../utils/currentUser': {getMobileSessionToken: async () => 'mobile-token'},
    '../lib/supabase': {supabase: {rpc: async (name, args) => {
      calls.push({name, args});
      return {data: {success: true, data: {media: [
        {id: 'photo', mediaType: 'image', filePath: 'https://example.com/photo.jpg'},
        {id: 'video', mediaType: 'video', filePath: 'https://example.com/video.mp4'},
        {id: 'ignore', mediaType: 'video', filePath: 'javascript:void(0)'},
      ]}}, error: null};
    }}},
  });
  const result = await load('src/services/propertyConditionService.ts').loadPropertyCondition('property');
  assert.deepEqual(calls, [{
    name: 'mobile_get_project_condition', args: {p_project_id: 'property', p_token: 'mobile-token'},
  }]);
  assert.deepEqual(result.media.map(({id, mediaType}) => [id, mediaType]), [['photo', 'photo'], ['video', 'video']]);
});
