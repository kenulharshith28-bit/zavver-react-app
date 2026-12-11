const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const { boundedLocationRequest } = createLoader({
  '../lib/supabase': { supabase: {} }, '../utils/currentUser': {},
}).load('src/services/gpsAuditService.ts');
const flush = () => new Promise(resolve => setImmediate(resolve));
const zone = { latitude:7.4, longitude:80.6, radiusMetres:10, zonePolygon:null };
const fix = (timestamp, latitude=7.4003, accuracy=3) => ({timestamp,coords:{latitude,longitude:80.6,accuracy}});

function harness(storage = new Map()) {
  const sent=[], nativeOptions=[], healthCalls=[];
  let running=false, starts=0, stops=0, offline=false, token='fixture-private-session', permission=true, backgroundPermission=true, precise=true, services=true, closed=false;
  let foregroundCallback=null,foregroundError=null,foregroundStops=0,failOutbox=false,healthListener=null,watchBarrier=null;
  const staff={id:'staff-one'};
  const tasks=new Map();
  let saveBarrier=null,capabilityBarrier=null,refreshBarrier=null,healthBarrier=null,healthFlushError=false;
  const appState={currentState:'active'};
  class ZoneEventError extends Error { constructor(message,retryable=false){super(message);this.retryable=retryable;} }
  const loader=createLoader({
    './locationServiceHealthService':{
      startLocationServiceHealthMonitor:(reviewId,listener)=>{healthCalls.push(['start',reviewId]);healthListener=listener;},
      stopLocationServiceHealthMonitor:async clear=>{healthCalls.push(['stop',clear]);},
      checkLocationServiceHealthFromBackground:async reviewId=>{healthCalls.push(['check',reviewId]);if(healthBarrier)await healthBarrier;},
      flushLocationServiceHealth:async reviewId=>{healthCalls.push(['flush',reviewId]);if(healthFlushError)throw Error('Health activity pending');},
    },
    '@react-native-async-storage/async-storage':{
      getItem:async key=>storage.get(key)??null,
      setItem:async(key,value)=>{if(failOutbox&&key.startsWith('zavver_zone_outbox_v1:'))throw Error('storage full');storage.set(key,value);},
      removeItem:async key=>{storage.delete(key);},
    },
    'react-native':{Platform:{OS:'ios'},AppState:appState},
    'expo-constants':{appOwnership:'standalone'},
    'expo-location':{
      Accuracy:{High:4,Highest:5,BestForNavigation:6},
      ActivityType:{Fitness:3},
      hasServicesEnabledAsync:async()=>services,
      getForegroundPermissionsAsync:async()=>({granted:permission,canAskAgain:false,ios:{accuracy:precise?'full':'reduced'}}),
      getBackgroundPermissionsAsync:async()=>({granted:permission&&backgroundPermission,canAskAgain:false}),
      enableNetworkProviderAsync:async()=>{},
      getCurrentPositionAsync:async()=>fix(Date.now(),7.4),
      watchPositionAsync:async(options,callback,onError)=>{foregroundCallback=callback;foregroundError=onError;if(watchBarrier)await watchBarrier;
        return {remove(){foregroundStops++;if(foregroundCallback===callback)foregroundCallback=null;}};},
      hasStartedLocationUpdatesAsync:async()=>running,
      startLocationUpdatesAsync:async(name,options)=>{running=true;starts++;nativeOptions.push(options);},
      stopLocationUpdatesAsync:async()=>{running=false;stops++;},
    },
    'expo-task-manager':{isTaskDefined:name=>tasks.has(name),defineTask:(name,handler)=>tasks.set(name,handler),getTaskOptionsAsync:async()=>nativeOptions.at(-1)},
    '../lib/supabase':{supabase:{
      rpc:async name=>{
        if(name==='mobile_get_scheduled_job') return {data:{
          project:{id:'project-one',latitude:7.4,longitude:80.6,zone_radius_m:10,zone_polygon:null},
          occurrence:{id:'occurrence-one',is_gps_off:false},isProjectSupervisor:false,
        },error:null};
        if(refreshBarrier)await refreshBarrier;
        return {data:{success:true,data:name==='mobile_start_or_load_timesheet'?data:
          {review:{...data.review,signOutTime:closed?'2026-10-20T10:00:00Z':null},activityLogs:data.activityLogs,breaks:[]}},error:null};
      },
    }},
    '../utils/currentUser':{getCurrentStaff:async()=>staff,getMobileSessionToken:async()=>token},
    './gpsAuditService':{
      ZoneEventError,boundedLocationRequest,supportsZoneEventRetries:async()=>{if(capabilityBarrier)await capabilityBarrier;return true;},
      logZoneTransition:async(reviewId,state,observation)=>{
        const snapshot=JSON.parse(storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
        assert.ok(snapshot.pending.some(item=>item.fix.timestamp===observation.timestamp&&item.attempted),'persist before RPC');
        sent.push({reviewId,state,fix:{...observation}});
        if(saveBarrier)await saveBarrier;
        if(offline)throw new ZoneEventError('Offline',true);
        return true;
      },
    },
  });
  const service=loader.load('src/services/backgroundLocationService.ts');
  const data={staff,review:{id:'review-one',projectId:'project-one',occurrenceId:'occurrence-one',scheduledDate:'2026-10-20',signInTime:new Date(Date.now()-60_000).toISOString(),signOutTime:null},activityLogs:[{eventType:'sign_in',eventTime:new Date(Date.now()-60_000).toISOString(),insideZone:true,note:''}]};
  return {service,data,storage,sent,nativeOptions,tasks,loader,zone,healthCalls,
    counters:()=>({starts,stops,running}),
    setSaveBarrier:value=>{saveBarrier=value;},setCapabilityBarrier:value=>{capabilityBarrier=value;},
    setRefreshBarrier:value=>{refreshBarrier=value;},
    setHealthBarrier:value=>{healthBarrier=value;},setHealthFlushError:value=>{healthFlushError=value;},
    setOffline:value=>{offline=value;},setToken:value=>{token=value;},setPermission:value=>{permission=value;},setPrecise:value=>{precise=value;},setServices:value=>{services=value;},setClosed:value=>{closed=value;},
    setBackgroundPermission:value=>{backgroundPermission=value;},setFailOutbox:value=>{failOutbox=value;},
    emitForeground:async location=>{foregroundCallback?.(location);await flush();},foregroundStops:()=>foregroundStops,
    foregroundCallback:()=>foregroundCallback,
    emitForegroundError:async()=>{foregroundError?.('Location unavailable');await flush();},
    healthReading:async available=>{healthListener?.(available);await flush();},
    setWatchBarrier:value=>{watchBarrier=value;},
    setAppState:value=>{appState.currentState=value;},
    start:async()=>{appState.currentState='active';await service.activateShiftTracking(data,zone);appState.currentState='background';},
  };
}

test('module-scope task registration, durable context and idempotent active-job start',async()=>{
  const h=harness();
  assert.ok(h.tasks.has(h.service.BACKGROUND_LOCATION_TASK));
  await h.start();await h.start();
  assert.equal(h.counters().starts,1);
  const context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.reviewId,'review-one');assert.equal(context.occurrenceId,'occurrence-one');assert.deepEqual(context.zone,zone);
  assert.ok(!JSON.stringify(context).includes('fixture-private-session'));
  assert.equal(h.nativeOptions[0].pausesUpdatesAutomatically,false);
  assert.equal(h.nativeOptions[0].accuracy,5,'request Highest accuracy during active shifts');
  assert.equal(h.service.getTrackingStatus().state,'Active');
  await h.service.stopActiveTracking();
});

