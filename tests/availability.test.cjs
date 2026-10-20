// node --test tests/availability.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

function load(file, mocks, globals = {}) {
  const filename = path.join(__dirname, '..', file);
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require: (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    throw new Error(`Unexpected dependency: ${name}`);
  }, console, Date, Intl, Set, Request, Response, URL, URLSearchParams, crypto: require('node:crypto').webcrypto, ...globals });
  vm.runInContext(output, context, { filename });
  return module.exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const offset = (start, days) => new Date(Date.parse(`${start}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
function period(start = '2026-10-19', length = 14) {
  return { periodId: 'period', periodStart: start, periodEnd: offset(start, length - 1), editable: true, submittedAt: null,
    days: Array.from({ length }, (_, i) => ({ date: offset(start, i), dayName: 'Day', isAvailable: false, note: null })) };
}
function serviceHarness(initial = period()) {
  let stored = structuredClone(initial);
  const calls = [];
  const controls = { failLoad: false, token: 'fixture-session', cleared: false };
  const service = load('src/services/availabilityService.ts', {
    '../lib/supabase': { supabase: {
      rpc: async (name, args) => {
        calls.push({ name, args: plain(args) });
        if (name === 'mobile_get_availability') {
          if (controls.failLoad) return { error: { message: 'Network unavailable' } };
          return { data: { success: true, data: structuredClone(stored) } };
        }
        stored = { ...stored, days: args.p_days, submittedAt: '2026-10-16T08:00:00Z' };
        return { data: { success: true, data: structuredClone(stored) } };
      },
      functions: { invoke: async (name, args) => { calls.push({ name, args: plain(args) }); return { data: { success: true } }; } },
    } },
    '../utils/currentUser': { getMobileSessionToken: async () => controls.token, clearCurrentSession: async () => { controls.cleared = true; } },
  });
  return { service, calls, controls, stored: () => stored };
}

test('fortnight round trip keeps selections and actual notes; legacy times never become notes', async () => {
  const initial = period();
  initial.days[1].availableTime = '9am - 5pm';
  const h = serviceHarness(initial);
  assert.equal((await h.service.loadAvailabilityFortnight(initial.periodStart))[0].days[1].note, null);
  const days = initial.days.map((day, index) => ({ ...day, isAvailable: index === 0 || index === 2, note: index === 0 ? '  Kandy cleaning  ' : ' Wednesday note ' }));
  await h.service.saveAvailability(initial.periodStart, days);
  const payload = h.calls.find((call) => call.name === 'mobile_save_availability').args;
  assert.deepEqual(Object.keys(payload).sort(), ['p_days', 'p_period_start', 'p_token']);
  assert.deepEqual(payload.p_days[0], { date: '2026-10-19', isAvailable: true, is_available: true, available_time: null, note: 'Kandy cleaning' });
  assert.equal(payload.p_days[1].note, null);
  let reopened = await h.service.loadAvailability(initial.periodStart);
  assert.deepEqual(Array.from(reopened.days.filter((day) => day.isAvailable), (day) => day.date), ['2026-10-19', '2026-10-21']);
  assert.equal(reopened.days[2].note, 'Wednesday note');
  reopened.days[2].isAvailable = false;
  await h.service.saveAvailability(initial.periodStart, reopened.days);
  reopened = await h.service.loadAvailability(initial.periodStart);
  assert.equal(reopened.days[2].note, null);
  await h.service.syncAvailabilityCalendar(initial.periodStart);
  assert.deepEqual(h.calls.at(-1).args.body, { token: 'fixture-session', period_start: initial.periodStart, periodStart: initial.periodStart });
});

test('weekly API loads both dated weeks, while the deployed fortnight API needs one call', async () => {
  const calls = [];
  const service = load('src/services/availabilityService.ts', {
    '../lib/supabase': { supabase: { rpc: async (_, args) => {
      calls.push(args.p_period_start);
      const data = period(args.p_period_start, 7);
      data.days[2].isAvailable = true;
      data.days[2].note = 'Saved week note';
      return { data: { success: true, data } };
    } } },
    '../utils/currentUser': { getMobileSessionToken: async () => 'token' },
  });
  const weeks = await service.loadAvailabilityFortnight('2026-10-19');
  assert.deepEqual(calls, ['2026-10-19', '2026-10-26']);
  assert.equal(weeks[1].days[2].note, 'Saved week note');
  const h = serviceHarness();
  await h.service.loadAvailabilityFortnight('2026-10-19');
  assert.equal(h.calls.length, 1);
});

test('incomplete, duplicate, foreign dates, missing flags, and missing session fail closed', async () => {
  for (const mutate of [
    (data) => data.days.pop(),
    (data) => { data.days[1].date = data.days[0].date; },
    (data) => { data.days[0].date = '2026-10-18'; },
    (data) => { delete data.days[0].isAvailable; },
  ]) {
    const data = period(); mutate(data);
    await assert.rejects(serviceHarness(data).service.loadAvailabilityFortnight(data.periodStart), /incomplete|invalid day/);
  }
  const data = period(); delete data.editable;
  assert.equal((await serviceHarness(data).service.loadAvailability(data.periodStart)).editable, false);
  const h = serviceHarness(); h.controls.token = null;
  await assert.rejects(h.service.saveAvailability(data.periodStart, data.days), /session has expired/);
  assert.equal(h.calls.length, 0);
});

function screenHarness(service) {
  const values = [];
  let cursor = 0;
  let focus;
  const react = {
    useState: (initial) => {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial;
      return [values[index], (value) => { values[index] = typeof value === 'function' ? value(values[index]) : value; }];
    },
    useRef: (initial) => { const index = cursor++; return values[index] ??= { current: initial }; },
    useMemo: (factory) => factory(), useCallback: (callback) => callback,
  };
  const jsx = (type, props) => ({ type, props });
  const { default: Screen } = load('app/availability.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Pressable: 'Pressable', Text: 'Text', TextInput: 'TextInput', View: 'View' },
    'expo-router': { useFocusEffect: (callback) => { focus = callback; } },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '../src/components/ZevversChrome': { Card: 'Card', ErrorState: 'ErrorState', LoadingState: 'LoadingState', ZevversScreen: 'Screen' },
    '../src/services/availabilityService': service,
    '../src/styles/AvailabilityScreen.styles': { styles: {} }, '../src/styles/zavverTheme': { colors: {} },
  }, { Date: class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-10-16T12:00:00'])); } } });
  const nodes = (node) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(nodes) :
    [node, ...nodes(node.props?.children), ...nodes(node.props?.right)];
  return {
    render: () => { cursor = 0; return nodes(Screen()); },
    focus: async () => { focus(); await new Promise((resolve) => setImmediate(resolve)); },
  };
}

test('screen retains loaded days on refresh failure and blocks edits/submission until a full reload', async () => {
  const h = serviceHarness(period('2026-10-26'));
  const screen = screenHarness(h.service);
  screen.render(); await screen.focus();
  let tree = screen.render();
  let rows = tree.find((node) => node.type?.name === 'AvailabilityRows');
  rows.props.onToggle(rows.props.days[0].date);
  tree = screen.render();
  rows = tree.find((node) => node.type?.name === 'AvailabilityRows');
  rows.props.onNoteChange(rows.props.days[0].date, 'Draft note');
  h.controls.failLoad = true;
  await screen.focus();
  tree = screen.render();
  rows = tree.find((node) => node.type?.name === 'AvailabilityRows');
  assert.equal(rows.props.days[0].isAvailable, true);
  assert.equal(rows.props.days[0].note, 'Draft note');
  assert.equal(rows.props.disabled, true);
  const submit = tree.find((node) => node.type === 'Pressable' && node.props.children?.[1]?.props?.children?.includes('SUBMIT'));
  assert.equal(submit.props.disabled, true);
  submit.props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.calls.filter((call) => call.name === 'mobile_save_availability').length, 0);
});

test('screen submits both weeks with notes and respects a backend editing lock', async () => {
  const h = serviceHarness(period('2026-10-26'));
  const screen = screenHarness(h.service);
  screen.render(); await screen.focus();
  assert.equal(h.calls[0].args.p_period_start, '2026-10-26', 'uses the Flutter cycle start');
  let tree = screen.render();
  let rows = tree.find((node) => node.type?.name === 'AvailabilityRows');
  rows.props.onToggle('2026-10-26');
  tree = screen.render(); rows = tree.find((node) => node.type?.name === 'AvailabilityRows');
  rows.props.onNoteChange('2026-10-26', 'Kandy cleaning');
  tree = screen.render();
  tree.find((node) => node.type === 'Pressable' && node.props.children?.[1]?.props?.children?.includes('SUBMIT')).props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.stored().days.length, 14);
  assert.equal(h.stored().days[0].note, 'Kandy cleaning');
  assert.equal(h.stored().days[7].note, 'Kandy cleaning');
  assert.ok(h.calls.some((call) => call.name === 'sync-availability-calendar'));
  const closed = period('2026-10-26'); closed.editable = false;
  const locked = screenHarness(serviceHarness(closed).service);
  locked.render(); await locked.focus();
  assert.equal(locked.render().find((node) => node.type?.name === 'AvailabilityRows').props.disabled, true);
});

function edgeHarness(initialDays, options = {}) {
  const rows = structuredClone(initialDays);
  const events = new Map();
  const requests = [];
  const vaultReads = [];
  const oauthRequests = [];
  const oauthErrors = [];
  let handler;
  let losePost = options.losePost;
  let failMark = options.failMark;
  let failDelete = options.failDelete;
  const supabase = {
    rpc: async (name, args) => {
      if (name === '_server_get_vault_secret') {
        vaultReads.push(args.p_name);
        if (options.vaultError) return { error: { code: 'PGRST202', message: 'fixture-vault-error' } };
        return { data: options.vaultValues ? options.vaultValues[args.p_name] : 'vault-value' };
      }
      return { data: args.p_token === 'fixture-session' ? { staff_id: 'staff', staff_name: 'Kenul Harshith' } : null };
    },
    from: (table) => {
      const filters = [];
      let update;
      const query = {
        select: () => query, eq: (key, value) => { filters.push([key, value]); return query; },
        is: (key, value) => { filters.push([key, value]); return query; },
        update: (value) => { update = value; return query; },
        order: async () => ({ data: structuredClone(rows) }),
        maybeSingle: async () => {
          if (table === 'availability_periods') return { data: filters.some(([key, value]) => key === 'person_id' && value === 'staff') ? { id: 'period' } : null };
          const row = rows.find((item) => filters.every(([key, value]) => item[key] === value));
          if (!row) return { data: null };
          if (update?.calendar_sync_status === 'synced' && failMark) { failMark = false; return { error: new Error('Database acknowledgement lost') }; }
          Object.assign(row, update);
          return { data: structuredClone(row) };
        },
        then: (resolve, reject) => query.maybeSingle().then(resolve, reject),
      };
      return query;
    },
  };
  load('supabase/functions/sync-availability-calendar/index.ts', {
    'jsr:@supabase/functions-js/edge-runtime.d.ts': {},
    'npm:@supabase/supabase-js@2': { createClient: () => supabase },
  }, {
    Deno: { env: { get: (name) => options.environment && name.startsWith('GOOGLE_')
      ? options.environment[name] : 'configured-test-value' }, serve: (callback) => { handler = callback; } },
    console: { ...console, error: (...args) => oauthErrors.push(plain(args)) },
    fetch: async (url, args) => {
      if (url.includes('oauth2.googleapis.com')) {
        oauthRequests.push(Object.fromEntries(args.body));
        return options.oauthError
          ? Response.json({ error: options.oauthError === true ? 'invalid_grant' : options.oauthError,
            error_description: 'fixture-sensitive-description' }, { status: options.oauthStatus ?? 400 })
          : Response.json({ access_token: 'google-token' });
      }
      const id = decodeURIComponent(new URL(url).pathname.split('/').at(-1));
      const body = args.body ? JSON.parse(args.body) : null;
      requests.push({ method: args.method, id, body });
      if (args.method === 'PUT') {
        if (events.get(id)?.deleted) return new Response('Gone', { status: 410 });
        if (!events.has(id)) return new Response('Missing', { status: 404 });
        events.set(id, body);
        if (options.beforePut) { const action = options.beforePut; options.beforePut = null; action(rows); }
        return Response.json({ id });
      }
      if (args.method === 'POST') {
        if (events.has(body.id)) return new Response('Exists', { status: 409 });
        events.set(body.id, body);
        if (losePost) { losePost = false; throw new Error('Response lost after Google created event'); }
        return Response.json({ id: body.id });
      }
      if (failDelete) { failDelete = false; return new Response('Unavailable', { status: 503 }); }
      events.set(id, { deleted: true }); return new Response(null, { status: 204 });
    },
  });
  return { rows, events, requests, vaultReads, oauthRequests, oauthErrors, invoke: async (body = { token: 'fixture-session', period_start: '2026-10-19' }) => {
    const response = await handler(new Request('https://edge.test', { method: 'POST', body: JSON.stringify(body) }));
    return { status: response.status, ...await response.json() };
  } };
}
const dayRow = (date, id) => ({ id, date, is_available: true, note: 'Available for cleaning jobs in Kandy.', available_time: 'Old time',
  updated_at: '2026-10-16T00:00:00Z', google_calendar_event_id: null, calendar_sync_status: 'pending_upsert' });

test('Edge Function credentials override stale Vault values and do not require a working Vault RPC', async () => {
  for (const vaultError of [false, true]) {
    const h = edgeHarness([dayRow('2026-10-19', 'monday')], { vaultError, environment: {
      GOOGLE_CLIENT_ID: ' fixture-client ', GOOGLE_CLIENT_SECRET: ' fixture-secret ',
      GOOGLE_REFRESH_TOKEN: ' fixture-refresh ', GOOGLE_CALENDAR_ID: ' fixture-calendar ',
    } });
    assert.equal((await h.invoke()).success, true);
    assert.equal(h.vaultReads.length, 0);
    assert.deepEqual(h.oauthRequests[0], { client_id: 'fixture-client', client_secret: 'fixture-secret',
      refresh_token: 'fixture-refresh', grant_type: 'refresh_token' });
  }
});

test('blank or absent environment credentials fall back to trimmed Vault values', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')], { environment: { GOOGLE_CLIENT_ID: '  ' }, vaultValues: {
    google_calendar_client_id: ' vault-client ', google_calendar_client_secret: ' vault-secret ',
    google_calendar_refresh_token: ' vault-refresh ', google_calendar_id: ' vault-calendar ',
  } });
  assert.equal((await h.invoke()).success, true);
  assert.equal(h.vaultReads.length, 4);
  assert.deepEqual(h.oauthRequests[0], { client_id: 'vault-client', client_secret: 'vault-secret',
    refresh_token: 'vault-refresh', grant_type: 'refresh_token' });
});

test('missing Vault RPC and empty credentials fail clearly before contacting Google', async () => {
  for (const vaultError of [false, true]) {
    const h = edgeHarness([dayRow('2026-10-19', 'monday')], { environment: {}, vaultValues: {}, vaultError });
    const result = await h.invoke();
    assert.equal(result.success, false);
    assert.match(result.message, vaultError ? /Unable to read Google configuration: google_calendar_client_id/
      : /Missing Google configuration: GOOGLE_CLIENT_ID/);
    assert.equal(h.oauthRequests.length, 0);
    assert.equal(h.requests.length, 0);
  }
});

test('OAuth 401 logs only status and Google error code, preserving saved availability', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')], { oauthError: 'invalid_client', oauthStatus: 401 });
  const result = await h.invoke();
  assert.equal(result.success, false);
  assert.equal(result.message, 'Google OAuth failed (401): invalid_client');
  assert.deepEqual(h.oauthErrors, [['[GOOGLE OAUTH FAILURE]', { status: 401, error: 'invalid_client' }]]);
  assert.equal(h.rows[0].is_available, true);
  assert.equal(h.rows[0].calendar_sync_status, 'pending_upsert');
  assert.equal(h.requests.length, 0);
});

test('calendar creates all-day Monday/Wednesday, edits the same event, deletes unchecked Wednesday, and reselects without duplicates', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday'), dayRow('2026-10-21', 'wednesday')]);
  assert.equal((await h.invoke()).success, true);
  const [monday, wednesday] = h.rows.map((row) => row.google_calendar_event_id);
  assert.equal(h.events.get(monday).summary, 'Kenul Harshith — Available');
  assert.deepEqual(h.events.get(monday).start, { date: '2026-10-19' });
  assert.deepEqual(h.events.get(monday).end, { date: '2026-10-20' });
  assert.match(h.events.get(monday).description, /Note: Available for cleaning jobs in Kandy\./);
  h.rows[0].note = 'Updated note'; h.rows[0].calendar_sync_status = 'pending_upsert';
  await h.invoke();
  assert.equal(h.rows[0].google_calendar_event_id, monday);
  assert.match(h.events.get(monday).description, /Note: Updated note/);
  h.rows[1].is_available = false; h.rows[1].calendar_sync_status = 'pending_delete';
  assert.equal((await h.invoke()).removed, 1);
  assert.equal(h.rows[1].google_calendar_event_id, null);
  assert.equal(h.events.get(wednesday).deleted, true);
  await h.invoke();
  assert.equal(h.requests.filter((request) => request.method === 'POST').length, 2);
  h.rows[1].is_available = true; h.rows[1].calendar_sync_status = 'pending_upsert';
  await h.invoke();
  assert.notEqual(h.rows[1].google_calendar_event_id, wednesday);
  assert.equal([...h.events.values()].filter((event) => !event.deleted).length, 2);
});

for (const failure of ['losePost', 'failMark']) {
  test(`calendar retry after ${failure} keeps one event and reports failed sync honestly`, async () => {
    const h = edgeHarness([dayRow('2026-10-19', 'monday')], { [failure]: true });
    assert.equal((await h.invoke()).success, false);
    const id = h.rows[0].google_calendar_event_id;
    assert.ok(id);
    assert.equal(h.rows[0].calendar_sync_status, 'failed');
    assert.equal((await h.invoke()).success, true);
    assert.equal(h.rows[0].google_calendar_event_id, id);
    assert.equal(h.requests.filter((request) => request.method === 'POST').length, 1);
    assert.equal(h.events.size, 1);
  });
}

test('failed deletion is retried and expired tokens cannot access worker rows', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')], { failDelete: true });
  await h.invoke();
  const id = h.rows[0].google_calendar_event_id;
  h.rows[0].is_available = false;
  assert.equal((await h.invoke()).success, false);
  assert.equal(h.rows[0].google_calendar_event_id, id);
  assert.equal((await h.invoke()).success, true);
  assert.equal(h.rows[0].google_calendar_event_id, null);
  assert.equal((await h.invoke({ token: 'expired', period_start: '2026-10-19', person_id: 'staff' })).status, 401);
  assert.equal((await h.invoke({ token: 'fixture-session', period_start: '2026-02-30' })).status, 400);
});

test('simultaneous syncs reserve one event ID', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')]);
  await Promise.all([h.invoke(), h.invoke()]);
  assert.equal(h.events.size, 1);
  assert.equal(h.requests.filter((request) => request.method === 'POST').length, 1);
});

test('expired Google refresh token preserves saved availability and requests admin reconnect', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')], { oauthError: true });
  const response = await h.invoke();
  assert.equal(response.success, false);
  assert.match(response.message, /reconnected by an administrator.*invalid_grant/);
  assert.equal(h.rows[0].is_available, true);
  assert.equal(h.rows[0].calendar_sync_status, 'pending_upsert');
  assert.equal(h.requests.length, 0);
});

test('a newer submission during Google update keeps its note and queues reconciliation', async () => {
  const h = edgeHarness([dayRow('2026-10-19', 'monday')]);
  await h.invoke();
  // Replace the harness with an existing event and mutate the saved version
  // while its Google request is in flight.
  const concurrent = edgeHarness(h.rows, { beforePut: (rows) => {
    rows[0].note = 'Newer note'; rows[0].updated_at = '2026-10-16T11:00:00Z'; rows[0].calendar_sync_status = 'synced';
  } });
  concurrent.events.set(h.rows[0].google_calendar_event_id, { summary: 'Existing event' });
  const result = await concurrent.invoke();
  assert.equal(result.success, false);
  assert.equal(result.pending, 1);
  assert.equal(concurrent.rows[0].note, 'Newer note');
  assert.equal(concurrent.rows[0].calendar_sync_status, 'pending_upsert');
  await concurrent.invoke();
  assert.match(concurrent.events.get(concurrent.rows[0].google_calendar_event_id).description, /Newer note/);
});
