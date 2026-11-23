const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const KEY = 'zevvers_location_service_outage_v1';
const ACTIVE = 'zevvers_active_shift_v1';
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject}; };

function harness(t, storage = new Map()) {
  const originalNow = Date.now, originalInterval = global.setInterval, originalClear = global.clearInterval;
  const originalTimeout = global.setTimeout, originalClearTimeout = global.clearTimeout;
  let now = 1_800_000_000_000, enabled = true, sensorError = false, sensorBarrier = null, rpcBarrier = null;
  let failRPC = false, failPersist = false, loseReply = false, token = 'private-token', staff = {id: 'staff-one'}, intervalId = 0;
  let providerError = false, providerOverride = null, providerReads = 0, fallbackReads = 0;
  let permissionGranted = true, rpcError = null;
  const sent = [], saved = new Map(), timers = new Map(), listeners = new Set(), timeouts = new Map();
  Date.now = () => now;
  global.setInterval = (fn, ms) => { const id = ++intervalId; timers.set(id, {fn, ms}); return id; };
  global.clearInterval = id => timers.delete(id);
  global.setTimeout = (fn, ms) => {const id = ++intervalId; timeouts.set(id, {fn, ms}); return id;};
  global.clearTimeout = id => timeouts.delete(id);
  if (!storage.has(ACTIVE)) storage.set(ACTIVE, JSON.stringify({reviewId: 'review-one', staffId: 'staff-one'}));
  const appState = {currentState: 'active', addEventListener: (event, fn) => {const listener = {event, fn}; listeners.add(listener); return {remove: () => listeners.delete(listener)};}};
  const platform = {OS: 'ios'};
  const loader = createLoader({
    '@react-native-async-storage/async-storage': {
      getItem: async key => storage.get(key) ?? null,
      setItem: async (key, value) => {if (failPersist && key === KEY) throw Error('Storage full'); storage.set(key, value);},
      removeItem: async key => {storage.delete(key);},
    },
    'react-native': {AppState: appState, Platform: platform},
    'expo-location': {getForegroundPermissionsAsync: async () => ({granted:permissionGranted}),getProviderStatusAsync: async () => {
      providerReads++;
      if (sensorBarrier) return {locationServicesEnabled: await sensorBarrier.promise};
      if (sensorError || providerError) throw Error('Provider unavailable');
      return {locationServicesEnabled: providerOverride ?? enabled};
    }, hasServicesEnabledAsync: async () => {
      fallbackReads++;
      if (sensorBarrier) return sensorBarrier.promise;
      if (sensorError) throw Error('Sensor unavailable');
      return enabled;
    }},
    '../utils/currentUser': {getCurrentStaff: async () => staff, getMobileSessionToken: async () => token},
    './activeTrackingContext': {ACTIVE_TRACKING_KEY: ACTIVE, readTrackingContext: raw => raw ? JSON.parse(raw) : null},
    './gpsAuditService': {boundedLocationRequest: async request => request},
    '../lib/supabase': {supabase: {rpc: async (name, args) => {
      sent.push({name, args: {...args}});
      assert.ok(storage.has(KEY), 'persist before calling Supabase');
      if (rpcBarrier) await rpcBarrier.promise;
      if (failRPC) throw Error('Network unavailable private-token');
      if (rpcError) return { data:null, error:rpcError };
      const existing = saved.get(args.p_event_key);
      const row = existing ?? {success: true, log_id: `saved-${saved.size}`, event_type: args.p_event_type};
      saved.set(args.p_event_key, row);
      if (loseReply) {loseReply = false; throw Error('Reply lost after commit');}
      return {data: row, error: null};
    }}},
  });
  const service = loader.load('src/services/locationServiceHealthService.ts');
  t.after(async () => {
    await service.stopLocationServiceHealthMonitor(false);
    Date.now = originalNow; global.setInterval = originalInterval; global.clearInterval = originalClear;
    global.setTimeout = originalTimeout; global.clearTimeout = originalClearTimeout;
  });
  return {service, storage, sent, saved, timers, listeners, loader, timeouts, platform,
    advance: ms => {now += ms;}, now: () => now,
    enabled: value => {enabled = value;}, sensorError: value => {sensorError = value;},
    sensorBarrier: value => {sensorBarrier = value;}, rpcBarrier: value => {rpcBarrier = value;},
    offline: value => {failRPC = value;}, failPersist: value => {failPersist = value;}, loseReply: () => {loseReply = true;},
    token: value => {token = value;}, staff: value => {staff = value;},
    providerError: value => {providerError = value;}, providerValue: value => {providerOverride = value;},
    reads: () => ({providerReads, fallbackReads}),
    permission: value => {permissionGranted = value;}, rpcError: value => {rpcError = value;},
    emit: state => {appState.currentState = state; for (const listener of listeners) if (listener.event === 'change') listener.fn(state);},
    emitAndroid: event => {for (const listener of listeners) if (listener.event === event) listener.fn();},
    fireDelayed: async () => {for (const [id, timer] of [...timeouts]) {timeouts.delete(id); timer.fn();} await tick();},
    start: async listener => {service.startLocationServiceHealthMonitor('review-one', listener); await tick();},
    check: () => service.checkLocationServiceHealth('review-one'),
    background: () => service.checkLocationServiceHealthFromBackground('review-one'),
  };
}