test('disabling GPS clears tracking only for the matching review', async () => {
  const h = harness();
  await h.start();

  await h.service.stopTrackingForReview('different-review');
  assert.equal(h.counters().running, true);

  await h.service.stopTrackingForReview(h.data.review.id);
  assert.equal(h.counters().running, false);
  assert.equal(h.service.getTrackingStatus().foregroundTracking, false);
  assert.equal(h.storage.has('zevvers_active_shift_v1'), false);
  assert.deepEqual(h.healthCalls.at(-1), ['stop', true]);

  await h.service.processBackgroundLocations([fix(Date.now())]);
  assert.deepEqual(h.sent, []);
});

test('foreground GPS stays live with native tracking registered without consuming delayed audit transitions',async()=>{
  const h=harness();await h.service.activateShiftTracking(h.data,zone);
  assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  assert.equal(h.counters().running,true);
  const now=Date.now();await h.emitForeground(fix(now,7.4));
  const {liveTrackingObservation}=h.loader.load('src/utils/liveTrackingObservation.ts');
  assert.equal(liveTrackingObservation(h.service.getTrackingStatus()).fix.timestamp,now);
  assert.equal(h.service.getTrackingStatus().lastFixAt,null,'live UI does not overwrite native evidence');
  assert.equal(h.sent.length,0);
  await h.service.processBackgroundLocations([fix(now-2000),fix(now-1000,7.4)]);
  assert.deepEqual(h.sent.map(item=>item.state),['outside','inside']);
  assert.equal(liveTrackingObservation(h.service.getTrackingStatus()).fix.timestamp,now,'a native batch cannot overwrite newer live UI');
  await h.service.stopActiveTracking();
});

test('health polls recover foreground GPS after OFF then ON while the app stays active',async()=>{
  const h=harness();await h.service.activateShiftTracking(h.data,zone);
  const oldCallback=h.foregroundCallback();
  await h.healthReading(false);assert.equal(h.service.getTrackingStatus().foregroundTracking,false);
  assert.equal(h.counters().stops,0,'a switch outage does not tear down the background registration');
  await h.healthReading(true);assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  assert.notEqual(h.foregroundCallback(),oldCallback);
  oldCallback(fix(Date.now()+1));await flush();
  assert.equal(h.service.getTrackingStatus().liveForegroundObservation,null,'ignore the abandoned watcher');
  await h.emitForeground(fix(Date.now(),7.4));
  assert.equal(h.service.getTrackingStatus().liveForegroundObservation.assessment.state,'inside');
  assert.equal(h.counters().starts,1,'recovery reuses native registration');
  await h.service.stopActiveTracking();
});

test('a foreground watcher error immediately checks actual switch/permission and can recover',async()=>{
  const h=harness();await h.service.activateShiftTracking(h.data,zone);
  assert.equal(h.healthCalls.filter(call=>call[0]==='check').length,0);
  await h.emitForegroundError();
  assert.deepEqual(h.healthCalls.filter(call=>call[0]==='check'),[['check','review-one']]);
  assert.equal(h.service.getTrackingStatus().foregroundTracking,false);
  assert.equal(h.counters().running,true);assert.equal(h.sent.length,0,'an error is not itself a zone or switch event');
  await h.healthReading(true);assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  await h.service.stopActiveTracking();
});

test('stalled foreground GPS is restarted by health polling without restarting native tracking',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const h=harness();await h.service.activateShiftTracking(h.data,zone);
  const first=h.foregroundCallback();t.mock.timers.tick(30000);await h.healthReading(true);
  assert.notEqual(h.foregroundCallback(),first);assert.equal(h.foregroundStops(),1);
  const recovered=h.foregroundCallback();await h.emitForeground(fix(Date.now(),7.4));
  await h.healthReading(true);assert.equal(h.foregroundCallback(),recovered);
  assert.equal(h.counters().starts,1);await h.service.stopActiveTracking();
});

