// Run with: node --test tests/zone-logging.test.cjs
// Uses the project's TypeScript compiler and Node's test runner; no test dependency.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function load(file, mocks = {}, logs = [], cache = new Map()) {
  const filename = path.join(root, file);
  if (cache.has(filename)) return cache.get(filename).exports;
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  cache.set(filename, module);
  const localRequire = (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name.startsWith('.')) {
      const alias = Object.keys(mocks).find(key => key.startsWith('.') && path.basename(key) === path.basename(name));
      if (alias) return mocks[alias];
      return load(path.relative(root, path.resolve(path.dirname(filename), name)) + '.ts', mocks, logs, cache);
    }
    return require(name);
  };
  vm.runInThisContext('(function(require,module,exports,console){' + output + '\n})', { filename })(
    localRequire, module, module.exports,
    { log: (...args) => logs.push(args), error: (...args) => logs.push(args) },
  );
  return module.exports;
}

const { ZoneTransitionQueue } = load('src/services/zoneTransitionQueue.ts');
const gps = load('src/services/gpsService.ts', { 'expo-location': { Accuracy: { BestForNavigation: 6 } } });
const activity = load('src/utils/zoneActivity.ts');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const fix = (timestamp = Date.now(), latitude = 7.4) => ({ latitude, longitude: 80.6, accuracyMetres: 3, timestamp });
function queueHarness(overrides = {}, initial = {}) {
  const persisted = [];
  const saved = [];
  const errors = [];
  let refreshes = 0;
  const queue = new ZoneTransitionQueue({ version: 1, confirmed: true, lastObservedAt: null, pending: [], blocked: false, ...initial }, {
    persist: async (snapshot) => { persisted.push(snapshot); },
    save: async (transition) => { saved.push(transition); return true; },
    retryable: (error) => error.retryable === true,
    canReplay: () => true,
    onSaved: () => refreshes++,
    onError: (message) => errors.push(message),
    ...overrides,
  });
  queue.attach();
  return { queue, persisted, saved, errors, refreshes: () => refreshes };
}

test('slow RPC retains rapid exit/entry/exit in observation order and ignores duplicate fixes', async () => {
  const first = deferred();
  const calls = [];
  const h = queueHarness({ save: async (event) => { calls.push(event); return calls.length === 1 ? first.promise : true; } });
  const time = Date.now();
  h.queue.observe('outside', fix(time));
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(h.queue.getSnapshot().confirmed, true, 'unacknowledged exit cannot change confirmed state');
  h.queue.observe('inside', fix(time + 1));
  h.queue.observe('outside', fix(time + 2));
  h.queue.observe('outside', fix(time + 2));
  h.queue.observe('outside', fix(time + 3));
  await flush();
  assert.equal(calls.length, 1);
  first.resolve(true);
  await flush();
  assert.deepEqual(calls.map((event) => event.state), ['outside', 'inside', 'outside']);
  assert.equal(h.queue.getSnapshot().pending.length, 0);
  assert.equal(h.refreshes(), 3);
  assert.ok(h.persisted.some((snapshot) => snapshot.pending.length === 3));
  h.queue.detach();
});

test('idempotent transient failure retries the same event after backoff, without a new fix', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const observations = [];
  const h = queueHarness({ save: async (event) => {
    attempts++; observations.push(event);
    if (attempts === 1) throw Object.assign(new Error('network unavailable'), { retryable: true });
    return true;
  } });
  h.queue.observe('outside', fix());
  await flush();
  assert.equal(h.queue.getSnapshot().pending.length, 1);
  assert.equal(h.queue.getSnapshot().confirmed, true);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(attempts, 2);
  assert.strictEqual(observations[0], observations[1]);
  assert.equal(h.queue.getSnapshot().confirmed, false);
  assert.equal(h.refreshes(), 1);
  h.queue.detach();
});

test('ambiguous failure without backend idempotency stays blocked across fixes and reopen', async () => {
  let attempts = 0;
  const h = queueHarness({ save: async () => { attempts++; throw new Error('unknown commit status'); } });
  const time = Date.now();
  h.queue.observe('outside', fix(time));
  await flush();
  h.queue.observe('inside', fix(time + 1));
  await flush();
  h.queue.detach();
  h.queue.attach();
  await flush();
  assert.equal(attempts, 1);
  assert.equal(h.queue.getSnapshot().blocked, true);
  assert.equal(h.queue.getSnapshot().pending.length, 2);
  h.queue.detach();
});

