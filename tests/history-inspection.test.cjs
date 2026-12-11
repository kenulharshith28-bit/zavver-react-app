const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

const review = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

test('history photo listing uses its read-only endpoint; active inspection calls retain their original endpoint', async () => {
  const calls = [];
  let token = 'mobile-token';
  const {load} = createLoader({
    'expo-file-system/legacy': {},
    '../lib/supabase': {supabase: {functions: {invoke: async (name, args) => {
      calls.push([name, args.body]); return {data: {success: true, data: {photos: [], remarks: ''}}, error: null};
    }}}},
    '../utils/currentUser': {getMobileSessionToken: async () => token},
  });
  const service = load('src/services/inspectionService.ts');
  await service.loadHistoryInspection(review, 'pre');
  await service.loadHistoryInspection(review, 'post');
  await service.loadInspection(review, 'pre');
  await service.deleteInspectionPhoto(review, 'post', 'photo-one');
  assert.deepEqual(calls.map(call => call[0]), [
    'mobile-history-inspection', 'mobile-history-inspection', 'mobile-inspection-media', 'mobile-inspection-media',
  ]);
  assert.deepEqual(calls[0][1], {action: 'list', reviewId: review, inspectionType: 'pre', token: 'mobile-token'});
  assert.equal(calls[1][1].inspectionType, 'post');
  assert.equal(calls[3][1].action, 'delete');
  token = null;
  await assert.rejects(service.loadHistoryInspection(review, 'pre'), /session has expired/);
  assert.equal(calls.length, 4);
});

function endpoint(overrides = {}) {
  const calls = [], signed = [];
  const row = {id: 'photo-one', job_review_id: review, inspection_type: 'pre', storage_bucket: 'job-inspections',
    storage_path: `${review}/pre/photo.jpg`, original_file_name: 'photo.jpg', created_at: '2026-10-22T00:00:00Z'};
  const client = {
    rpc: async (name, args) => {
      calls.push({rpc: name, args: JSON.parse(JSON.stringify(args))});
      return overrides.access ?? {data: {success: true, data: {job: {reviewId: review, preRemarks: 'Saved remarks'}}}, error: null};
    },
    from: table => {
      calls.push({table});
      const query = {
        select: () => query,
        eq: (column, value) => { calls.push({column, value}); return query; },
        order: async () => overrides.media ?? {data: [row], error: null},
      };
      return query;
    },
    storage: {
      getBucket: async bucket => { calls.push({bucket}); return {data: {public: false}, error: null}; },
      from: bucket => ({createSignedUrl: async (storagePath, duration) => {
        signed.push({bucket, storagePath, duration});
        return overrides.signing ?? {data: {signedUrl: 'https://storage.example/secure-preview'}, error: null};
      }}),
    },
  };
  const filename = path.join(__dirname, '../supabase/functions/mobile-history-inspection/index.ts');
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  let handler;
  vm.runInNewContext(code, {
    exports: {}, Request, Response,
    Deno: {env: {get: name => name}, serve: fn => { handler = fn; }},
    require: name => {
      if (name === 'npm:@supabase/supabase-js@2') return {createClient: () => client};
      if (name === 'jsr:@supabase/functions-js/edge-runtime.d.ts') return {};
      throw Error(`Unexpected dependency: ${name}`);
    },
  }, {filename});
  return {
    calls, signed,
    request: async (body = {}, method = 'POST') => {
      const response = await handler(new Request('https://edge.example', {method,
        ...(method === 'POST' ? {body: JSON.stringify({action: 'list', token: 'mobile-token', reviewId: review, inspectionType: 'pre', ...body})} : {}),
      }));
      return {status: response.status, body: method === 'OPTIONS' ? null : await response.json()};
    },
  };
}

test('history endpoint lists the authorized historical review without consulting current assignments', async () => {
  const h = endpoint();
  const result = await h.request();
  assert.equal(result.status, 200);
  assert.deepEqual(h.calls[0], {rpc: 'mobile_get_job_history_detail', args: {p_review_id: review, p_token: 'mobile-token'}});
  assert.deepEqual(h.calls.filter(call => call.column), [
    {column: 'job_review_id', value: review}, {column: 'inspection_type', value: 'pre'},
  ]);
  assert.ok(!h.calls.some(call => call.table === 'project_team' || call.table === 'job_reviews'));
  assert.deepEqual(h.signed, [{bucket: 'job-inspections', storagePath: `${review}/pre/photo.jpg`, duration: 3600}]);
  assert.equal(result.body.data.photos[0].jobReviewId, review);
  assert.equal(result.body.data.photos[0].url, 'https://storage.example/secure-preview');
  assert.equal(result.body.data.remarks, 'Saved remarks');
});

test('history endpoint never queries media or signs links on invalid, expired or mismatched access', async () => {
  for (const [access, status] of [
    [{data: null, error: {message: 'Invalid or expired mobile session'}}, 401],
    [{data: null, error: {message: 'Not authorized'}}, 403],
    [{data: {success: false}, error: null}, 403],
    [{data: {success: true, data: {job: {reviewId: other}}}, error: null}, 403],
  ]) {
    const h = endpoint({access});
    assert.equal((await h.request()).status, status);
    assert.equal(h.signed.length, 0);
    assert.ok(!h.calls.some(call => call.table || call.bucket));
  }
});