test('a timed-out foreground watcher cannot leak or replace its recovered subscription',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const h=harness();let release;h.setWatchBarrier(new Promise(resolve=>{release=resolve;}));
  const starting=h.service.activateShiftTracking(h.data,zone);await flush();
  const late=h.foregroundCallback();t.mock.timers.tick(8000);await starting;
  assert.equal(h.service.getTrackingStatus().foregroundTracking,false);
  h.setWatchBarrier(null);await h.healthReading(true);const recovered=h.foregroundCallback();
  assert.notEqual(recovered,late);assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  release();await flush();assert.equal(h.foregroundStops(),1);assert.equal(h.foregroundCallback(),recovered);
  late(fix(Date.now()+1));await flush();assert.equal(h.service.getTrackingStatus().liveForegroundObservation,null);
  await h.service.stopActiveTracking();
});

test('headless native delivery sorts real fixes, deduplicates, and skips uncertain/pre-shift observations',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({data:{locations:[fix(now-5,7.4),fix(now-10),fix(now-10),fix(now-120_000),fix(now-3,7.4,30),fix(now-2,7.40009)]}});
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  assert.deepEqual(h.sent.map(event=>event.fix.timestamp),[now-10,now-5]);
  assert.equal(JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one')).pending.length,0);
  await h.service.stopActiveTracking();
});

test('delayed native exit and return survive screen absence and a cold task launch',async()=>{
  const initial=harness();
  initial.data.review.signInTime=new Date(Date.now()-20*60_000).toISOString();
  await initial.start();
  const cold=harness(initial.storage);
  const now=Date.now(),exitAt=now-10*60_000,returnAt=now-5*60_000;
  await cold.tasks.get(cold.service.BACKGROUND_LOCATION_TASK)({data:{locations:[fix(returnAt,7.4),fix(exitAt),fix(exitAt)]}});
  assert.deepEqual(cold.sent.map(event=>event.state),['outside','inside']);
  assert.deepEqual(cold.sent.map(event=>event.fix.timestamp),[exitAt,returnAt]);
  await cold.service.processBackgroundLocations([fix(exitAt),fix(returnAt,7.4),fix(now+60_000)]);
  assert.equal(cold.sent.length,2,'replayed and future observations must not add events');
  const gps=cold.loader.load('src/services/gpsService.ts');
  assert.equal(gps.assessWorkZone(zone,{latitude:7.4,longitude:80.6,accuracyMetres:3,timestamp:returnAt}).state,'unavailable','live sign-in/out must still require fresh GPS');
  await cold.service.stopActiveTracking();await initial.service.stopActiveTracking();
});

test('restore starts native collection before waiting for the server',async()=>{
  const initial=harness();await initial.start();
  const cold=harness(initial.storage);let releaseRefresh;
  cold.setRefreshBarrier(new Promise(resolve=>{releaseRefresh=resolve;}));
  const restoring=cold.service.restoreActiveTracking();
  await flush();
  try { assert.equal(cold.counters().running,true,'a slow/offline server must not postpone GPS registration'); }
  finally { releaseRefresh();await restoring;await cold.service.stopActiveTracking();await initial.service.stopActiveTracking(); }
});