test('persisted outbox resumes in order and reconciles a reply lost after commit', async () => {
  const time = Date.now();
  const h = queueHarness({}, { confirmed: true, lastObservedAt: time + 1, blocked: true,
    pending: [{ state: 'outside', fix: fix(time) }, { state: 'inside', fix: fix(time + 1) }] });
  await h.queue.reconcile(false, new Set([`v1:${time}:outside`]), true);
  h.queue.attach();
  await flush();
  assert.deepEqual(h.saved.map((event) => event.state), ['inside']);
  assert.equal(h.queue.getSnapshot().confirmed, true);
  h.queue.detach();
});

test('unmount permits the in-flight acknowledgement to persist and prevents further sends or UI callbacks', async () => {
  const first = deferred();
  const calls = [];
  const h = queueHarness({ save: (event) => { calls.push(event); return first.promise; } });
  const time = Date.now();
  h.queue.observe('outside', fix(time));
  await flush();
  h.queue.observe('inside', fix(time + 1));
  h.queue.detach();
  first.resolve(true);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(h.refreshes(), 0);
  assert.equal(h.queue.getSnapshot().confirmed, false);
  assert.equal(h.queue.getSnapshot().pending[0].state, 'inside');
  assert.equal(h.persisted.at(-1).pending[0].state, 'inside');
});

test('stale screen reload cannot undo a local acknowledgement and create another exit', async () => {
  const h = queueHarness();
  const time = Date.now();
  h.queue.observe('outside', fix(time));
  await flush();
  h.queue.detach();
  await h.queue.reconcile(true, new Set(), true);
  h.queue.attach();
  h.queue.observe('outside', fix(time + 1));
  await flush();
  assert.equal(h.saved.length, 1);
  h.queue.detach();
});

test('storage failure prevents sending an event that has no durable outbox record', async () => {
  const h = queueHarness({ persist: async () => { throw new Error('storage full'); } });
  await assert.rejects(h.queue.observe('outside', fix()), /storage full/);
  await flush();
  assert.equal(h.saved.length, 0);
  assert.equal(h.queue.getSnapshot().blocked, true);
  assert.match(h.errors.at(-1), /store pending zone events/);
  h.queue.detach();
});

test('refresh callback failure does not retry an already committed event', async () => {
  const h = queueHarness({ onSaved: () => { throw new Error('UI refresh error'); } });
  h.queue.observe('outside', fix());
  await flush();
  assert.equal(h.saved.length, 1);
  assert.equal(h.queue.getSnapshot().pending.length, 0);
  assert.equal(h.queue.getSnapshot().confirmed, false);
  h.queue.detach();
});

test('10m geofence retains accuracy envelope, stale/invalid fix rejection and uncertain boundary', () => {
  const time = Date.now();
  const zone = { latitude: 7.4, longitude: 80.6, radiusMetres: 10, zonePolygon: null };
  assert.equal(gps.assessWorkZone(zone, fix(time), time).state, 'inside');
  assert.equal(gps.assessWorkZone(zone, { ...fix(time), accuracyMetres: 11 }, time).state, 'uncertain');
  assert.equal(gps.assessWorkZone(zone, fix(time, 7.40009), time).state, 'uncertain');
  assert.equal(gps.assessWorkZone(zone, fix(time, 7.4003), time).state, 'outside');
  assert.equal(gps.assessWorkZone(zone, { ...fix(time, 7.4003), accuracyMetres: 26 }, time).state, 'uncertain');
  assert.equal(gps.assessWorkZone(zone, fix(time - 30_001), time).state, 'unavailable');
  assert.equal(gps.assessWorkZone(zone, fix(time, NaN), time).state, 'unavailable');
  assert.equal(gps.assessWorkZone(zone, fix(time + 5001), time).state, 'unavailable');
});

test('unknown saved sign-in is never fabricated as Inside; latest zone event seeds reopening', () => {
  const logs = [{ id: '1', eventType: 'sign_in', eventTime: '2026-10-15T10:00:00Z', insideZone: null, note: '' }];
  assert.equal(activity.initialConfirmedZoneState(logs), null);
  logs.push({ id: '2', eventType: 'zone_exit', eventTime: '2026-10-15T10:01:00Z', insideZone: false, note: 'GPS; zone_event_key=v1:123:outside' });
  assert.equal(activity.initialConfirmedZoneState(logs), false);
  assert.equal(activity.activityEventLabel(logs[1]), 'Zone Exit — Outside');
  assert.equal(activity.activityEventLabel({ ...logs[1], eventType: 'zone_enter', insideZone: true }), 'Zone Entry — Inside');
  assert.equal(activity.activityEventLabel({ ...logs[1], eventType: 'zone_enter', insideZone: null }), 'Zone Entry — Unknown');
  assert.deepEqual(activity.savedZoneEventKeys(logs), ['v1:123:outside']);
});