test('the first detected OFF reading persists and logs immediately with no fabricated GPS', async t => {
  const h = harness(t); await h.start();
  h.enabled(false); await h.check();
  const observedAt = new Date(h.now()).toISOString();
  assert.equal(h.sent.length, 1);
  assert.equal(JSON.parse(h.storage.get(KEY)).outages[0].offSince, h.now());
  h.advance(119_999); await h.check(); assert.equal(h.sent.length, 1);
  h.advance(1); await h.check(); await h.check();
  assert.ok(h.sent[0].args.p_note.includes(observedAt));
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].args.p_event_type, 'location_off');
  assert.equal(h.sent[0].name, 'mobile_log_location_service_event');
  assert.deepEqual(Object.keys(h.sent[0].args).sort(), ['p_event_key','p_event_type','p_note','p_review_id','p_token']);
  assert.match(h.sent[0].args.p_event_key, /^location:off:review-one:/);
  h.advance(30_000); h.enabled(true); await h.check(); await h.check();
  assert.deepEqual(h.sent.map(item => item.args.p_event_type), ['location_off','location_restored']);
  assert.match(h.sent[1].args.p_note, /150 seconds/);
  assert.equal(h.storage.has(KEY), false);
});

test('a short observed outage saves an OFF and restoration pair', async t => {
  const h = harness(t); await h.start(); h.enabled(false); await h.check();
  h.advance(90_000); h.enabled(true); await h.check();
  assert.deepEqual(h.sent.map(item => item.args.p_event_type), ['location_off','location_restored']);
  assert.equal(h.storage.has(KEY), false);
});

test('five minutes OFF while active logs without any app-state transition and exposes sync state', async t => {
  const h=harness(t);await h.start();h.enabled(false);
  for(let step=0;step<61;step++){
    for(const timer of h.timers.values())timer.fn();
    await tick();h.advance(5000);
  }
  assert.deepEqual(h.sent.map(item=>item.args.p_event_type),['location_off']);
  const status=h.service.getLocationServiceHealthStatus();
  assert.equal(status.available,false);assert.equal(status.servicesEnabled,false);
  assert.equal(status.syncState,'saved');assert.equal(status.lastSavedEvent,'location_off');
  assert.equal(status.pendingEvents,0);assert.equal(status.error,null);
});

test('app permission denial is audited immediately without claiming the phone switch was OFF',async t=>{
  const h=harness(t);await h.start();h.permission(false);await h.check();
  assert.equal(h.service.getLocationServiceHealthStatus().servicesEnabled,true);
  assert.equal(h.service.getLocationServiceHealthStatus().available,false);
  assert.match(h.sent[0].args.p_note,/permission was denied/);
  assert.ok(!h.sent[0].args.p_note.includes('Services were OFF'));
  h.permission(true);await h.check();
  assert.deepEqual(h.sent.map(item=>item.args.p_event_type),['location_off','location_restored']);
});

test('RPC failure is visible, the original event stays pending, and foreground recovery remains independent',async t=>{
  const h=harness(t),availability=[];await h.start(value=>availability.push(value));
  h.rpcError({code:'PGRST202',message:'Unavailable private-token'});
  h.enabled(false);
  await assert.rejects(h.check());
  const status=h.service.getLocationServiceHealthStatus();
  assert.equal(status.syncState,'error');assert.equal(status.pendingEvents,1);
  assert.match(status.error,/server location-audit function/);
  assert.ok(!JSON.stringify(status).includes('private-token'));
  h.enabled(true);await assert.rejects(h.check());
  assert.equal(availability.at(-1),true,'GPS recovery runs before the failing upload');
  h.rpcError(null);await h.check();assert.equal(h.service.getLocationServiceHealthStatus().pendingEvents,0);
});