test('delayed offline exit/return retain times, diagnostics and ordered replay after restart',async()=>{
  const h=harness();h.data.review.signInTime=new Date(Date.now()-20*60_000).toISOString();
  await h.start();h.setOffline(true);
  const now=Date.now(),exitAt=now-10*60_000+.25,returnAt=now-5*60_000+.75;
  await h.service.processBackgroundLocations([fix(exitAt),fix(returnAt,7.4)]);
  const outbox=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.deepEqual(outbox.pending.map(event=>event.state),['outside','inside']);
  assert.equal(h.service.getTrackingStatus().pendingEvents,2);
  const reopened=harness(h.storage);await reopened.service.restoreActiveTracking();
  assert.deepEqual(reopened.sent.map(event=>event.fix.timestamp),[exitAt,returnAt]);
  const status=reopened.service.getTrackingStatus();
  assert.equal(status.lastFixAt,returnAt);assert.equal(status.lastZoneState,'inside');assert.equal(status.lastAccuracyMetres,3);
  assert.equal(status.nativeTaskRunning,true);assert.equal(status.backgroundPermission,'granted');
  assert.equal(status.pendingEvents,0);assert.ok(status.lastSyncedAt>=now);
  const synced=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(synced.lastSyncedAt,status.lastSyncedAt);
  await reopened.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('resuming an existing native registration upgrades its old accuracy setting',async()=>{
  const h=harness();await h.start();
  h.nativeOptions[0].accuracy=6;
  await h.start();
  assert.equal(h.counters().starts,2);
  assert.equal(h.nativeOptions.at(-1).accuracy,5);
  await h.service.stopActiveTracking();
});

test('offline event persists and replays with the exact fractional time after process restart',async()=>{
  const h=harness();await h.start();h.setOffline(true);
  const timestamp=Date.now()-100+.834;
  await h.service.processBackgroundLocations([fix(timestamp)]);
  assert.equal(h.service.getTrackingStatus().state,'Sync Pending');
  const stored=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(stored.pending[0].fix.timestamp,timestamp);
  assert.equal(stored.pending[0].attempted,true);
  const reopened=harness(h.storage);
  await reopened.service.restoreActiveTracking();
  assert.equal(reopened.sent.length,1);assert.equal(reopened.sent[0].fix.timestamp,timestamp);
  assert.equal(reopened.service.getTrackingStatus().state,'Active');
  await reopened.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('foreground and background share the same queue, without duplicate writes',async()=>{
  const h=harness();await h.start();const timestamp=Date.now()-100;
  const {getSharedZoneQueue}=h.loader.load('src/services/zoneEventStore.ts');
  const entry=await getSharedZoneQueue('staff-one','review-one');
  await Promise.all([entry.queue.observe('outside',{latitude:7.4003,longitude:80.6,accuracyMetres:3,timestamp}),h.service.processBackgroundLocations([fix(timestamp)])]);
  await entry.queue.flush();assert.equal(h.sent.length,1);
  await h.service.stopActiveTracking();
});

test('permission denial, reduced precision, disabled services and invalid zone are visible',async()=>{
  for(const configure of [h=>h.setPermission(false),h=>h.setPrecise(false),h=>h.setServices(false)]){
    const h=harness();configure(h);await h.start();
    assert.equal(h.counters().starts,0);
    assert.ok(['Permission Required','Location Unavailable'].includes(h.service.getTrackingStatus().state));
    assert.ok(h.storage.has('zevvers_active_shift_v1'));
    await h.service.stopActiveTracking();
  }
  const h=harness();await h.service.activateShiftTracking(h.data,null);
  assert.equal(h.service.getTrackingStatus().state,'Location Unavailable');assert.equal(h.counters().starts,0);
  await h.service.stopActiveTracking();
});

test('failed completion keeps tracking; successful sign-out clears context and ignores late callbacks',async()=>{
  const h=harness();await h.start();
  await assert.rejects(h.service.finishTrackedShift('review-one',async()=>{throw Error('network');}),/network/);
  assert.equal(h.counters().running,true);assert.ok(h.storage.has('zevvers_active_shift_v1'));
  const result=await h.service.finishTrackedShift('review-one',async()=>({success:true}));
  assert.equal(result.success,true);assert.equal(h.counters().running,false);assert.ok(!h.storage.has('zevvers_active_shift_v1'));
  await h.service.processBackgroundLocations([fix(Date.now())]);assert.equal(h.sent.length,0);
});

test('pending offline transitions block sign-out until durable events are acknowledged',async()=>{
  const h=harness();await h.start();h.setOffline(true);
  await h.service.processBackgroundLocations([fix(Date.now()-50)]);
  let finished=false;
  await assert.rejects(h.service.finishTrackedShift('review-one',async()=>{finished=true;}),/waiting to sync/);
  assert.equal(finished,false);assert.equal(h.counters().running,true);
  h.setOffline(false);await h.service.finishTrackedShift('review-one',async()=>{finished=true;});assert.equal(finished,true);
});

test('expired session and explicit stop prevent further collection; completed review does not restart',async()=>{
  const h=harness();await h.start();h.setToken(null);
  await h.service.processBackgroundLocations([fix(Date.now()-50)]);
  assert.equal(h.counters().running,false);assert.ok(!h.storage.has('zevvers_active_shift_v1'));assert.equal(h.sent.length,0);
  h.setToken('restored');await h.start();h.setClosed(true);await h.service.restoreActiveTracking();
  assert.equal(h.counters().running,false);assert.equal(h.service.getTrackingStatus().state,'Stopped');
});

test('polygon zone honours holes, accuracy envelopes, and the same background queue',async()=>{
  const h=harness();
  const polygon={type:'Polygon',coordinates:[[[80.59,7.39],[80.61,7.39],[80.61,7.41],[80.59,7.41],[80.59,7.39]],[[80.599,7.399],[80.601,7.399],[80.601,7.401],[80.599,7.401],[80.599,7.399]]]};
  const gps=h.loader.load('src/services/gpsService.ts');const polygonZone={...zone,zonePolygon:polygon};const time=Date.now();
  assert.equal(gps.assessWorkZone(polygonZone,{latitude:7.4,longitude:80.6,accuracyMetres:3,timestamp:time}).state,'outside');
  assert.equal(gps.assessWorkZone(polygonZone,{latitude:7.4,longitude:80.599,accuracyMetres:3,timestamp:time}).state,'uncertain');
  await h.service.activateShiftTracking(h.data,polygonZone);
  await h.service.processBackgroundLocations([fix(Date.now()-1,7.4)]);assert.equal(h.sent[0].state,'outside');
  await h.service.stopActiveTracking();
});

test('a persisted session expiry clears session data and notifies lifecycle subscribers',async()=>{
  const storage=new Map();let changes=0;
  const {load}=createLoader({'@react-native-async-storage/async-storage':{
    getItem:async key=>storage.get(key)??null,setItem:async(key,value)=>{storage.set(key,value);},removeItem:async key=>{storage.delete(key);},
  }});
  const session=load('src/utils/currentUser.ts');session.subscribeMobileSession(()=>changes++);
  await session.saveMobileSession('not-logged',{id:'staff-one',username:'staff'},new Date(Date.now()-1000).toISOString());
  assert.equal(await session.getMobileSessionToken(),null);assert.equal(await session.getCurrentStaff(),null);assert.equal(changes,2);
  await flush();
});


test('cold native task stores every transition before waiting for a slow capability request',async()=>{
  const initial=harness();await initial.start();
  const cold=harness(initial.storage);let resolveCapability;
  cold.setCapabilityBarrier(new Promise(resolve=>{resolveCapability=resolve;}));
  const timestamp=Date.now()-100;
  const task=cold.service.processBackgroundLocations([fix(timestamp)]);
  await flush();
  const persisted=JSON.parse(cold.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(persisted.pending[0].fix.timestamp,timestamp);
  assert.equal(cold.sent.length,0);
  resolveCapability();await task;assert.equal(cold.sent.length,1);
  await cold.service.stopActiveTracking();await initial.service.stopActiveTracking();
});

test('logout stops native collection promptly while a queued RPC acknowledgement is still pending',async()=>{
  const h=harness();await h.start();let releaseSave;
  h.setSaveBarrier(new Promise(resolve=>{releaseSave=resolve;}));
  const observation=h.service.processBackgroundLocations([fix(Date.now()-100)]);
  await flush();assert.equal(h.sent.length,1);
  const stopped=h.service.stopActiveTracking();await flush();
  assert.equal(h.counters().running,false,'network latency must not keep native GPS running after logout');
  releaseSave();await observation;await stopped;
  assert.ok(!h.storage.has('zevvers_active_shift_v1'));
  await h.service.processBackgroundLocations([fix(Date.now())]);assert.equal(h.sent.length,1);
});

test('new sessions wait for foreground; existing registrations continue in background without reconfiguration',async()=>{
  const h=harness();h.setAppState('background');
  await h.service.activateShiftTracking(h.data,zone);
  assert.equal(h.counters().starts,0);
  assert.ok(h.storage.has('zevvers_active_shift_v1'),'retain the shift for foreground recovery');
  assert.match(h.service.getTrackingStatus().message,/Open Zevvers/);
  h.setAppState('active');await h.service.restoreActiveTracking();
  assert.equal(h.counters().starts,1);
  assert.equal(h.nativeOptions[0].activityType,3);
  assert.equal(h.nativeOptions[0].distanceInterval,5);
  assert.equal(h.nativeOptions[0].pausesUpdatesAutomatically,false);
  h.nativeOptions[0].activityType=1;h.setAppState('background');
  await h.service.restoreActiveTracking();
  assert.equal(h.counters().starts,1,'do not replace an active session in background');
  assert.equal(h.counters().running,true);
  h.setAppState('active');await h.service.restoreActiveTracking();
  assert.equal(h.counters().starts,2,'apply the walking hint after foregrounding');
  await h.service.stopActiveTracking();
});

test('native callback receipt persists separately from delayed GPS time and cannot make old GPS fresh',async()=>{
  const h=harness();h.data.review.signInTime=new Date(Date.now()-20*60_000).toISOString();
  await h.start();const observedAt=Date.now()-5*60_000, before=Date.now();
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({data:{locations:[fix(observedAt)]},executionInfo:{appState:'background'}});
  const context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.lastBackgroundObservation.timestamp,observedAt);
  assert.ok(context.lastNativeCallback.receivedAt>=before);
  assert.equal(context.lastNativeCallback.appState,'background');
  assert.equal(context.lastNativeCallback.locationCount,1);
  assert.equal(context.lastNativeCallback.errorCode,null);
  const freshness=h.loader.load('src/utils/gpsFreshness.ts');
  assert.equal(freshness.getGPSFreshness(observedAt,context.startedAt,Date.now()),'stale');
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();
  assert.deepEqual(cold.service.getTrackingStatus().lastNativeCallback,context.lastNativeCallback);
  assert.equal(cold.service.getTrackingStatus().lastFixAt,observedAt);
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('empty/error native callbacks persist diagnostics without fabricating a position or transition',async()=>{
  const h=harness();await h.start();
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({data:{locations:[]},executionInfo:{appState:'background'}});
  assert.equal(h.service.getTrackingStatus().lastFixAt,null);
  assert.equal(h.service.getTrackingStatus().lastNativeCallback.locationCount,0);
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({error:{code:1,message:'private native detail'},executionInfo:{appState:'background'}});
  const saved=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(saved.lastNativeCallback.errorCode,'1');
  assert.equal(h.service.getTrackingStatus().state,'Location Unavailable');
  assert.ok(!JSON.stringify(saved).includes('private native detail'));
  assert.equal(h.sent.length,0);
  await h.service.stopActiveTracking();
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({data:{locations:[fix(Date.now())]}});
  assert.ok(!h.storage.has('zevvers_active_shift_v1'));
  assert.equal(h.service.getTrackingStatus().lastNativeCallback,null);
});

test('uncertain accuracy and a teleport preserve confirmed state and the usable baseline across cold launches',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-4000,7.4)]);
  const cold=harness(h.storage);
  await cold.service.processBackgroundLocations([fix(now-3000,7.41)]);
  assert.equal(cold.sent.length,0,'a kilometre jump in one second is not a confirmed exit');
  assert.equal(cold.service.getTrackingStatus().lastZoneState,'uncertain');
  let context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.lastUsableFix.timestamp,now-4000,'rejected jump cannot poison the baseline');
  await cold.service.processBackgroundLocations([fix(now-2000,7.4003),fix(now-1000,7.4,50)]);
  assert.deepEqual(cold.sent.map(event=>event.state),['outside'],'retain a real nearby exit');
  assert.equal(cold.service.getTrackingStatus().lastZoneState,'uncertain');
  assert.equal(cold.service.getTrackingStatus().lastAccuracyMetres,50);
  assert.equal(cold.service.getTrackingStatus().lastConfirmedZoneState,'outside');
  const reopened=harness(h.storage);await reopened.service.restoreActiveTracking();
  assert.equal(reopened.service.getTrackingStatus().lastZoneState,'uncertain');
  assert.equal(reopened.service.getTrackingStatus().lastConfirmedZoneState,'outside');
  await reopened.service.processBackgroundLocations([fix(now-500,7.4)]);
  assert.deepEqual(reopened.sent.map(event=>event.state),['inside'],'return recovers without averaging across the crossing');
  context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.lastUsableFix.timestamp,now-500);
  await reopened.service.stopActiveTracking();await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('bad GPS clocks withdraw a current Inside assessment without inventing observation times or events',async()=>{
  for(const timestamp of [Date.now()+60_000,NaN,0]) {
    const h=harness();await h.start();const realTime=Date.now()-1000;
    await h.service.processBackgroundLocations([fix(realTime,7.4)]);
    await h.service.processBackgroundLocations([fix(timestamp)]);
    assert.equal(h.service.getTrackingStatus().lastZoneState,'unavailable');
    assert.equal(h.service.getTrackingStatus().lastFixAt,realTime);
    assert.equal(h.sent.length,0);
    const reopened=harness(h.storage);await reopened.service.restoreActiveTracking();
    assert.equal(reopened.service.getTrackingStatus().lastZoneState,'unavailable');
    assert.equal(reopened.service.getTrackingStatus().lastConfirmedZoneState,'inside');
    await reopened.service.stopActiveTracking();await h.service.stopActiveTracking();
  }
});

test('75m outside-only policy survives offline native delivery and cold replay without duplicates',async()=>{
  const h=harness();await h.start();h.setOffline(true);
  const now=Date.now(),timestamp=now-2000;
  await h.service.processBackgroundLocations([fix(timestamp,7.401,40),fix(timestamp,7.401,40)]);
  let saved=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(saved.pending.length,1);assert.equal(saved.pending[0].fix.accuracyMetres,40);
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();
  assert.equal(cold.sent.length,1);assert.equal(cold.sent[0].fix.timestamp,timestamp);
  await cold.service.processBackgroundLocations([
    fix(now-1500,7.401,40),fix(now-1000,7.4,40),fix(now-500,7.4,3),
  ]);
  assert.deepEqual(cold.sent.map(event=>event.state),['outside','inside']);
  saved=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(saved.pending.length,0);
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('a slow upload cannot postpone durable recording of later native callbacks',async()=>{
  const h=harness();await h.start();let releaseSave;
  h.setSaveBarrier(new Promise(resolve=>{releaseSave=resolve;}));
  const now=Date.now(),first=h.service.processBackgroundLocations([fix(now-2000)]);
  await flush();assert.equal(h.sent.length,1);
  const second=h.service.processBackgroundLocations([fix(now-1000,7.4)]);
  await flush();
  try {
    const saved=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
    assert.deepEqual(saved.pending.map(event=>event.state),['outside','inside']);
    assert.equal(h.service.getTrackingStatus().lastConfirmedZoneState,'inside','an unacknowledged real return remains confirmed locally');
    assert.equal(JSON.parse(h.storage.get('zevvers_active_shift_v1')).lastBackgroundObservation.timestamp,now-1000);
  } finally { releaseSave();await Promise.all([first,second]);await h.service.stopActiveTracking(); }
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
});

test('slow server restore does not postpone recording and uploading a real callback',async()=>{
  const initial=harness();await initial.start();const cold=harness(initial.storage);let release;
  cold.setRefreshBarrier(new Promise(resolve=>{release=resolve;}));
  const restoring=cold.service.restoreActiveTracking();await flush();
  try {
    await cold.service.processBackgroundLocations([fix(Date.now()-100)]);
    assert.equal(cold.sent.length,1);
    assert.equal(cold.service.getTrackingStatus().lastSyncStatus,'Synced');
  } finally { release();await restoring;await cold.service.stopActiveTracking();await initial.service.stopActiveTracking(); }
});

test('uncertainty preserves confirmed state and a trip without observations invents no movements',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-5000,7.4),fix(now-4000,7.40006,5),fix(now-3000)]);
  assert.deepEqual(h.sent.map(event=>event.state),['outside']);
  await h.service.processBackgroundLocations([fix(now-2000,7.40006,5),fix(now-1000,7.4)]);
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  await h.service.processBackgroundLocations([]);
  await h.service.processBackgroundLocations([fix(now-500,7.4)]);
  assert.equal(h.sent.length,2,'no samples during an unobserved trip cannot create an exit/return');
  await h.service.stopActiveTracking();
});

