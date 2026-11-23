const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
const zone = {latitude:7.4,longitude:80.6,radiusMetres:10,zonePolygon:null};
const observation = (timestamp=Date.now(),latitude=7.4,accuracy=3) =>
  ({timestamp,coords:{latitude,longitude:80.6,accuracy}});
const asFix = location => ({latitude:location.coords.latitude,longitude:location.coords.longitude,
  accuracyMetres:location.coords.accuracy,timestamp:location.timestamp});

function harness(){
  let cached=observation(),fresh=observation(),active=null,permission=true,services=true,token='private-session',rpcError=null;
  let cachePromise=null,permissionPromise=null,watchPromise=null,watchError=null;
  let context=null,trackingReview='review-one';
  const counts={cached:0,watch:0,removed:0,permissions:0,tracking:0},calls=[],watchers=[];
  const runtime={review:{id:'review-one'},breaks:[],activityLogs:[]};
  const {load,logs}=createLoader({
    '@react-native-async-storage/async-storage':{getItem:async()=>context?JSON.stringify(context):null},
    'expo-location':{
      Accuracy:{BestForNavigation:6,High:4},
      getForegroundPermissionsAsync:async()=>{counts.permissions++;return permissionPromise??{granted:permission,canAskAgain:false};},
      hasServicesEnabledAsync:async()=>services,
      getLastKnownPositionAsync:async options=>{counts.cached++;assert.deepEqual(options,{maxAge:20_000,requiredAccuracy:50});return cachePromise??cached;},
      getCurrentPositionAsync:async()=>{throw Error('break actions must use a removable watch');},
      startLocationUpdatesAsync:async()=>{counts.tracking++;throw Error('must not start background tracking');},
      stopLocationUpdatesAsync:async()=>{counts.tracking++;throw Error('must not stop background tracking');},
      watchPositionAsync:async(options,callback,onError)=>{
        counts.watch++;assert.equal(options.accuracy,6);assert.equal(options.distanceInterval,0);
        const watcher={callback,onError,removed:false};watchers.push(watcher);
        if(watchError)throw watchError;
        if(fresh)callback(fresh);
        if(watchPromise)await watchPromise;
        return{remove(){assert.equal(watcher.removed,false);watcher.removed=true;counts.removed++;}};
      },
    },
    '../utils/currentUser':{getMobileSessionToken:async()=>token,clearCurrentSession:async()=>{},getCurrentStaff:async()=>({id:'staff-one'})},
    '../lib/supabase':{supabase:{rpc:async(name,args)=>{calls.push({name,args});return{data:{success:true,data:runtime},error:rpcError};}}},
    './backgroundLocationService':{getTrackingStatus:()=>({reviewId:trackingReview,lastLocation:active}),
      activateShiftTracking:async()=>{counts.tracking++;},finishTrackedShift:async()=>{counts.tracking++;}},
  });
  return {capture:load('src/services/breakLocationService.ts'),timesheets:load('src/services/timesheetService.ts'),counts,calls,logs,runtime,watchers,
    setActive:value=>{active=value;},setCached:value=>{cached=value;},setFresh:value=>{fresh=value;},
    setContext:value=>{context=value;},setTrackingReview:value=>{trackingReview=value;},
    setPermission:value=>{permission=value;},setServices:value=>{services=value;},setToken:value=>{token=value;},
    setRpcError:value=>{rpcError=value;},setWatchError:value=>{watchError=value;},setWatchPromise:value=>{watchPromise=value;},
    setCachePromise:value=>{cachePromise=value;},setPermissionPromise:value=>{permissionPromise=value;}};
}

function fakeTime(t){t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});}

test('recent active Inside GPS ends a break immediately without another native capture',async()=>{
  const h=harness(),fix=observation(Date.now()-100);h.setActive(asFix(fix));
  await h.timesheets.endTimesheetBreak('review-one',zone);
  assert.equal(h.counts.cached,0);assert.equal(h.counts.watch,0);assert.equal(h.counts.tracking,0);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].args.p_inside_zone,true);
  assert.equal(h.calls[0].args.p_gps_observed_at,new Date(fix.timestamp).toISOString());
});

test('both break actions reuse persisted shift GPS after a cold launch',async()=>{
  const h=harness(),fix=asFix(observation(Date.now()-100));
  h.setContext({version:1,staffId:'staff-one',reviewId:'review-one',projectId:'project-one',
    occurrenceId:null,startedAt:Date.now()-60_000,zone,lastUsableFix:fix});
  await h.timesheets.startTimesheetBreak('review-one',zone);
  await h.timesheets.endTimesheetBreak('review-one',zone);
  assert.equal(h.counts.cached,0);assert.equal(h.counts.watch,0);
  for(const call of h.calls)assert.equal(call.args.p_gps_observed_at,new Date(fix.timestamp).toISOString());
});

