const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

function harness(overrides = {}) {
  const calls = [];
  let token = 'private-session';
  let active = true;
  let requests = [{id:'request-one',review_id:'review-one'}];
  let context = {staffId:'staff-one',reviewId:'review-one'};
  let status = {reviewId:'review-one',state:'Active',preciseLocation:true,lastFixAt:null,pendingEvents:0};
  const loader = createLoader({
    'react-native': {Platform:{OS:'ios'}},
    'expo-application': {nativeApplicationVersion:'1.0.2',nativeBuildVersion:'15'},
    'expo-battery': {isLowPowerModeEnabledAsync:async()=>false},
    '@react-native-async-storage/async-storage': {getItem:async()=>context ? JSON.stringify(context) : null},
    './activeTrackingContext': {ACTIVE_TRACKING_KEY:'test-context',readTrackingContext:raw=>JSON.parse(raw)},
    '../lib/supabase': {supabase:{rpc:async(name,args)=>{
      calls.push({name,args});
      return {error:null,data:name==='mobile_get_tracking_diagnostic_requests' ? {success:true,requests} : {success:true}};
    }}},
    '../utils/currentUser': {getMobileSessionToken:async()=>token,getCurrentStaff:async()=>({id:'staff-one'})},
    '../utils/trackingDiagnostics': {trackingDiagnosticRows:()=>[['Last sync error','failed private-session'],['App version / native build','1.0.2 / 15']]},
    './backgroundLocationService': {getTrackingStatus:()=>status},
    './locationServiceHealthService': {getLocationServiceHealthStatus:()=>({reviewId:'review-one',servicesEnabled:true,permissionGranted:true,available:true,token:'must-not-upload',latitude:80})},
    './gpsAuditService': {boundedLocationRequest:async value=>value},
    ...overrides,
  });
  const {checkTrackingDiagnosticRequests:check} = loader.load('src/services/trackingDiagnosticService.ts');
  return {calls,check:()=>check(()=>active),logs:loader.logs,
    setToken:value=>token=value,setActive:value=>active=value,
    setRequests:value=>requests=value,setContext:value=>context=value,setStatus:value=>status=value};
}

test('backend request silently uploads allow-listed evidence, with matching review and credential redaction',async()=>{
  const h=harness();await h.check();
  assert.equal(h.calls.length,2);
  const {name,args}=h.calls[1];
  assert.equal(name,'mobile_submit_tracking_diagnostic_report');
  assert.equal(args.p_request_id,'request-one');
  assert.equal(args.p_report.reviewId,'review-one');
  assert.equal(args.p_report.locationHealth.servicesEnabled,true);
  assert.equal(args.p_report.lowPowerMode,false);
  const payload=JSON.stringify(args.p_report);
  assert.ok(payload.includes('[REDACTED]'));
  assert.ok(!payload.includes('private-session'));
  assert.ok(!payload.includes('must-not-upload'));
  assert.ok(!payload.includes('latitude'));
  assert.equal(h.logs.length,0);
});

test('no report is collected without a request, session or foreground app',async()=>{
  const h=harness();h.setRequests([]);await h.check();assert.equal(h.calls.length,1);
  h.setToken(null);await h.check();assert.equal(h.calls.length,1);
  h.setToken('private-session');h.setActive(false);await h.check();assert.equal(h.calls.length,1);
});

test('reports wait for the requested review, cold restore, and the correct worker',async()=>{
  for (const configure of [
    h=>h.setRequests([{id:'request-one',review_id:'other-review'}]),
    h=>h.setStatus({reviewId:null,state:'Stopped'}),
    h=>h.setContext({staffId:'other-worker',reviewId:'review-one'}),
    h=>h.setContext(null),
  ]) {
    const h=harness();configure(h);await h.check();assert.equal(h.calls.length,1);
  }
  const h=harness();h.setContext(null);h.setStatus({reviewId:null,state:'Stopped'});
  h.setRequests([{id:'request-one',review_id:null}]);await h.check();
  assert.equal(h.calls[1].args.p_report.state,'Stopped');
});

test('session changes or suspension during collection prevent upload',async()=>{
  let h;
  h=harness({'expo-battery':{isLowPowerModeEnabledAsync:async()=>{h.setToken('new-session');return false;}}});
  await h.check();assert.equal(h.calls.length,1);
  h=harness({'expo-battery':{isLowPowerModeEnabledAsync:async()=>{h.setActive(false);return false;}}});
  await h.check();assert.equal(h.calls.length,1);
});