test('unknown baseline survives restart without fabricating a first zone event',async()=>{
  const h=harness();h.data.activityLogs=[];await h.start();
  await h.service.processBackgroundLocations([fix(Date.now()-1000)]);
  assert.equal(h.sent.length,0);
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();
  await cold.service.processBackgroundLocations([fix(Date.now()-500,7.4)]);
  assert.deepEqual(cold.sent.map(event=>event.state),['inside']);
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('failed outbox storage rejects the callback without checkpointing an unsaved observation',async()=>{
  const h=harness();await h.start();h.setFailOutbox(true);const timestamp=Date.now()-100;
  await assert.rejects(h.service.processBackgroundLocations([fix(timestamp)]),/storage full/);
  assert.equal(h.sent.length,0);
  const context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.lastBackgroundObservation,undefined);
  h.setFailOutbox(false);await h.service.retryPendingLocationEvents();
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].fix.timestamp,timestamp);
  await h.service.stopActiveTracking();
});

test('foreground fallback records through the service without a Timesheet and yields to native tracking',async()=>{
  const h=harness();h.setBackgroundPermission(false);
  await h.service.activateShiftTracking(h.data,zone);
  assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  assert.equal(h.counters().running,false);
  const late=h.foregroundCallback(),now=Date.now();
  await h.emitForeground(fix(now-2000));await h.emitForeground(fix(now-1000,7.4));
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  assert.ok(h.service.getTrackingStatus().lastForegroundCallbackAt>=now);
  assert.equal(h.service.getTrackingStatus().lastNativeCallback,null,'a foreground watch must not fabricate native callback evidence');
  h.service.pauseForegroundTracking();h.setAppState('background');late(fix(now-500));await flush();
  assert.equal(h.sent.length,2);assert.equal(h.service.getTrackingStatus().foregroundTracking,false);
  h.setAppState('active');h.setBackgroundPermission(true);await h.service.restoreActiveTracking();
  late(fix(Date.now()));await flush();assert.equal(h.sent.length,2);
  assert.equal(h.counters().running,true);assert.equal(h.service.getTrackingStatus().foregroundTracking,true);
  await h.service.stopActiveTracking();
});