test('unknown sensor status still flushes already confirmed saved outages without inventing restoration',async t=>{
  const h=harness(t);await h.start();h.enabled(false);await h.check();h.advance(120000);
  h.sensorError(true);await h.check();
  assert.deepEqual(h.sent.map(item=>item.args.p_event_type),['location_off']);
  assert.equal(h.service.getLocationServiceHealthStatus().available,null);
  assert.equal(h.storage.has(KEY),true);
});

test('even a short outage must sync before shift completion can discard its local state', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.offline(true);
  await assert.rejects(h.service.flushLocationServiceHealth('review-one'), /waiting to sync/);
  assert.equal(h.storage.has(KEY), true);
  h.offline(false); await h.service.flushLocationServiceHealth('review-one');
  assert.equal(h.saved.size, 1);
  await h.service.stopLocationServiceHealthMonitor(); assert.equal(h.storage.has(KEY), false);
});

test('a short outage keeps its real duration while offline and uploads both events after recovery', async t => {
  const h = harness(t); await h.start(); h.offline(true); h.enabled(false); await assert.rejects(h.check());
  h.advance(2000); h.enabled(true); await assert.rejects(h.check()); h.advance(300_000);
  h.offline(false); await h.check();
  assert.deepEqual([...h.saved.values()].map(row=>row.event_type), ['location_off','location_restored']);
  assert.match(h.sent.at(-1).args.p_note, /2 seconds/); assert.equal(h.storage.has(KEY), false);
});

test('a detected outage survives a cold process restart and syncs its original five-minute duration', async t => {
  const storage = new Map(), cold = harness(t, storage), offSince = cold.now() - 300_000;
  storage.set(KEY, JSON.stringify({version:1,reviewId:'review-one',staffId:'staff-one',outages:[{
    outageId:`review-one:${offSince}`,offSince,offLoggedAt:null,restoredAt:null,
  }]}));
  await cold.start();
  assert.deepEqual(cold.sent.map(item => item.args.p_event_type), ['location_off','location_restored']);
  assert.ok(cold.sent[0].args.p_note.includes(new Date(offSince).toISOString()));
  assert.match(cold.sent[1].args.p_note, /300 seconds/); assert.equal(storage.has(KEY), false);
});

test('a short OFF row uploaded by the previous app version still gets a restoration pair', async t => {
  const h = harness(t), offSince = h.now() - 10_000;
  h.storage.set(KEY, JSON.stringify({version:1,reviewId:'review-one',staffId:'staff-one',outages:[{
    outageId:`review-one:${offSince}`,offSince,offLoggedAt:offSince,restoredAt:null,
  }]}));
  await h.start();
  assert.deepEqual(h.sent.map(item => item.args.p_event_type), ['location_restored']);
  assert.match(h.sent[0].args.p_note, /10 seconds/); assert.equal(h.storage.has(KEY), false);
});

test('sensor failures and GPS uncertainty do not become OFF events', async t => {
  const h = harness(t); await h.start(); h.sensorError(true); h.advance(300_000); await h.check();
  assert.equal(h.sent.length, 0); assert.equal(h.storage.has(KEY), false);
});

test('a lost reply retries the same OFF key and restores only after the OFF acknowledgement', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.loseReply();
  await assert.rejects(h.check(), /waiting to sync/);
  assert.equal(h.saved.size, 1);
  const firstKey = h.sent[0].args.p_event_key;
  h.enabled(true); await h.check();
  assert.equal(h.sent[1].args.p_event_key, firstKey);
  assert.deepEqual([...h.saved.values()].map(row => row.event_type), ['location_off','location_restored']);
  assert.equal(h.storage.has(KEY), false);
});