function auditHarness(result, token = 'private-test-token', capability = true) {
  const calls = [];
  const logs = [];
  const service = load('src/services/gpsAuditService.ts', {
    '../lib/supabase': { supabase: { rpc: async (name, args) => {
      calls.push({ name, args });
      return name === 'mobile_zone_event_capabilities'
        ? { data: { idempotency_version: capability ? 1 : 0, fractional_timestamps: capability }, error: null } : result;
    } } },
    '../utils/currentUser': { getMobileSessionToken: async () => token },
  }, logs);
  return { service, calls, logs };
}

test('RPC sends the exact seven parameters and validates success/log_id without logging tokens', async () => {
  const h = auditHarness({ data: { success: true, log_id: 'b19e86ea-b646-4b95-852c-48ee76f610d6', event_type: 'zone_exit' }, error: null });
  const position = fix();
  assert.equal(await h.service.logZoneTransition('active-review', 'outside', position), true);
  const request = h.calls.find((call) => call.name === 'mobile_log_zone_event');
  assert.deepEqual(Object.keys(request.args).sort(), ['p_token', 'p_review_id', 'p_event_type', 'p_latitude', 'p_longitude', 'p_inside_zone', 'p_note'].sort());
  assert.equal(request.args.p_inside_zone, false);
  assert.equal(request.args.p_review_id, 'active-review');
  assert.equal(request.args.p_latitude, position.latitude);
  assert.equal(request.args.p_token, 'private-test-token');
  assert.match(request.args.p_note, /zone_event_key=v1:\d+:outside$/);
  assert.ok(h.logs.some(([checkpoint]) => checkpoint === '[ZONE EVENT SAVED]'));
  assert.ok(!JSON.stringify(h.logs).includes('private-test-token'));
  if (process.env.ZONE_TEST_TRACE_PATH) {
    fs.writeFileSync(process.env.ZONE_TEST_TRACE_PATH,
      'MOCKED RPC SAVE ATTEMPT — not a live Supabase or iPhone test.\n' +
      h.logs.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  }
});

test('success-only deployed contract is rejected instead of marking the event saved', async () => {
  const h = auditHarness({ data: { success: true }, error: null });
  await assert.rejects(h.service.logZoneTransition('review', 'outside', fix()), /success and log_id/);
  assert.ok(!h.logs.some(([checkpoint]) => checkpoint === '[ZONE EVENT SAVED]'));
});

test('temporary SQL diagnostic reveals 42703 before the generic handler and redacts credentials', async () => {
  const sqlError = { code: '42703', message: 'column logs.missing_column does not exist',
    details: 'RPC argument private-test-token', hint: 'Check the deployed function column reference.' };
  const h = auditHarness({ data: null, error: sqlError });
  await assert.rejects(h.service.logZoneTransition('review', 'inside', fix()), (error) => !error.retryable);
  const diagnosticIndex = h.logs.findIndex(([tag]) => tag === '[ZONE SQL ERROR]');
  const failureIndex = h.logs.findIndex(([tag]) => tag === '[ZONE EVENT FAILED]');
  assert.ok(diagnosticIndex >= 0 && diagnosticIndex < failureIndex);
  assert.deepEqual(h.logs[diagnosticIndex][1], {
    code: '42703', message: sqlError.message, details: 'RPC argument [REDACTED]', hint: sqlError.hint,
  });
  assert.ok(!JSON.stringify(h.logs).includes('private-test-token'));
  const direct = auditHarness({ data: null, error: sqlError });
  await assert.rejects(direct.service.logZoneEvent({ token: 'private-test-token', reviewId: 'review',
    eventType: 'zone_enter', latitude: 7.4, longitude: 80.6, insideZone: true }), (error) => error === sqlError);
});

test('network failure retries only when backend idempotency is available', async () => {
  for (const capability of [false, true]) {
    const h = auditHarness({ data: null, error: { code: '', message: 'Failed to fetch', details: 'private-test-token' } }, 'private-test-token', capability);
    await assert.rejects(h.service.logZoneTransition('review', 'outside', fix()), (error) => error.retryable === capability);
    assert.ok(!JSON.stringify(h.logs).includes('private-test-token'));
  }
});

test('missing and expired sessions do not trigger an unsafe retry or leak server error details', async () => {
  const missing = auditHarness(null, null);
  await assert.rejects(missing.service.logZoneTransition('review', 'outside', fix()), (error) => !error.retryable && /session expired/.test(error.message));
  assert.equal(missing.calls.length, 0);
  const expired = auditHarness({ data: null, error: { code: 'P0001', message: 'Invalid or expired mobile session.', details: 'private-test-token' } });
  await assert.rejects(expired.service.logZoneTransition('review', 'outside', fix()), (error) => !error.retryable);
  assert.ok(!JSON.stringify(expired.logs).includes('private-test-token'));
});

test('a process killed after send cannot replay an unknown commit on the older backend', async () => {
  const h = queueHarness({ canReplay: () => false }, { pending: [{ state: 'outside', fix: fix(), attempted: true }] });
  await flush();
  assert.equal(h.saved.length, 0);
  assert.equal(h.queue.getSnapshot().blocked, true);
  assert.match(h.errors.at(-1), /unknown status/);
  h.queue.detach();
});

// Minimal effect driver for this hook's useRef/useEffect boundary. Queue/network
// behavior is real; React Native and native location are deliberately not loaded.
function effectDriver() {
  let slots = [];
  let cursor = 0;
  let effects = [];
  const react = {
    useRef(initial) {
      const index = cursor++;
      slots[index] ??= { current: initial };
      return slots[index];
    },
    useEffect(callback, dependencies) {
      const index = cursor++;
      const previous = slots[index];
      if (!dependencies || !previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects.push(() => {
          previous?.cleanup?.();
          slots[index] = { dependencies, cleanup: callback() };
        });
      }
    },
  };
  return {
    react,
    render(hook, props) { cursor = 0; effects = []; hook(props); effects.forEach((effect) => effect()); },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); slots = []; },
  };
}