test('diagnostics persist observation distance, valid time and sync outcome across cold launch',async()=>{
  const h=harness();await h.start();const timestamp=Date.now()-100;
  await h.service.processBackgroundLocations([fix(timestamp,7.401,40)]);
  let status=h.service.getTrackingStatus();
  assert.equal(status.lastValidFixAt,timestamp);assert.ok(status.lastDistanceMetres>110&&status.lastDistanceMetres<112);
  assert.equal(status.lastSyncStatus,'Synced');assert.equal(status.lastSyncError,null);
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();status=cold.service.getTrackingStatus();
  assert.equal(status.lastValidFixAt,timestamp);assert.equal(status.lastLocation.latitude,7.401);
  assert.ok(status.lastDistanceMetres>110);
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('a stale restore reply cannot stop a new activation after logout, even for the same review',async()=>{
  const h=harness();await h.start();let release;
  h.setRefreshBarrier(new Promise(resolve=>{release=resolve;}));
  const restoring=h.service.restoreActiveTracking();await flush();
  await h.service.stopActiveTracking();h.setAppState('active');await h.service.activateShiftTracking(h.data,zone);
  h.setClosed(true);release();await restoring;
  assert.equal(h.counters().running,true);
  assert.ok(h.storage.has('zevvers_active_shift_v1'));
  await h.service.stopActiveTracking();
});

test('late native samples after foreground fallback cannot replace a newer observed zone',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-5000)]);
  h.setBackgroundPermission(false);h.setAppState('active');await h.service.restoreActiveTracking();
  await h.emitForeground(fix(now-1000,7.4));
  h.setBackgroundPermission(true);await h.service.restoreActiveTracking();
  await h.service.processBackgroundLocations([fix(now-4000)]);
  assert.equal(h.service.getTrackingStatus().lastFixAt,now-1000);
  assert.equal(h.service.getTrackingStatus().lastZoneState,'inside');
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  await h.service.stopActiveTracking();
});