test('network failures are silent and retryable; optional battery failures do not block capture',async()=>{
  let attempts=0;
  const h=harness({
    'expo-battery':{isLowPowerModeEnabledAsync:async()=>{throw Error('unsupported');}},
    '../lib/supabase':{supabase:{rpc:async(name)=>{
      if(name==='mobile_get_tracking_diagnostic_requests')return {data:{success:true,requests:[{id:'request-one'}]}};
      if(++attempts===1)throw Error('network private-session');
      return {data:{success:true}};
    }}},
  });
  await assert.doesNotReject(h.check());await h.check();assert.equal(attempts,2);
  assert.equal(h.logs.length,0);
});

test('overlapping foreground/reconnect checks do not duplicate uploads',async()=>{
  let release;
  const h=harness({'expo-battery':{isLowPowerModeEnabledAsync:()=>new Promise(resolve=>{release=resolve;})}});
  const first=h.check();await new Promise(resolve=>setImmediate(resolve));
  await h.check();assert.equal(h.calls.length,1);
  release(false);await first;assert.equal(h.calls.length,2);
});

test('Timesheet keeps permission recovery while omitting technical reports and their toggle',()=>{
  const jsx=(type,props)=>({type,props});
  const status={reviewId:'review-one',state:'Permission Required',message:'Enable Always and Precise Location.',
    foregroundTracking:true,nativeTaskRunning:false,lastFixAt:null,trackingStartedAt:Date.now()};
  const {load}=createLoader({
    react:{useSyncExternalStore:(_subscribe,get)=>get()},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{Text:'Text',View:'View',Pressable:'Pressable',Platform:{OS:'ios'},StyleSheet:{create:x=>x},Linking:{openSettings(){}}},
    '../services/backgroundLocationService':{getTrackingStatus:()=>status,subscribeTrackingStatus(){},restoreActiveTracking:async()=>{}},
    '../services/locationServiceHealthService':{getLocationServiceHealthStatus:()=>({reviewId:'review-one',available:false,servicesEnabled:true}),subscribeLocationServiceHealthStatus(){},checkLocationServiceHealth:async()=>{}},
    './ZevversChrome':{Card:'Card'},
    '../styles/zavverTheme':{colors:{}},
    '../hooks/useForegroundClock':{useForegroundClock:()=>Date.now()},
    '../hooks/useLowPowerModeStatus':{useLowPowerModeStatus:()=>false},
    '../services/gpsService':{MAX_FIX_AGE_MS:30_000},
    '../utils/liveTrackingObservation':{liveTrackingObservation:()=>({fix:null,state:null})},
  });
  const {GpsTrackingStatus}=load('src/components/GpsTrackingStatus.tsx');
  const texts=node=>Array.isArray(node)?node.flatMap(texts):typeof node==='string'?[node]:node?.props?texts(node.props.children):[];
  const text=texts(GpsTrackingStatus({reviewId:'review-one'})).join(' ');
  assert.match(text,/Permission Required/);assert.match(text,/Retry Tracking/);assert.match(text,/Phone Settings/);
  for(const hidden of ['Tracking Diagnostics','Last GPS observation','Native tracking:','Location audit:','Last native callback','Waiting to sync:'])assert.ok(!text.includes(hidden),hidden);
});

test('app-wide checks pause in background, resume on reconnect, and clean up on unmount',t=>{
  const originalInterval=global.setInterval,originalClear=global.clearInterval;
  let next=0,checks=0,cleanup,network,session,appListener,removed=0;
  const timers=new Map();
  global.setInterval=(fn,ms)=>{assert.equal(ms,60_000);timers.set(++next,fn);return next;};
  global.clearInterval=id=>timers.delete(id);
  t.after(()=>{global.setInterval=originalInterval;global.clearInterval=originalClear;});
  const app={currentState:'active',addEventListener:(_event,fn)=>{appListener=fn;return {remove:()=>removed++};}};
  const {load}=createLoader({
    react:{useEffect:fn=>{cleanup=fn();}},
    'react-native':{AppState:app,Platform:{OS:'ios'}},
    'expo-network':{addNetworkStateListener:fn=>{network=fn;return {remove:()=>removed++};}},
    '../services/trackingDiagnosticService':{checkTrackingDiagnosticRequests:async active=>{if(active())checks++;}},
    '../utils/currentUser':{subscribeMobileSession:fn=>{session=fn;return ()=>removed++;}},
  });
  load('src/hooks/useBackendTrackingDiagnostics.ts').useBackendTrackingDiagnostics();
  assert.equal(checks,1);assert.equal(timers.size,1);
  app.currentState='background';appListener('background');assert.equal(timers.size,0);
  network({isConnected:true});session();assert.equal(checks,1);
  app.currentState='active';appListener('active');assert.equal(checks,2);
  network({isConnected:true,isInternetReachable:true});assert.equal(checks,3);
  for(const fn of timers.values())fn();assert.equal(checks,4);
  cleanup();assert.equal(removed,3);assert.equal(timers.size,0);
  session();assert.equal(checks,4);
});