test('tracker reuse rejects another review, another worker, stale GPS and corrupt storage',async()=>{
  for(const change of [context=>{context.reviewId='other-review';},context=>{context.staffId='other-worker';},
    context=>{context.lastUsableFix.timestamp=Date.now()-20_001;},context=>{context.version=99;}]){
    const h=harness(),context={version:1,staffId:'staff-one',reviewId:'review-one',projectId:'project-one',
      occurrenceId:null,startedAt:Date.now()-60_000,zone,lastUsableFix:asFix(observation())};
    change(context);h.setContext(context);h.setTrackingReview('other-review');h.setActive(asFix(observation()));
    await h.timesheets.endTimesheetBreak('review-one',zone);
    assert.equal(h.counts.cached,1);assert.equal(h.counts.watch,0);
  }
});

test('a newer persisted Outside observation prevents reusing the older trusted Inside fix',async t=>{
  fakeTime(t);const h=harness(),now=Date.now();
  h.setContext({version:1,staffId:'staff-one',reviewId:'review-one',projectId:'project-one',
    occurrenceId:null,startedAt:now-60_000,zone,lastUsableFix:asFix(observation(now-1000)),
    lastBackgroundObservation:{...asFix(observation(now,7.401)),state:'outside'}});
  h.setCached(observation(now-500));h.setFresh(null);
  const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/outside/);await flush();
  t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;
  assert.equal(h.calls.length,0);assert.equal(h.counts.removed,1);
});

test('both break actions reuse valid OS GPS and send the authenticated GPS RPC contract',async()=>{
  const h=harness(),fix=observation();h.setCached(fix);
  await h.timesheets.startTimesheetBreak('review-one',zone);await h.timesheets.endTimesheetBreak('review-one',zone);
  assert.deepEqual(h.calls.map(call=>call.name),['mobile_start_break_with_gps','mobile_end_break_with_gps']);
  for(const {args} of h.calls)assert.deepEqual(args,{p_token:'private-session',p_review_id:'review-one',
    p_latitude:7.4,p_longitude:80.6,p_gps_accuracy_metres:3,p_gps_observed_at:new Date(fix.timestamp).toISOString(),p_inside_zone:true});
  assert.equal(h.counts.watch,0);assert.equal(h.counts.tracking,0);
});

test('slow iOS GPS can take longer than five seconds and its temporary watcher is removed',async t=>{
  fakeTime(t);const h=harness();h.setCached(null);h.setFresh(null);
  const action=h.timesheets.endTimesheetBreak('review-one',zone);await flush();
  t.mock.timers.tick(6000);await flush();assert.equal(h.calls.length,0);
  h.watchers[0].callback(observation());await action;await flush();
  assert.equal(h.calls.length,1);assert.equal(h.counts.removed,1);assert.equal(h.counts.tracking,0);
});

test('a callback before the subscription promise resolves still removes the late subscription',async()=>{
  const h=harness();h.setCached(null);let release;
  h.setWatchPromise(new Promise(resolve=>{release=resolve;}));
  assert.equal((await h.capture.getBreakGPS()).latitude,7.4);assert.equal(h.counts.removed,0);
  release();await flush();assert.equal(h.counts.removed,1);
});

test('fresh fallback preserves fractional GPS milliseconds in the exact authorized RPC',async()=>{
  const h=harness(),fix=observation(Date.now()-100+.25);h.setCached(null);h.setFresh(fix);
  assert.equal(await h.timesheets.endTimesheetBreak('review-one',zone),h.runtime);
  assert.ok(h.calls[0].args.p_gps_observed_at.endsWith('250Z'));
  await flush();assert.equal(h.counts.removed,1);
});

test('unusable cached GPS falls back; invalid GPS never becomes Inside',async t=>{
  fakeTime(t);
  for(const accuracy of [50.01,80,null,-1,Infinity,NaN]){
    const h=harness();h.setCached(observation(Date.now(),7.4,accuracy));
    assert.equal((await h.capture.getBreakGPS()).latitude,7.4);assert.equal(h.counts.watch,1);
    const poor=harness();poor.setCached(null);poor.setFresh(observation(Date.now(),7.4,accuracy));
    const result=poor.capture.captureBreakLocation('review-one',zone);await flush();
    t.mock.timers.tick(poor.capture.BREAK_START_LOCATION_TIMEOUT_MS);
    assert.equal((await result).status,'unavailable');assert.equal(poor.counts.removed,1);
  }
});