function hookHarness(overrides = {}) {
  const driver = effectDriver();
  const storage = new Map();
  const calls = [];
  const logs = [];
  const healthListeners = new Set();
  class ZoneEventError extends Error {}
  const { useZoneActivityLogger } = load('src/hooks/useZoneActivityLogger.ts', {
    react: driver.react,
    '../services/locationServiceEvents': {subscribeLocationServiceEvents: listener => {
      healthListeners.add(listener);return () => {healthListeners.delete(listener);};
    }},
    "react-native": { AppState: { currentState: "active" } },
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key) ?? null,
      setItem: async (key, value) => { storage.set(key, value); },
    },
    '../services/gpsService': { MAX_ACCEPTABLE_ACCURACY_M: 25, MAX_OUTSIDE_EVENT_ACCURACY_M: 75, MAX_FIX_AGE_MS: 30_000 },
    '../services/gpsAuditService': {
      ZoneEventError,
      supportsZoneEventRetries: async () => true,
      logZoneTransition: async (...args) => { calls.push(args); return true; },
      ...overrides,
    },
    '../utils/currentUser': { getCurrentStaff: async () => ({ id: 'worker-one' }) },
  }, logs);
  const props = {
    enabled: true, token: 'not-for-logs', reviewId: 'current-active-review',
    latitude: 7.4, longitude: 80.6, accuracy: 3, timestamp: Date.now(),
    assessmentState: 'outside', initialConfirmedState: true,
  };
  return { ...driver, props, storage, calls, logs,
    emitHealth: reviewId => {for(const listener of healthListeners)listener(reviewId);},
    render: (changes = {}) => driver.render(useZoneActivityLogger, { ...props, ...changes }) };
}

test('saved location-service events refresh only the active review and detach when the screen unmounts',async()=>{
  const h=hookHarness();let refreshed=0;
  h.render({observeLocations:false,onLogged:()=>{refreshed++;}});await flush();
  h.emitHealth('other-review');assert.equal(refreshed,0);
  h.emitHealth('current-active-review');assert.equal(refreshed,1);
  h.unmount();h.emitHealth('current-active-review');assert.equal(refreshed,1);
});