test('multiple outages survive offline detection and keep each restoration time until replay', async t => {
  const h = harness(t); await h.start(); h.offline(true); h.enabled(false); await assert.rejects(h.check());
  h.advance(130_000); await assert.rejects(h.check()); h.enabled(true); await assert.rejects(h.check());
  h.enabled(false); await assert.rejects(h.check());
  h.advance(140_000); await assert.rejects(h.check()); h.enabled(true); await assert.rejects(h.check());
  assert.equal(JSON.parse(h.storage.get(KEY)).outages.length, 2);
  h.advance(300_000); h.offline(false); await h.check();
  assert.deepEqual([...h.saved.values()].map(row => row.event_type), ['location_off','location_restored','location_off','location_restored']);
  const restoredNotes = h.sent.filter(item => item.args.p_event_type === 'location_restored').map(item => item.args.p_note);
  assert.match(restoredNotes[0], /130 seconds/); assert.match(restoredNotes[1], /140 seconds/);
  assert.equal(h.storage.has(KEY), false);
});

test('five-second polling remains enabled in background and native/resume checks share the same outage', async t => {
  const h = harness(t); await h.start();
  assert.equal(h.timers.size, 1); assert.equal([...h.timers.values()][0].ms, 5000);
  h.enabled(false); await h.check(); h.emit('background'); await tick(); assert.equal(h.timers.size, 1);
  h.advance(120_000); await h.background(); assert.equal(h.saved.size, 1);
  h.enabled(true); h.emit('active'); await tick(); assert.equal(h.saved.size, 2);
  assert.equal(h.timers.size, 1);
  await h.service.stopLocationServiceHealthMonitor();
  assert.equal(h.listeners.size, 0); assert.equal(h.timers.size, 0);
});

test('cold native checks work without a mounted monitor and preserve persisted idempotency state', async t => {
  const h = harness(t); h.enabled(false); await h.background(); h.advance(120_000); await h.background();
  assert.equal(h.saved.size, 1); assert.equal(h.timers.size, 0);
  const state = JSON.parse(h.storage.get(KEY));
  assert.equal(state.outages[0].offLoggedAt, h.now() - 120_000);
  h.enabled(true); await h.background(); assert.equal(h.saved.size, 2);
});

test('stop during an OS read cancels the pending write and cannot recreate an outage', async t => {
  const h = harness(t); await h.start(); const barrier = deferred(); h.sensorBarrier(barrier);
  const pending = h.check(); await tick();
  await h.service.stopLocationServiceHealthMonitor(); barrier.resolve(false); await pending;
  assert.equal(h.sent.length, 0); assert.equal(h.storage.has(KEY), false);
});

test('stop does not wait for a pending RPC and its late acknowledgement cannot restore local state', async t => {
  const h = harness(t); await h.start(); h.enabled(false);
  const barrier = deferred(); h.rpcBarrier(barrier); const pending = h.check(); await tick();
  assert.equal(h.sent.length, 1);
  await h.service.stopLocationServiceHealthMonitor(); assert.equal(h.storage.has(KEY), false);
  barrier.resolve(); await pending; assert.equal(h.storage.has(KEY), false);
});

test('a late failed RPC after stop cannot replace the cleared health status',async t=>{
  const h=harness(t);await h.start();h.enabled(false);
  const barrier=deferred();h.rpcBarrier(barrier);h.offline(true);
  const failed=assert.rejects(h.check());await tick();
  await h.service.stopLocationServiceHealthMonitor();barrier.resolve();await failed;
  const status=h.service.getLocationServiceHealthStatus();
  assert.equal(status.reviewId,null);assert.equal(status.error,null);assert.equal(status.syncState,'idle');
});

test('an expired session, a changed worker, or a missing/different review cannot upload an outage', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.token(null); await h.check(); assert.equal(h.sent.length, 0);
  h.token('new-token'); h.staff({id: 'other-staff'}); await h.check(); assert.equal(h.sent.length, 0);
  h.staff({id: 'staff-one'}); h.storage.delete(ACTIVE); await h.background(); assert.equal(h.sent.length, 0);
  h.storage.set(ACTIVE, JSON.stringify({reviewId: 'other-review', staffId: 'staff-one'})); await h.background();
  assert.equal(h.sent.length, 0);
});

test('persistence failure prevents uploading an unrecorded outage', async t => {
  const h = harness(t); await h.start(); h.failPersist(true); h.enabled(false);
  await assert.rejects(h.check(), /Storage full/); assert.equal(h.sent.length, 0);
});

test('completion retries pending health activity and does not silently discard it', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.offline(true);
  await assert.rejects(h.service.flushLocationServiceHealth('review-one'), /waiting to sync/);
  assert.equal(h.storage.has(KEY), true);
  h.offline(false); await h.service.flushLocationServiceHealth('review-one'); assert.equal(h.saved.size, 1);
  h.enabled(true); await h.service.flushLocationServiceHealth('review-one'); assert.equal(h.saved.size, 2);
});