test('callback receipt time stays distinct from shift observation time under server clock skew',async()=>{
  const h=harness();h.setBackgroundPermission(false);
  h.data.review.signInTime=new Date(Date.now()+5000).toISOString();
  await h.service.activateShiftTracking(h.data,zone);
  await h.emitForeground(fix(Date.now(),7.4));
  const {readTrackingContext}=h.loader.load('src/services/activeTrackingContext.ts');
  const raw=h.storage.get('zevvers_active_shift_v1');
  assert.doesNotThrow(()=>readTrackingContext(raw));
  assert.equal(h.sent.length,0,'pre-shift GPS must still be ignored');
  const context=JSON.parse(raw);context.lastValidFixAt=context.startedAt-1;
  assert.throws(()=>readTrackingContext(JSON.stringify(context)),/invalid/,'valid GPS observation time must belong to the shift');
  await h.service.stopActiveTracking();
});

test('real start GPS establishes a durable Inside baseline when the sign-in log is unknown',async()=>{
  const h=harness();h.data.activityLogs[0].insideZone=null;
  const timesheets=h.loader.load('src/services/timesheetService.ts');
  await timesheets.startOrLoadTimesheet('project-one','occurrence-one');
  let saved=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(saved.confirmed,true,'use the verified start GPS even before movement');
  assert.equal(saved.pending.length,0);assert.equal(h.sent.length,0,'sign-in is not a zone entry');
  assert.equal(h.service.getTrackingStatus().lastFixAt,null,'a start fix must not fabricate a native callback');
  const cold=harness(h.storage);
  await cold.service.processBackgroundLocations([fix(Date.now()-1)]);
  assert.deepEqual(cold.sent.map(event=>event.state),['outside'],'the first actual departure is not swallowed as a baseline');
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('coarse plausible movement advances the baseline while a later teleport cannot advance valid time',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-4000,7.401,40),fix(now-3000,7.4011,75)]);
  const cold=harness(h.storage);
  await cold.service.processBackgroundLocations([fix(now-2000,7.411,40)]);
  const context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.equal(context.lastUsableFix.timestamp,now-3000,'75m movement baselines survive a cold task');
  assert.equal(context.lastValidFixAt,now-3000,'compare against the previous fix throughout the callback');
  assert.equal(context.lastBackgroundObservation.state,'uncertain');
  assert.match(context.lastRejectedReading.reason,/jumped/);
  assert.equal(cold.sent.length,0);
  await cold.service.processBackgroundLocations([fix(now-1000,7.4012,40)]);
  assert.equal(cold.service.getTrackingStatus().lastValidFixAt,now-1000,'recover from the retained coarse baseline');
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('repeated and older observations leave baseline and confirmed zone unchanged and record a rejection',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-2000)]);
  await h.service.processBackgroundLocations([fix(now-2000,7.4),fix(now-3000,7.4)]);
  const context=JSON.parse(h.storage.get('zevvers_active_shift_v1'));
  assert.match(context.lastRejectedReading.reason,/Repeated or out-of-order/);
  assert.equal(context.lastBackgroundObservation.timestamp,now-2000);
  assert.equal(context.lastUsableFix.timestamp,now-2000);
  assert.equal(h.service.getTrackingStatus().lastConfirmedZoneState,'outside');
  assert.deepEqual(h.sent.map(event=>event.state),['outside']);
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();
  assert.deepEqual(cold.service.getTrackingStatus().lastRejectedReading,context.lastRejectedReading);
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('newer uncertain diagnostics do not consume a delayed native transition watermark',async()=>{
  const h=harness();await h.start();const now=Date.now();
  await h.service.processBackgroundLocations([fix(now-4000,7.4),fix(now-1000,7.4,90)]);
  await h.service.processBackgroundLocations([fix(now-3000),fix(now-2000,7.4)]);
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  assert.equal(h.service.getTrackingStatus().lastFixAt,now-1000,'keep the newer diagnostic observation');
  assert.equal(h.service.getTrackingStatus().lastZoneState,'uncertain');
  await h.service.stopActiveTracking();
});