test('hook buffers outside/inside changes while outbox initialization is still pending', async () => {
  const capability = deferred();
  const h = hookHarness({ supportsZoneEventRetries: () => capability.promise });
  const time = Date.now();
  h.render({ timestamp: time });
  await flush();
  h.render({ assessmentState: 'inside', timestamp: time + 1 });
  h.render({ assessmentState: 'outside', timestamp: time + 2 });
  capability.resolve(true);
  await flush();
  assert.deepEqual(h.calls.map((args) => args[1]), ['outside', 'inside', 'outside']);
  assert.ok(h.calls.every((args) => args[0] === 'current-active-review'));
  h.unmount();
});

test('hook explains missing session before saving, then accepts the same fix when token becomes available', async () => {
  const h = hookHarness();
  h.render({ token: null });
  await flush();
  assert.equal(h.calls.length, 0);
  assert.ok(h.logs.some(([tag, state]) => tag === '[ZONE LOGGER STATE]' && state.reason === 'missing session'));
  h.render();
  await flush();
  assert.equal(h.calls.length, 1);
  assert.ok(!JSON.stringify(h.logs).includes('not-for-logs'));
  h.unmount();
});

test('foreground logger accepts coarse confirmed exits, rejects coarse entry and restores the same durable event',async()=>{
  const h=hookHarness();const timestamp=Date.now()-100;
  h.render({accuracy:40,timestamp});await flush();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0][1],'outside');assert.equal(h.calls[0][2].accuracyMetres,40);
  h.render({assessmentState:'inside',accuracy:40,timestamp:timestamp+1});await flush();
  assert.equal(h.calls.length,1);
  h.render({assessmentState:'inside',accuracy:3,timestamp:timestamp+2});await flush();
  assert.deepEqual(h.calls.map(args=>args[1]),['outside','inside']);h.unmount();
  const reopened=hookHarness();
  reopened.storage.set('zavver_zone_outbox_v1:worker-one:current-active-review',JSON.stringify({
    version:1,confirmed:true,lastObservedAt:timestamp,blocked:false,
    pending:[{state:'outside',fix:{...fix(timestamp),accuracyMetres:75},attempted:true}],
  }));
  reopened.render({assessmentState:'uncertain'});await flush();
  assert.equal(reopened.calls.length,1);assert.equal(reopened.calls[0][2].accuracyMetres,75);reopened.unmount();
});

test('hook ignores uncertain, stale and inaccurate observations without consuming their timestamps', async () => {
  const h = hookHarness();
  h.render({ assessmentState: 'uncertain' });
  await flush();
  assert.equal(h.calls.length, 0);
  h.render({ timestamp: Date.now() - 31_000 });
  h.render({ accuracy: 76 });
  await flush();
  assert.equal(h.calls.length, 0);
  h.render();
  await flush();
  assert.equal(h.calls.length, 1);
  h.unmount();
});

test('native tracking owns observations so a newer screen fix cannot consume a delayed native timestamp', async () => {
  const h = hookHarness();
  h.render({ observeLocations: false });
  await flush();
  assert.equal(h.calls.length, 0);
  const snapshot = JSON.parse([...h.storage.entries()].find(([key]) => key.startsWith('zavver_zone_outbox_v1:'))[1]);
  assert.equal(snapshot.lastObservedAt, null);
  h.render({ observeLocations: true });
  await flush();
  assert.equal(h.calls.length, 1, 'foreground fallback still works when native collection is unavailable');
  h.unmount();
});

test('switching to native tracking discards screen observations buffered during initialization', async () => {
  const capability = deferred();
  const h = hookHarness({ supportsZoneEventRetries: () => capability.promise });
  h.render();await flush();
  h.render({ observeLocations: false });
  capability.resolve(true);await flush();
  assert.equal(h.calls.length, 0);
  h.unmount();
});

test('unmount/reopen shares the existing in-flight writer and invokes only the current refresh callback', async () => {
  const request = deferred();
  let attempts = 0;
  let staleRefreshes = 0;
  let currentRefreshes = 0;
  const h = hookHarness({ logZoneTransition: async () => { attempts++; return request.promise; } });
  h.render({ onLogged: () => staleRefreshes++ });
  await flush();
  assert.equal(attempts, 1);
  h.unmount();
  h.render({ onLogged: () => currentRefreshes++ });
  await flush();
  assert.equal(attempts, 1);
  request.resolve(true);
  await flush();
  assert.equal(staleRefreshes, 0);
  assert.equal(currentRefreshes, 1);
  h.unmount();
});