test('cache age, future timestamps, legal coordinates and accuracy limits are validated',async t=>{
  fakeTime(t);
  for(const [age,latitude,accuracy,valid] of [[20_000,7.4,50,true],[20_001,7.4,3,false],
    [-5_000,7.4,3,true],[-5_001,7.4,3,false],[0,91,3,false],[0,0,0,true]]){
    const h=harness();h.setCached(observation(Date.now()-age,latitude,accuracy));h.setFresh(null);
    const capture=h.capture.getBreakGPS();await flush();
    if(!valid)t.mock.timers.tick(h.capture.BREAK_START_LOCATION_TIMEOUT_MS);
    assert.equal((await capture).latitude,valid?latitude:null);
  }
});

test('Start Break records Outside or uncertain honestly, and missing zone remains unavailable',async()=>{
  for(const [latitude,accuracy,workZone,status] of [[7.401,40,zone,'outside'],[7.4,50,zone,'uncertain'],[7.4,3,null,'unavailable']]){
    const h=harness();h.setCached(observation(Date.now(),latitude,accuracy));
    const result=await h.capture.captureBreakLocation('review-one',workZone);assert.equal(result.status,status);
    assert.equal(result.insideZone,status==='outside'?false:null);
  }
});

test('permission or disabled services allow Start Break with null GPS but block End Break',async()=>{
  for(const configure of [h=>h.setPermission(false),h=>h.setServices(false)]){
    const h=harness();configure(h);await h.timesheets.startTimesheetBreak('review-one',zone);
    assert.equal(h.calls[0].args.p_latitude,null);assert.equal(h.calls[0].args.p_inside_zone,null);
    await assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/Location Services/);
    assert.equal(h.calls.length,1);assert.equal(h.counts.watch,0);
  }
});

test('permission and cached-position lookups are covered by the overall action deadlines',async t=>{
  fakeTime(t);
  for(const setup of [h=>h.setCachePromise(new Promise(()=>{})),h=>h.setPermissionPromise(new Promise(()=>{}))]){
    const h=harness();setup(h);const action=h.timesheets.startTimesheetBreak('review-one',zone);await flush();
    t.mock.timers.tick(h.capture.BREAK_START_LOCATION_TIMEOUT_MS);await action;
    assert.equal(h.calls.length,1);assert.equal(h.calls[0].args.p_latitude,null);
    const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/timed out/);await flush();
    t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;
    assert.equal(h.calls.length,1);assert.equal(h.counts.watch,0);
  }
});

test('End Break remains blocked Outside, uncertain, stale or without a configured zone',async t=>{
  fakeTime(t);
  for(const [fix,workZone,pattern] of [[observation(Date.now(),7.401),zone,/outside/],
    [observation(Date.now(),7.4,40),zone,/uncertain/],[observation(Date.now()-30_001),zone,/timed out/],
    [observation(),null,/work zone/],[observation(),{...zone,radiusMetres:0},/work zone/]]){
    const h=harness();h.setCached(null);h.setFresh(fix);
    const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',workZone),pattern);await flush();
    t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;
    assert.equal(h.calls.length,0);assert.equal(h.counts.removed,h.counts.watch);
  }
});

test('a newer tracked Outside fix prevents reusing older cached or watched Inside observations',async t=>{
  fakeTime(t);const h=harness(),now=Date.now();
  h.setActive(asFix(observation(now,7.401)));h.setCached(observation(now-1000));h.setFresh(observation(now-500));
  const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/outside/);await flush();
  t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;
  assert.equal(h.calls.length,0);assert.equal(h.counts.removed,1);
});

test('a newer coarse tracked reading also supersedes an older cached Inside fix',async t=>{
  fakeTime(t);const h=harness(),now=Date.now();
  h.setActive(asFix(observation(now,7.4,80)));h.setCached(observation(now-1000));h.setFresh(null);
  const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone));await flush();
  t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;assert.equal(h.calls.length,0);
});

test('Outside GPS may improve to Inside during the watcher window',async()=>{
  const h=harness();h.setCached(observation(Date.now()-1000,7.401));h.setFresh(observation(Date.now(),7.401));
  const action=h.timesheets.endTimesheetBreak('review-one',zone);await flush();assert.equal(h.calls.length,0);
  h.watchers[0].callback(observation());await action;assert.equal(h.calls.length,1);assert.equal(h.counts.removed,1);
});

test('timeouts remove subscriptions, ignore late callbacks and allow a later retry',async t=>{
  fakeTime(t);const h=harness();h.setCached(null);h.setFresh(null);
  const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/timed out/);await flush();
  t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;
  assert.equal(h.counts.removed,1);h.watchers[0].callback(observation());await flush();assert.equal(h.calls.length,0);
  h.setFresh(observation());await h.timesheets.endTimesheetBreak('review-one',zone);
  assert.equal(h.calls.length,1);assert.equal(h.counts.watch,2);assert.equal(h.counts.removed,2);
});