test('history endpoint rejects mutations and malformed inputs before using privileged resources', async () => {
  for (const body of [{action: 'delete'}, {action: 'create_upload'}, {action: 'save_remarks'}, {inspectionType: 'other'}, {reviewId: '../other'}, {token: ''}]) {
    const h = endpoint();
    assert.ok((await h.request(body)).status >= 400);
    assert.equal(h.calls.length, 0);
    assert.equal(h.signed.length, 0);
  }
  const h = endpoint();
  assert.equal((await h.request({}, 'GET')).status, 405);
  assert.equal((await h.request({}, 'OPTIONS')).status, 200);
  assert.equal(h.calls.length, 0);
});

test('history endpoint distinguishes no photos from storage and media failures', async () => {
  const empty = await endpoint({media: {data: [], error: null}}).request();
  assert.equal(empty.status, 200); assert.deepEqual(empty.body.data.photos, []);
  const failed = await endpoint({media: {data: null, error: {message: 'Unavailable'}}}).request();
  assert.equal(failed.status, 500); assert.equal(failed.body.success, false);
  const signing = await endpoint({signing: {data: null, error: {message: 'Unavailable'}}}).request();
  assert.equal(signing.status, 500); assert.equal(signing.body.success, false);
  const wrongReview = endpoint({media: {data: [{job_review_id: other, inspection_type: 'pre', storage_bucket: 'job-inspections'}], error: null}});
  assert.equal((await wrongReview.request()).status, 500);
  assert.equal(wrongReview.signed.length, 0);
});

function screenHarness(photoError = null) {
  const states = [], refs = [], calls = [];
  let index = 0, refIndex = 0, ran = false;
  const {load} = createLoader({
    react: {
      useState: initial => {
        const position = index++;
        if (!(position in states)) states[position] = initial;
        return [states[position], value => { states[position] = typeof value === 'function' ? value(states[position]) : value; }];
      },
      useRef: initial => { const position = refIndex++; return refs[position] ??= {current: initial}; },
      useMemo: fn => fn(), useEffect: fn => { if (!ran) { ran = true; fn(); } },
    },
    'react-native': {Image: 'Image', Modal: 'Modal', Pressable: 'Pressable', Text: 'Text', View: 'View'},
    '@expo/vector-icons': {Ionicons: 'Icon'},
    'expo-router': {useLocalSearchParams: () => ({reviewId: review}), useRouter: () => ({})},
    '../../src/components/ZevversChrome': Object.fromEntries(['Card','ErrorState','LoadingState','ZevversScreen'].map(name => [name, name])),
    '../../src/components/CompletedJobTeam': {CompletedJobTeam: 'CompletedJobTeam'},
    '../../src/components/CompletedJobActivity': {CompletedJobActivity: 'CompletedJobActivity'},
    '../../src/components/PropertyConditionCard': {PropertyConditionCard: 'PropertyConditionCard'},
    '../../src/styles/HistoryJobDetailsScreen.styles': {styles: {}},
    '../../src/styles/zavverTheme': {colors: {}},
    '../../src/services/historyService': {loadJobHistoryDetail: async () => ({
      job: {reviewId: review, scheduledDate: '2026-10-22', status: 'Complete', prePhotoCount: 0, postPhotoCount: 0},
      breaks: [], tasks: [], activityLogs: [],
    })},
    '../../src/services/inspectionService': {
      loadInspection: () => { throw Error('History must not use the active endpoint'); },
      loadHistoryInspection: async (id, type) => {
        calls.push([id, type]);
        if (photoError) throw photoError;
        return {photos: [], remarks: ''};
      },
    },
  });
  const Screen = load('app/history/[reviewId].tsx').default;
  return {calls, render: () => { index = 0; refIndex = 0; const element = Screen(); return element.type(element.props); }};
}
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('');
  if (tree && typeof tree === 'object') return text(tree.props?.children);
  return typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
}
const settled = () => new Promise(resolve => setImmediate(resolve));

test('history initial pre/post loads and preview retries all use the historical loader', async () => {
  const h = screenHarness(); h.render(); await settled();
  const cards = nodes(h.render()).filter(node => node.type?.name === 'InspectionCard');
  assert.deepEqual(h.calls, [[review, 'pre'], [review, 'post']]);
  cards[0].props.onRetry(); await settled();
  assert.deepEqual(h.calls[2], [review, 'pre']);
  cards[1].props.onRetry(); await settled();
  assert.deepEqual(h.calls[3], [review, 'post']);
});

test('completed timesheets open the property condition gallery under the saved review', async () => {
  const h = screenHarness(); h.render(); await settled();
  const card = nodes(h.render()).find(node => node.type === 'PropertyConditionCard');
  assert.deepEqual(card?.props, {reviewId: review});
});

test('a failed history photo read with zero fallback count says unavailable, not no saved photos', async () => {
  const h = screenHarness(Error('Access unavailable')); h.render(); await settled();
  const card = nodes(h.render()).find(node => node.type?.name === 'InspectionCard');
  const output = text(card.type(card.props));
  assert.match(output, /Couldn't load secure photo previews/);
  assert.match(output, /Retry photo previews/);
  assert.ok(!output.includes('No inspection photos saved'));
});