test('iPhone fractional-millisecond fix reaches the real hook, queue and RPC service', async (t) => {
  const timestamp = 1792060763933.834;
  t.mock.method(Date, 'now', () => timestamp + 100);
  const observation = { latitude: 7.404788395244838, longitude: 80.61266954604795,
    accuracyMetres: 5, timestamp };
  const assessment = gps.assessWorkZone({ latitude: 7.40477257473834, longitude: 80.6126318871975,
    radiusMetres: 10, zonePolygon: null }, observation);
  assert.equal(assessment.state, 'inside');
  const audit = auditHarness({ data: { success: true, log_id: 'b19e86ea-b646-4b95-852c-48ee76f610d6', event_type: 'zone_enter' }, error: null });
  let refreshes = 0;
  const h = hookHarness({ logZoneTransition: (...args) => audit.service.logZoneTransition(...args) });
  h.render({ latitude: observation.latitude, longitude: observation.longitude, accuracy: 5,
    timestamp, assessmentState: assessment.state, initialConfirmedState: false, onLogged: () => refreshes++ });
  await flush();
  const request = audit.calls.find((call) => call.name === 'mobile_log_zone_event');
  assert.ok(request, 'confirmed iPhone fix must reach Supabase instead of being rejected as noninteger');
  assert.equal(request.args.p_inside_zone, true);
  assert.equal(request.args.p_note, 'GPS accuracy: +/-5m; zone_event_key=v1:1792060763933.834:inside');
  assert.equal(refreshes, 1);
  assert.ok(audit.logs.some(([tag]) => tag === '[ZONE EVENT SAVED]'));
  if (process.env.ZONE_TEST_TRACE_PATH) {
    fs.appendFileSync(process.env.ZONE_TEST_TRACE_PATH,
      '\nIPHONE FRACTIONAL TIMESTAMP REPLAY — controlled clock, mocked Supabase; no live insert.\n' +
      JSON.stringify({ timestamp, assessment: assessment.state, distanceMetres: assessment.distanceMetres, accuracyMetres: 5 }) + '\n' +
      [...h.logs, ...audit.logs].map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  }
  h.unmount();
});

test('fractional observation timestamps survive durable outbox restore and saved-key reconciliation', async () => {
  const h = hookHarness();
  const timestamp = Date.now() - 1000 + 0.6487;
  h.storage.set('zavver_zone_outbox_v1:worker-one:current-active-review', JSON.stringify({
    version: 1, confirmed: true, lastObservedAt: timestamp, blocked: false,
    pending: [{ state: 'outside', fix: fix(timestamp), attempted: true }],
  }));
  h.render({ assessmentState: 'uncertain' });
  await flush();
  assert.equal(h.calls.length, 1, 'stored fractional GPS time must remain valid');
  assert.equal(h.calls[0][2].timestamp, timestamp);
  const note = `GPS accuracy: +/-3m; zone_event_key=v1:${timestamp}:outside`;
  assert.deepEqual(activity.savedZoneEventKeys([{ eventType: 'zone_exit', note }]), [`v1:${timestamp}:outside`]);
  h.unmount();
});

test('the integer-only backend wrapper cannot authorize retries of fractional keys', async () => {
  const service = load('src/services/gpsAuditService.ts', {
    '../lib/supabase': { supabase: { rpc: async () => ({ data: { idempotency_version: 1 }, error: null }) } },
    '../utils/currentUser': { getMobileSessionToken: async () => 'not-logged' },
  });
  assert.equal(await service.supportsZoneEventRetries(), false);
});

test('allowing fractional milliseconds still rejects stale, future, nonfinite and nonpositive GPS time', async () => {
  const h = hookHarness();
  for (const timestamp of [Date.now() - 31_000 + 0.834, Date.now() + 10_000.834, NaN, Infinity, 0, -1]) {
    h.render({ timestamp, assessmentState: 'inside', initialConfirmedState: null });
    await flush();
  }
  assert.equal(h.calls.length, 0);
  h.unmount();
});

test('unknown first confirmation is a durable baseline, never a fabricated entry or exit',async()=>{
  for(const first of ['inside','outside']) {
    const h=queueHarness({}, {confirmed:null});const timestamp=Date.now()-100;
    await h.queue.observe(first,fix(timestamp));await h.queue.flush();
    assert.equal(h.saved.length,0);assert.equal(h.persisted.at(-1).confirmed,first==='inside');
    const next=first==='inside'?'outside':'inside';
    await h.queue.observe(next,fix(timestamp+1));await h.queue.flush();
    assert.deepEqual(h.saved.map(event=>event.state),[next]);h.queue.detach();
  }
});
