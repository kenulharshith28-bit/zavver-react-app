const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

test('completed activity reads persisted logs with the review and current mobile token', async () => {
  const calls = [];
  let response = {data: {success: true, data: [{id: 'exit', eventType: 'zone_exit'}]}, error: null};
  let token = 'session-token', cleared = false;
  const {load} = createLoader({
    '../lib/supabase': {supabase: {rpc: async (name, args) => { calls.push([name, args]); return response; }}},
    '../utils/currentUser': {getMobileSessionToken: async () => token, clearCurrentSession: async () => { cleared = true; }},
  });
  const {loadHistoryActivity} = load('src/services/historyService.ts');
  assert.deepEqual(await loadHistoryActivity('review-one'), response.data.data);
  assert.deepEqual(calls, [['mobile_get_history_activity', {p_review_id: 'review-one', p_token: 'session-token'}]]);
  response = {data: {success: true, data: []}, error: null};
  assert.deepEqual(await loadHistoryActivity('review-one'), []);
  for (const code of ['PGRST202', '42883']) {
    response = {data: null, error: {code}};
    await assert.rejects(loadHistoryActivity('review-one'), /could not be refreshed/);
  }
  response = {data: {success: true, data: null}, error: null};
  await assert.rejects(loadHistoryActivity('review-one'), /Could not load/);
  response = {data: null, error: {message: 'Invalid or expired mobile session'}};
  await assert.rejects(loadHistoryActivity('review-one'), /session has expired/);
  assert.equal(cleared, true);
  token = null;
  const callCount = calls.length;
  await assert.rejects(loadHistoryActivity('review-one'), /session has expired/);
  assert.equal(calls.length, callCount, 'no RPC without a session');
});

function activityHarness(initialLogs = []) {
  const state = [], effects = [];
  let index = 0, effectIndex = 0;
  const requests = [];
  const {load} = createLoader({
    react: {
      useState: initial => {
        const position = index++;
        if (!(position in state)) state[position] = initial;
        return [state[position], value => { state[position] = typeof value === 'function' ? value(state[position]) : value; }];
      },
      useMemo: fn => fn(),
      useEffect: (fn, deps) => {
        const position = effectIndex++, previous = effects[position];
        if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
          previous?.cleanup();
          effects[position] = {deps, cleanup: fn()};
        }
      },
    },
    'react-native': {Pressable: 'Pressable', Text: 'Text', View: 'View'},
    '@expo/vector-icons': {Ionicons: 'Icon'},
    '../services/historyService': {loadHistoryActivity: review => new Promise((resolve, reject) => requests.push({review, resolve, reject}))},
    '../styles/HistoryJobDetailsScreen.styles': {styles: {}},
    '../styles/zavverTheme': {colors: {}},
    './ZevversChrome': {Card: 'Card'},
  });
  const {CompletedJobActivity} = load('src/components/CompletedJobActivity.tsx');
  const render = () => {
    index = 0; effectIndex = 0;
    const element = CompletedJobActivity({reviewId: 'review-one', initialLogs});
    return element.type(element.props);
  };
  return {requests, render, unmount: () => effects.forEach(effect => effect.cleanup())};
}

function allNodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(allNodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...allNodes(tree.props?.children)];
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('');
  if (tree && typeof tree === 'object') return text(tree.props?.children);
  return typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
}
const settled = () => new Promise(resolve => setImmediate(resolve));
const exit = {id: 'exit', eventType: 'zone_exit', eventTime: '2026-10-22T01:00:10Z', insideZone: false, note: 'private'};
const entry = {id: 'entry', eventType: 'zone_enter', eventTime: '2026-10-22T01:00:42Z', insideZone: true, note: 'private'};

test('completed activity renders every saved crossing in order and keeps rows after a refresh failure', async () => {
  const h = activityHarness();
  assert.match(text(h.render()), /Loading saved activity/);
  assert.equal(h.requests[0].review, 'review-one');
  h.requests[0].resolve([entry, exit]);
  await settled();
  let tree = h.render(), output = text(tree);
  assert.match(output, /Zone In: 1/); assert.match(output, /Zone Out: 1/);
  assert.ok(output.indexOf('Zone Exit') < output.indexOf('Zone Entry'));
  assert.match(output, /22 Oct 2026/);
  assert.match(output, /:10/); assert.match(output, /:42/);
  assert.ok(!output.includes('private'));
  const refresh = allNodes(tree).find(node => node.props?.accessibilityLabel === 'Refresh activity logs');
  refresh.props.onPress();
  h.render();
  h.requests[1].reject(Error('Network unavailable'));
  await settled();
  output = text(h.render());
  assert.match(output, /Network unavailable/); assert.match(output, /Retry activity logs/);
  assert.match(output, /Zone Exit/); assert.match(output, /Zone Entry/);
  assert.ok(!output.includes('No activity was recorded'));
  h.unmount();
});

test('completed activity distinguishes a failed read from a successful empty history', async () => {
  const failed = activityHarness(); failed.render();
  failed.requests[0].reject(Error('Cannot retrieve activity'));
  await settled();
  const errorText = text(failed.render());
  assert.match(errorText, /Cannot retrieve activity/);
  assert.ok(!errorText.includes('No activity was recorded'));
  assert.ok(!errorText.includes('Zone In: 0'));
  failed.unmount();
  const empty = activityHarness(); empty.render(); empty.requests[0].resolve([]);
  await settled();
  const emptyText = text(empty.render());
  assert.match(emptyText, /No activity was recorded/);
  assert.match(emptyText, /Zone In: 0/);
  empty.unmount();
});

test('late activity reads cannot update an unmounted completed job', async () => {
  const h = activityHarness([exit]); h.render(); h.unmount();
  h.requests[0].resolve([entry]); await settled();
  const output = text(h.render());
  assert.match(output, /Zone Exit/); assert.ok(!output.includes('Zone Entry'));
});
