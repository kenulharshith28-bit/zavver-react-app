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

test('Job Details bypasses GPS only for GPS-off jobs and hides stale controls after a failed refresh', async () => {
  const states = [], routes = [];
  let index = 0, focus, isGpsOff = false;
  const route = {jobId: 'project-one', occurrenceId: 'occurrence-one'};
  const chrome = Object.fromEntries(
    ['Card', 'EmptyState', 'ErrorState', 'GradientButton', 'LoadingState', 'StatusPill', 'ZevversScreen'].map(name => [name, name]),
  );
  const screen = createLoader({
    react: {
      useCallback: callback => callback,
      useEffect: () => {},
      useMemo: callback => callback(),
      useRef: current => ({current}),
      useState: initial => {
        const position = index++;
        if (!(position in states)) states[position] = typeof initial === 'function' ? initial() : initial;
        return [states[position], value => { states[position] = value; }];
      },
    },
    'react-native': {Modal: 'Modal', Pressable: 'Pressable', Text: 'Text', View: 'View'},
    '@expo/vector-icons': {Ionicons: 'Ionicons'},
    'expo-linear-gradient': {LinearGradient: 'LinearGradient'},
    'expo-router': {
      useFocusEffect: callback => { focus = callback; },
      useLocalSearchParams: () => route,
      useRouter: () => ({push: target => routes.push(target)}),
    },
    '../components/ZevversChrome': chrome,
    '../components/ProjectTaskChecklist': 'ProjectTaskChecklist',
    '../components/PropertyConditionCard': {PropertyConditionCard: 'PropertyConditionCard'},
    '../services/gpsService': {
      validWorkZone: () => true,
      getFreshGPSFix: () => assert.fail('Loading the screen must not request location'),
      getVerifiedInsideGPSFix: () => assert.fail('GPS-off start must not request location'),
    },
    '../services/jobDetailsService': {getJobDetails: async (jobId, occurrenceId) => {
      assert.deepEqual({jobId, occurrenceId}, route);
      const h = harness({data: {occurrence: {
        id: occurrenceId, occurrence_date: '2026-10-23', start_time: '08:00', end_time: '09:00', is_gps_off: isGpsOff,
      }}});
      return h.get();
    }},
    '../services/projectTasksService': {previewProjectTasks: async () => []},
    '../styles/JobDetailsScreen.styles': {styles: {rangeMap: 'rangeMap'}},
    '../styles/zavverTheme': {colors: {}},
  }).load('app/jobs/[jobId].tsx').default;

  function render() {
    index = 0;
    const nodes = [], texts = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (typeof node === 'string') texts.push(node);
      if (!node || typeof node !== 'object') return;
      nodes.push(node);
      visit(node.props?.children);
    }
    visit(screen());
    return {nodes, texts, start: nodes.find(node => node.type === 'GradientButton')};
  }
  async function refocus() {
    render();
    focus();
    await new Promise(resolve => setImmediate(resolve));
    return render();
  }

  const gpsOn = await refocus();
  assert.equal(gpsOn.start.props.disabled, true);
  assert.ok(gpsOn.texts.includes('Location Not Verified'));
  assert.ok(gpsOn.texts.includes('Enable Location'));

  isGpsOff = true;
  const gpsOff = await refocus();
  assert.ok(gpsOff.texts.includes('Location Tracking Disabled'));
  assert.ok(gpsOff.texts.includes('GPS tracking has been disabled by the administrator for this job.'));
  for (const label of ['Enable Location', 'Distance', 'Location Not Verified']) assert.ok(!gpsOff.texts.includes(label));
  assert.ok(!gpsOff.nodes.some(node => node.props?.style === 'rangeMap'));
  assert.equal(gpsOff.start.props.disabled, false);
  gpsOff.start.props.onPress();
  assert.deepEqual(routes, [{pathname: '/jobs/[jobId]/timesheet', params: route}]);

  isGpsOff = undefined;
  const failed = await refocus();
  assert.equal(failed.start, undefined);
  assert.match(failed.nodes.find(node => node.type === 'ErrorState').props.message, /missing the GPS setting/);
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

test('property condition opens signed media links and preserves inline photos', async () => {
  const calls = [];
  const signedVideo = 'https://example.supabase.co/storage/v1/object/sign/project-condition-media/video.mp4?token=fixture';
  const expiresAt = 123456789;
  const {load} = createLoader({
    '../utils/currentUser': {getMobileSessionToken: async () => 'mobile-token'},
    '../lib/supabase': {supabase: {functions: {invoke: async (name, args) => {
      calls.push({name, args});
      return {data: {success: true, data: {media: [
        {id: 'video', mediaType: 'video', filePath: signedVideo, expiresAt},
        {id: 'photo', mediaType: 'image', filePath: 'data:image/jpeg;base64,/9j/2Q=='},
        {id: 'ignore', mediaType: 'video', filePath: 'javascript:void(0)'},
      ]}}, error: null};
    }}}},
  });
  const service = load('src/services/propertyConditionService.ts');
  const result = await service.loadPropertyCondition('property');
  const history = await service.loadHistoryPropertyCondition('saved-review');
  assert.deepEqual(calls, [{
    name: 'mobile-property-condition', args: {body: {projectId: 'property', token: 'mobile-token'}},
  }, {
    name: 'mobile-property-condition', args: {body: {reviewId: 'saved-review', token: 'mobile-token'}},
  }]);
  assert.deepEqual(result.media, [
    {id: 'video', mediaType: 'video', filePath: signedVideo, expiresAt},
    {id: 'photo', mediaType: 'photo', filePath: 'data:image/jpeg;base64,/9j/2Q=='},
  ]);
  assert.deepEqual(history, result);
});

function propertyEndpoint(overrides = {}) {
  const calls = [];
  const origin = 'https://example.supabase.co';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const reviewId = '22222222-2222-4222-8222-222222222222';
  const videoPath = 'media-id/recording 1.mp4';
  const publicPrefix = origin + '/storage/v1/object/public/';
  const signedVideo = origin + '/storage/v1/object/sign/project-condition-media/media-id/recording%201.mp4?token=fixture';
  const projectMedia = [
    {id: 'video', mediaType: 'video', filePath: publicPrefix + 'project-condition-media/media-id/recording%201.mp4'},
    {id: 'photo', mediaType: 'photo', filePath: 'data:image/jpeg;base64,/9j/2Q=='},
    {id: 'other-bucket', mediaType: 'video', filePath: publicPrefix + 'job-inspections/private.mp4'},
    {id: 'missing', mediaType: 'video', filePath: publicPrefix + 'project-condition-media/missing.mp4'},
  ];
  let handler;
  const originalDeno = globalThis.Deno;
  globalThis.Deno = {
    env: {get: key => key === 'SUPABASE_URL' ? origin : 'fixture-key'},
    serve: value => { handler = value; },
  };
  try {
    createLoader({
      'jsr:@supabase/functions-js/edge-runtime.d.ts': {},
      'npm:@supabase/supabase-js@2': {createClient: () => ({
        rpc: async (name, args) => {
          calls.push({name, args});
          if (name === 'mobile_get_job_history_detail') {
            return overrides.history ?? {data: {success: true, data: {job: {reviewId, projectId}}}, error: null};
          }
          return overrides.access ?? {data: {success: true, data: {media: projectMedia}}, error: null};
        },
        from: table => ({
          select: () => ({
            eq: (column, value) => {
              calls.push({table, column, value});
              return {order: () => ({order: async () => ({data: projectMedia, error: null})})};
            },
          }),
        }),
        storage: {from: bucket => ({createSignedUrls: async (paths, duration) => {
          calls.push({bucket, paths, duration});
          return {data: [
            {path: videoPath, signedUrl: signedVideo},
            {path: 'missing.mp4', signedUrl: null, error: 'Object not found'},
          ], error: null};
        }})},
      })},
    }).load('supabase/functions/mobile-property-condition/index.ts');
  } finally {
    if (originalDeno === undefined) delete globalThis.Deno;
    else globalThis.Deno = originalDeno;
  }
  return {
    calls, projectId, reviewId, videoPath, signedVideo,
    request: (body = {}) => handler(new Request('https://edge.example', {
      method: 'POST', body: JSON.stringify({projectId, token: 'mobile-token', ...body}),
    })),
  };
}

test('property condition signs existing private objects only after assignment validation', async () => {
  const h = propertyEndpoint();
  const response = await h.request({filePath: 'other-project/ignored.mp4'});
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls, [
    {name: 'mobile_get_project_condition', args: {p_project_id: h.projectId, p_token: 'mobile-token'}},
    {bucket: 'project-condition-media', paths: [h.videoPath, 'missing.mp4'], duration: 3600},
  ]);
  const {data: {media}} = await response.json();
  assert.deepEqual(media.map(item => item.id), ['video', 'photo']);
  assert.equal(media[0].filePath, h.signedVideo);
  assert.ok(media[0].expiresAt > Date.now());
  assert.equal(media[1].filePath, 'data:image/jpeg;base64,/9j/2Q==');
});