test('location-service labels and notes display in history without changing zone state or exposing other notes', () => {
  const {load} = createLoader();
  const {historyActivityRows} = load('src/utils/historyActivity.ts');
  const {initialConfirmedZoneState} = load('src/utils/zoneActivity.ts');
  const logs = [
    {id: 'off', eventType: 'location_off', eventTime: '2026-10-23T01:00:00Z', insideZone: null, note: 'Phone Location Services detected OFF'},
    {id: 'restored', eventType: 'location_restored', eventTime: '2026-10-23T01:02:00Z', insideZone: null, note: 'Services restored'},
  ];
  const rows = historyActivityRows(logs);
  assert.equal(rows[0].label, 'Location Services Turned Off'); assert.equal(rows[1].label, 'Location Services Restored');
  assert.equal(rows[0].note, logs[0].note); assert.equal(rows[0].kind, 'activity');
  assert.equal(initialConfirmedZoneState(logs), null);
  assert.equal(historyActivityRows([{...logs[0], eventType: 'zone_enter', note: 'internal-key'}])[0].note, null);
});

test('confirmed health events notify the activity list and a failing listener cannot duplicate a saved event', async t => {
  const h = harness(t), notifications = [];
  const remove = h.service.subscribeLocationServiceEvents(review => {notifications.push(review); throw Error('UI error');});
  await h.start(); h.enabled(false); await h.check(); h.advance(120_000); await h.check(); await h.check();
  assert.deepEqual(notifications, ['review-one']); assert.equal(h.sent.length, 1);
  remove(); h.enabled(true); await h.check(); assert.deepEqual(notifications, ['review-one']);
});

test('pending uploads survive a cold service restart and keep their original idempotency key', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.loseReply();
  await assert.rejects(h.check()); const key = h.sent[0].args.p_event_key;
  await h.service.stopLocationServiceHealthMonitor(false);
  h.service.startLocationServiceHealthMonitor('review-one'); await tick();
  assert.equal(h.sent[1].args.p_event_key, key); assert.equal(h.saved.size, 1);
});

test('switching reviews during an OS read cancels the old result without swallowing the new check', async t => {
  const h = harness(t); await h.start(); const barrier = deferred(); h.sensorBarrier(barrier);
  const oldCheck = h.check(); await tick();
  h.storage.set(ACTIVE, JSON.stringify({reviewId: 'review-two', staffId: 'staff-one'}));
  h.service.startLocationServiceHealthMonitor('review-two');
  const newCheck = h.service.checkLocationServiceHealth('review-two');
  barrier.resolve(false); await Promise.all([oldCheck,newCheck]);
  assert.equal(JSON.parse(h.storage.get(KEY)).reviewId, 'review-two');
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].args.p_review_id, 'review-two');
});

test('resume after suspension uploads a detected five-minute outage and its restoration', async t => {
  const h = harness(t); await h.start(); h.enabled(false); const observedAt = new Date(h.now()).toISOString(); await h.check();
  assert.equal(h.sent.length, 1);
  h.emit('background'); h.advance(300_000); h.enabled(true); h.emit('active'); await tick();
  assert.deepEqual(h.sent.map(item => item.args.p_event_type), ['location_off','location_restored']);
  assert.ok(h.sent[0].args.p_note.includes(observedAt));
  assert.equal(h.storage.has(KEY), false);
});

test('provider status is authoritative and falls back to hasServicesEnabledAsync when unavailable', async t => {
  const h = harness(t); await h.start();
  assert.ok(h.reads().providerReads > 0); assert.equal(h.reads().fallbackReads, 0);
  h.providerValue(false); await h.check();
  assert.equal(JSON.parse(h.storage.get(KEY)).outages.length, 1, 'provider OFF wins over fallback ON');
  h.providerValue(null); h.providerError(true); h.enabled(false); h.advance(120_000); await h.check();
  assert.ok(h.reads().fallbackReads > 0); assert.equal(h.sent[0].args.p_event_type, 'location_off');
});