test('watcher setup and callback errors fail closed, clean up, and allow retry',async()=>{
  const h=harness();h.setCached(null);h.setFresh(null);h.setWatchError(Error('native failed'));
  await assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/native failed/);assert.equal(h.calls.length,0);
  h.setWatchError(null);const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/tracking failed/);
  await flush();h.watchers[1].onError('tracking failed');await rejected;assert.equal(h.counts.removed,1);
  h.setFresh(observation());await h.timesheets.endTimesheetBreak('review-one',zone);assert.equal(h.calls.length,1);
});

test('a timed-out subscription that arrives late is removed without sending a late action',async t=>{
  fakeTime(t);const h=harness();h.setCached(null);h.setFresh(null);let release;
  h.setWatchPromise(new Promise(resolve=>{release=resolve;}));
  const rejected=assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/timed out/);await flush();
  t.mock.timers.tick(h.capture.BREAK_LOCATION_TIMEOUT_MS);await rejected;assert.equal(h.counts.removed,0);
  release();await flush();assert.equal(h.counts.removed,1);assert.equal(h.calls.length,0);
});

test('missing signatures and network failures never replay a break action',async()=>{
  for(const error of [{code:'PGRST202',message:'private-session'},{message:'Network unavailable'}]){
    const h=harness();h.setRpcError(error);
    await assert.rejects(h.timesheets.startTimesheetBreak('review-one',zone));assert.equal(h.calls.length,1);
    if(error.code==='PGRST202')assert.ok(!JSON.stringify(h.logs).includes('private-session'));
  }
});

test('missing mobile session rejects before GPS capture or RPC',async()=>{
  const h=harness();h.setToken(null);
  await assert.rejects(h.timesheets.startTimesheetBreak('review-one',zone),/expired/);
  await assert.rejects(h.timesheets.endTimesheetBreak('review-one',zone),/expired/);
  assert.equal(h.counts.permissions,0);assert.equal(h.calls.length,0);
});

test('saved break presentation uses only persisted coordinates, accuracy and observation time',()=>{
  const {load}=createLoader();const {breakActivityLocationLines}=load('src/utils/breakActivityLocation.ts');
  const {historyActivityRows}=load('src/utils/historyActivity.ts');
  const log={id:'break-one',eventType:'break_start',eventTime:'2026-10-22T10:00:00Z',insideZone:false,
    latitude:-37.8136,longitude:144.9631,gpsAccuracyMetres:8,gpsObservedAt:'2026-10-22T09:59:58.123250Z'};
  const lines=breakActivityLocationLines(log);
  assert.equal(lines[0],'Outside zone');assert.equal(lines[1],'GPS: -37.813600, 144.963100');assert.equal(lines[2],'Accuracy: ±8 m');
  assert.ok(lines[3].startsWith('GPS observed:'));
  assert.deepEqual(historyActivityRows([log])[0].locationLines,lines);
  assert.deepEqual(breakActivityLocationLines({...log,eventType:'zone_exit'}),[]);
  assert.deepEqual(breakActivityLocationLines({eventType:'break_end',insideZone:null,latitude:null,longitude:null}),['Location unavailable']);
  assert.deepEqual(breakActivityLocationLines({eventType:'break_end',insideZone:null,gps_observed_at:null,gps_accuracy_metres:null}),['Location unavailable']);
  const zero=breakActivityLocationLines({...log,latitude:0,longitude:0,gpsAccuracyMetres:0,insideZone:true});
  assert.equal(zero[1],'GPS: 0.000000, 0.000000');assert.equal(zero[2],'Accuracy: ±0 m');
});

test('saved snake_case GPS fields display true, false and uncertain without defaulting to Inside',()=>{
  const {load}=createLoader();const {breakActivityLocationLines}=load('src/utils/breakActivityLocation.ts');
  for(const [inside_zone,label] of [[true,'Inside zone'],[false,'Outside zone'],[null,'Zone uncertain']]){
    const log={eventType:'break_end',latitude:7.4,longitude:80.6,inside_zone,gps_accuracy_metres:8,
      gps_observed_at:'2026-10-22T10:00:00Z'};
    const lines=breakActivityLocationLines(log);assert.equal(lines[0],label);
    assert.equal(lines[1],'GPS: 7.400000, 80.600000');assert.ok(lines[2].endsWith('8 m'));
    assert.ok(lines[3].startsWith('GPS observed:'));
    assert.equal(breakActivityLocationLines({...log,insideZone:null})[0],'Zone uncertain');
  }
});