test('property condition denies invalid sessions and unassigned staff before requesting signed links', async () => {
  for (const [message, status] of [
    ['Invalid or expired mobile session.', 401],
    ['You are not assigned to this project.', 403],
  ]) {
    const h = propertyEndpoint({access: {data: null, error: {message}}});
    const response = await h.request();
    assert.equal(response.status, status);
    assert.equal(h.calls.length, 1);
  }
  const h = propertyEndpoint();
  assert.equal((await h.request({token: ''})).status, 401);
  assert.equal((await h.request({projectId: '../invalid'})).status, 400);
  assert.equal(h.calls.length, 0);
});

test('completed jobs load project photos and videos through review access after assignment ends', async () => {
  const h = propertyEndpoint({access: {data: null, error: {message: 'You are not assigned to this project.'}}});
  const response = await h.request({projectId: undefined, reviewId: h.reviewId});
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls, [
    {name: 'mobile_get_job_history_detail', args: {p_review_id: h.reviewId, p_token: 'mobile-token'}},
    {table: 'project_media', column: 'project_id', value: h.projectId},
    {bucket: 'project-condition-media', paths: [h.videoPath, 'missing.mp4'], duration: 3600},
  ]);
  const {data: {media}} = await response.json();
  assert.deepEqual(media.map(item => item.mediaType), ['video', 'photo']);
  assert.equal(media[0].filePath, h.signedVideo);
});

test('completed job media rejects invalid or unauthorized reviews before reading or signing files', async () => {
  const h = propertyEndpoint();
  assert.equal((await h.request({reviewId: h.reviewId})).status, 400);
  assert.equal((await h.request({projectId: undefined, reviewId: 'invalid'})).status, 400);
  assert.deepEqual(h.calls, []);

  for (const [history, status] of [
    [{data: null, error: {message: 'Invalid or expired mobile session.'}}, 401],
    [{data: null, error: {message: 'This completed job is not accessible.'}}, 403],
    [{data: {success: true, data: {job: {reviewId: h.projectId, projectId: h.projectId}}}, error: null}, 403],
  ]) {
    const endpoint = propertyEndpoint({history});
    assert.equal((await endpoint.request({projectId: undefined, reviewId: endpoint.reviewId})).status, status);
    assert.deepEqual(endpoint.calls.map(call => call.name), ['mobile_get_job_history_detail']);
  }
});