test('native start and stop checkpoints survive cleanup, repeated activation and a cold launch',async()=>{
  const h=harness();await h.start();const startedAt=h.service.getTrackingStatus().nativeTaskStartedAt;
  assert.ok(startedAt>0);await h.start();
  assert.equal(h.service.getTrackingStatus().nativeTaskStartedAt,startedAt,'an existing registration is not another start');
  await h.service.stopActiveTracking();
  const stoppedAt=h.service.getTrackingStatus().nativeTaskStoppedAt;
  assert.ok(stoppedAt>=startedAt);assert.equal(h.storage.has('zevvers_active_shift_v1'),false);
  const cold=harness(h.storage);await cold.service.restoreActiveTracking();
  assert.equal(cold.service.getTrackingStatus().nativeTaskStartedAt,startedAt);
  assert.equal(cold.service.getTrackingStatus().nativeTaskStoppedAt,stoppedAt);
  assert.equal(cold.counters().starts,0,'diagnostic restoration cannot create a shift');
});

test('failed Supabase outcome and pending events are durable before an offline cold retry',async()=>{
  const h=harness();await h.start();h.setOffline(true);const timestamp=Date.now()-100;
  await h.service.processBackgroundLocations([fix(timestamp)]);
  let snapshot=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(snapshot.lastUpload.outcome,'failure');assert.ok(snapshot.lastUpload.completedAt>=snapshot.lastUpload.attemptedAt);
  const cold=harness(h.storage);cold.setOffline(true);let release;
  cold.setCapabilityBarrier(new Promise(resolve=>{release=resolve;}));
  const restore=cold.service.restoreActiveTracking();await flush();
  try {
    assert.equal(cold.service.getTrackingStatus().lastUpload.outcome,'failure','read the saved failure before network recovery');
    assert.equal(cold.service.getTrackingStatus().pendingEvents,1);
    assert.match(cold.service.getTrackingStatus().lastSyncError,/acknowledge/);
  } finally {release();await restore;}
  cold.setOffline(false);await cold.service.retryPendingLocationEvents();
  snapshot=JSON.parse(h.storage.get('zavver_zone_outbox_v1:staff-one:review-one'));
  assert.equal(snapshot.lastUpload.outcome,'success');assert.equal(snapshot.pending.length,0);
  assert.ok(cold.sent.every(event=>event.fix.timestamp===timestamp),'retry the original observation');
  assert.ok(!JSON.stringify(snapshot).includes('fixture-private-session'));
  await cold.service.stopActiveTracking();await h.service.stopActiveTracking();
});

test('root lock/background effects and screen unmount keep native collection alive for exit and return',async()=>{
  const h=harness();await h.start();h.setAppState('active');
  let cleanup,onAppState;
  const restores=[];
  const root=createLoader({
    react:{useEffect:fn=>{cleanup=fn();}},
    'expo-router':{Stack:()=>null},'expo-status-bar':{StatusBar:()=>null},
    'expo-network':{addNetworkStateListener:()=>({remove(){}})},
    '../src/hooks/useBackendTrackingDiagnostics':{useBackendTrackingDiagnostics(){}},
    'react-native':{AppState:{currentState:'active',addEventListener:(_name,fn)=>{onAppState=fn;return{remove(){}};}}},
    '../utils/currentUser':{getMobileSessionToken:async()=>true,subscribeMobileSession:()=>()=>{}},
    '../src/services/backgroundLocationService':{...h.service,restoreActiveTracking:()=>{const result=h.service.restoreActiveTracking();restores.push(result);return result;}},
  }).load('app/_layout.tsx');
  root.default();await flush();await Promise.all(restores);
  const remove=h.service.subscribeTrackingStatus(()=>{});remove();
  const {getSharedZoneQueue}=h.loader.load('src/services/zoneEventStore.ts');
  const entry=await getSharedZoneQueue('staff-one','review-one');
  // The screen hook removes its listener and only detaches unretained queues.
  entry.listeners.clear();if(!entry.retained)entry.queue.detach();
  for(const state of ['inactive','background']){h.setAppState(state);onAppState(state);}
  cleanup();
  assert.equal(h.counters().stops,0);assert.equal(h.counters().running,true);
  const now=Date.now();
  await h.tasks.get(h.service.BACKGROUND_LOCATION_TASK)({data:{locations:[fix(now-2000),fix(now-1000,7.4)]},executionInfo:{appState:'background'}});
  assert.deepEqual(h.sent.map(event=>event.state),['outside','inside']);
  assert.equal(h.counters().running,true);
  await h.service.stopActiveTracking();
});

test('active shifts own the health monitor and native tasks await their one-shot check',async()=>{
  const h=harness();await h.start();
  assert.ok(h.healthCalls.some(call=>call[0]==='start'&&call[1]==='review-one'));
  let release,completed=false;
  h.setHealthBarrier(new Promise(resolve=>{release=resolve;}));
  const pending=h.service.processBackgroundLocations([], 'location-unavailable').then(()=>{completed=true;});
  await flush();
  assert.ok(h.healthCalls.some(call=>call[0]==='check'&&call[1]==='review-one'));
  assert.equal(completed,false,'TaskManager must not finish before the one-shot check');
  release();await pending;
  assert.equal(completed,true);
  h.setHealthBarrier(null);await h.service.restoreActiveTracking();
  assert.ok(h.healthCalls.filter(call=>call[0]==='start').length>=2);
  await h.service.stopActiveTracking();
  assert.ok(h.healthCalls.some(call=>call[0]==='stop'&&call[1]===true));
});

test('completion retains an active shift when confirmed health activity cannot sync',async()=>{
  const h=harness();await h.start();h.setHealthFlushError(true);let finished=false;
  await assert.rejects(h.service.finishTrackedShift('review-one',async()=>{finished=true;}),/Health activity pending/);
  assert.equal(finished,false);assert.ok(h.storage.has('zevvers_active_shift_v1'));assert.equal(h.counters().running,true);
  h.setHealthFlushError(false);await h.service.finishTrackedShift('review-one',async()=>{finished=true;});
  assert.equal(finished,true);assert.equal(h.storage.has('zevvers_active_shift_v1'),false);
  assert.ok(h.healthCalls.some(call=>call[0]==='flush'&&call[1]==='review-one'));
});