test('Android blur/focus immediately recheck services and schedule one delayed Settings check', async t => {
  const h = harness(t); h.platform.OS = 'android'; await h.start();
  assert.deepEqual([...h.listeners].map(item => item.event).sort(), ['blur','change','focus']);
  const before = h.reads().providerReads;
  h.emitAndroid('blur'); await tick(); assert.ok(h.reads().providerReads > before);
  h.enabled(false); await h.fireDelayed(); assert.ok(h.storage.has(KEY));
  h.advance(120_000); h.emitAndroid('focus'); await tick(); assert.equal(h.saved.size, 1);
  h.enabled(true); await h.fireDelayed(); assert.equal(h.saved.size, 2);
  assert.equal(h.timers.size, 1);
  h.service.startLocationServiceHealthMonitor('review-one'); await tick();
  assert.equal(h.listeners.size, 3); assert.equal(h.timers.size, 1);
  await h.service.stopLocationServiceHealthMonitor();
  assert.equal(h.listeners.size, 0); assert.equal(h.timeouts.size, 0); assert.equal(h.timers.size, 0);
});

test('Settings/background transitions and interval ticks detect OFF without waiting for active state', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.emit('background'); await tick();
  assert.ok(h.storage.has(KEY));
  h.advance(120_000); [...h.timers.values()][0].fn(); await tick();
  assert.equal(h.saved.size, 1);
  h.enabled(true); h.emit('inactive'); await tick(); assert.equal(h.saved.size, 2);
});

test('diagnostic messages expose detection and RPC outcomes without session tokens', async t => {
  const h = harness(t); await h.start(); h.enabled(false); h.offline(true);
  await assert.rejects(h.check()); h.offline(false); await h.check();
  const output = JSON.stringify(h.loader.logs);
  for (const message of ['health monitor started','Provider state changed','OFF detected; activity queued','RPC failed','RPC saved']) assert.ok(output.includes(message));
  assert.ok(!output.includes('private-token')); assert.ok(output.includes('[REDACTED]'));
});

test('stop cancels delayed blur/focus checks so they cannot write after the shift ends', async t => {
  const h = harness(t); h.platform.OS = 'android'; await h.start(); h.emitAndroid('blur'); await tick();
  assert.equal(h.timeouts.size, 1);
  await h.service.stopLocationServiceHealthMonitor(); h.enabled(false); await h.fireDelayed();
  assert.equal(h.storage.has(KEY), false); assert.equal(h.sent.length, 0);
});

test('a short outage queued by an older monitor uploads immediately with its original key', async t => {
  const h = harness(t), offSince = h.now() - 10_000;
  h.storage.set(KEY, JSON.stringify({version: 1, reviewId: 'review-one', staffId: 'staff-one', outages: [{
    outageId: `review-one:${offSince}`, offSince, offConfirmedAt: null, offLoggedAt: null, restoredAt: null,
  }]}));
  await h.start();
  assert.deepEqual(h.sent.map(item => item.args.p_event_type), ['location_off','location_restored']);
  assert.equal(h.sent[0].args.p_event_key, `location:off:review-one:${offSince}`);
  assert.ok(h.sent[0].args.p_note.includes(new Date(offSince).toISOString()));
  assert.equal(h.storage.has(KEY), false);
});

test('each observed short OFF/ON cycle creates its own pair', async t => {
  const h = harness(t); await h.start();
  for (let cycle = 0; cycle < 2; cycle++) {
    h.advance(1000); h.enabled(false); await h.check(); await h.check();
    h.advance(2000); h.enabled(true); await h.check(); await h.check();
  }
  assert.deepEqual([...h.saved.values()].map(row => row.event_type), ['location_off','location_restored','location_off','location_restored']);
  assert.equal(h.sent.length, 4); assert.equal(new Set(h.sent.map(item => item.args.p_event_key)).size, 4);
});

test('localhost web preview never treats navigator geolocation support as a phone ON/OFF reading', async t => {
  const h = harness(t); h.platform.OS = 'web'; h.enabled(false);
  await h.start(); await h.background(); await h.service.flushLocationServiceHealth('review-one');
  assert.equal(h.reads().providerReads, 0); assert.equal(h.reads().fallbackReads, 0);
  assert.equal(h.sent.length, 0); assert.equal(h.storage.has(KEY), false);
  assert.equal(h.timers.size, 0); assert.equal(h.listeners.size, 0);
  const notices = h.loader.logs.filter(log => JSON.stringify(log.args).includes('unavailable in a web browser'));
  assert.equal(notices.length, 1, 'one clear unsupported-platform notice');
});
