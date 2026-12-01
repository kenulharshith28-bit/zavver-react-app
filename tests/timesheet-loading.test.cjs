const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => {resolve=done;}); return {promise,resolve}; };
const zone = {latitude:7.4,longitude:80.6,radiusMetres:10,zonePolygon:null};
const scheduledJobForZone = (workZone, isGpsOff = false) => ({
  project: {id:'project-one', name:'Project', latitude:workZone?.latitude, longitude:workZone?.longitude,
    zone_radius_m:workZone?.radiusMetres, zone_polygon:workZone?.zonePolygon ?? null},
  occurrence: {id:'occurrence-one', occurrence_date:'2026-10-22', is_gps_off:isGpsOff},
  isProjectSupervisor:false,
});

function harness() {
  const calls=[],tracking=[],stoppedTracking=[];
  let token='fixture-private-token',zoneBarrier=null,rpcBarrier=null,positionRequests=0,zoneRequests=0,tokenRequests=0;
  let latitude=7.4,accuracy=3,confirmError=null;
  let isGpsOff=false, workZone=zone, locationChecks=0, hasLocation=true;
  let legacyCandidates=[{id:'occurrence-one'}],legacyError=null,legacyChecks=0;
  const staff={id:'worker-one',name:'Cleaner',role:'Cleaner',hourlyRate:20};
  const review={id:'review-one',projectId:'project-one',occurrenceId:'occurrence-one',cleanerId:staff.id,
    signInTime:'2026-10-22T09:00:00Z',signOutTime:null,scheduledDate:'2026-10-22'};
  const data={staff,review,project:{id:'project-one'},occurrence:{id:'occurrence-one'},breaks:[],activityLogs:[]};
  const {load,logs}=createLoader({
    '@react-native-async-storage/async-storage':{getItem:async()=>null},
    'expo-location':{
      Accuracy:{BestForNavigation:6},hasServicesEnabledAsync:async()=>{locationChecks++;return hasLocation;},
      getForegroundPermissionsAsync:async()=>{locationChecks++;return {granted:hasLocation};},
      enableNetworkProviderAsync:async()=>{},
      getCurrentPositionAsync:async()=>{positionRequests++;return {timestamp:Date.now(),coords:{latitude,longitude:80.6,accuracy}};},
      getLastKnownPositionAsync:async()=>({timestamp:Date.now(),coords:{latitude,longitude:80.6,accuracy}}),
      watchPositionAsync:async(_options,callback)=>{callback({timestamp:Date.now(),coords:{latitude,longitude:80.6,accuracy}});return{remove(){}};},
    },
    '../utils/currentUser':{
      getMobileSessionToken:async()=>{tokenRequests++;return token;},getCurrentStaff:async()=>staff,clearCurrentSession:async()=>{},
    },
    './backgroundLocationService':{
      getTrackingStatus:()=>({lastLocation:null}),
      activateShiftTracking:async(...args)=>{tracking.push(args);},
      stopTrackingForReview:async(id)=>{stoppedTracking.push(id);},
      finishTrackedShift:async(id,request)=>request(),
    },
    '../lib/supabase':{supabase:{
      rpc:async(name,args)=>{calls.push({name,args});
        if(name==='mobile_get_scheduled_job') {
          zoneRequests++;
          if(zoneBarrier)await zoneBarrier;
          if(args.p_review_id && review.occurrenceId===null) {
            legacyChecks++;
            const message = legacyError ? 'Unable to verify the scheduled job.' :
              legacyCandidates?.length!==1 || legacyCandidates[0].id!==args.p_occurrence_id ?
                'This older Timesheet is not linked to a unique scheduled job.' : null;
            if(message) return {data:null,error:{code:'P0001',message}};
          }
          return {data:scheduledJobForZone(workZone,isGpsOff),error:null};
        }
        if(rpcBarrier)await rpcBarrier;
        if(name==='mobile_confirm_sign_in_location')return{data:{success:!confirmError},error:confirmError};
        return {data:{success:true,data},error:null};},
      from:()=>assert.fail('Timesheet must not read project tables directly'),
    }},
  });
  return {service:load('src/services/timesheetService.ts'),getScheduledJob:load('src/services/jobDetailsService.ts').getScheduledJob,
    gps:load('src/services/gpsService.ts'),logs,calls,tracking,stoppedTracking,review,
    counters:()=>({zoneRequests,tokenRequests,positionRequests,legacyChecks}),setZoneBarrier:value=>{zoneBarrier=value;},
    locationChecks:()=>locationChecks,
    setGpsOff:(value,nextZone)=>{isGpsOff=value;workZone=nextZone;},
    disableLocation:()=>{hasLocation=false;},
    setLegacyCandidates:(value,error=null)=>{legacyCandidates=value;legacyError=error;},
    setConfirmError:value=>{confirmError=value;},
    setRpcBarrier:value=>{rpcBarrier=value;},setToken:value=>{token=value;},setPosition:(lat,acc=3)=>{latitude=lat;accuracy=acc;}};
}

test('active Timesheet loads its session-validated read-only RPC concurrently with the shared zone request',async()=>{
  const h=harness(),zoneGate=deferred();h.setZoneBarrier(zoneGate.promise);
  const jobRequest=h.getScheduledJob('project-one','occurrence-one','fixture-private-token','review-one');
  const loading=h.service.startOrLoadTimesheet('project-one','occurrence-one',{
    reviewId:'review-one',scheduledJob:jobRequest,sessionToken:Promise.resolve('fixture-private-token'),
  });
  await flush();
  assert.deepEqual(h.calls.map(call=>call.name),['mobile_get_scheduled_job','mobile_refresh_timesheet']);
  assert.equal(h.calls[0].args.p_review_id,'review-one');
  assert.equal(h.tracking.length,0);
  zoneGate.resolve();const result=await loading;
  assert.equal(result.review.id,'review-one');assert.equal(h.tracking.length,1);
  assert.deepEqual(h.tracking[0][1],zone);
  assert.equal(h.counters().zoneRequests,1,'screen and tracking reuse the same work-zone response');
  assert.equal(h.counters().tokenRequests,0,'reuse the screen session lookup');
  assert.equal(h.counters().positionRequests,0,'viewing a running shift never starts/resumes work');
});

test('wrong review identity and expired sessions cannot activate tracking or create a shift',async()=>{
  const mismatch=harness();
  await assert.rejects(mismatch.service.startOrLoadTimesheet('another-project','occurrence-one',{
    reviewId:'review-one',scheduledJob:Promise.resolve(scheduledJobForZone(zone)),
  }),/does not match/);
  assert.equal(mismatch.tracking.length,0);assert.equal(mismatch.calls.length,1);
  const expired=harness();expired.setToken(null);
  await assert.rejects(expired.service.startOrLoadTimesheet('project-one','occurrence-one',{
    reviewId:'review-one',
  }),/expired/);
  assert.equal(expired.calls.length,0);assert.equal(expired.tracking.length,0);
});

test('an authorized legacy review with no occurrence ID resumes and opens confirmation without starting another shift',async()=>{
  const h=harness();h.review.occurrenceId=null;
  const signedIn=h.review.signInTime;
  const result=await h.service.startOrLoadTimesheet('project-one','occurrence-one',{
    reviewId:'review-one',
  });
  assert.equal(result.review.id,'review-one');
  assert.equal(result.review.occurrenceId,null,'do not pretend a database link has been written');
  assert.equal(result.review.signInTime,signedIn,'preserve the existing sign-in');
  assert.equal(result.occurrence.id,'occurrence-one');
  assert.equal(h.tracking.length,1);
  assert.equal(h.counters().positionRequests,0);
  assert.equal(h.counters().legacyChecks,1);
  const confirmation=await h.service.loadTimesheetByReview('project-one','occurrence-one','review-one');
  assert.equal(confirmation.review.id,'review-one');
  assert.deepEqual(h.calls.map(call=>call.name).sort(),[
    'mobile_get_scheduled_job','mobile_get_scheduled_job','mobile_refresh_timesheet','mobile_refresh_timesheet',
  ],
    'resume and confirmation only read the same session-authorized review');
});

test('legacy compatibility rejects wrong dates, ambiguous/missing schedules and failed verification before tracking',async()=>{
  const cases=[
    h=>{h.review.scheduledDate='2026-10-21';},
    h=>{h.setLegacyCandidates([{id:'occurrence-one'},{id:'another-occurrence'}]);},
    h=>{h.setLegacyCandidates([]);},
    h=>{h.setLegacyCandidates([{id:'another-occurrence'}]);},
    h=>{h.setLegacyCandidates(null,{message:'Offline'});},
  ];
  for(const configure of cases){
    const h=harness();h.review.occurrenceId=null;configure(h);
    await assert.rejects(h.service.startOrLoadTimesheet('project-one','occurrence-one',{
      reviewId:'review-one',
    }),/does not match|unique scheduled job|Unable to verify/);
    assert.equal(h.tracking.length,0);
    assert.deepEqual(h.calls.map(call=>call.name).sort(),['mobile_get_scheduled_job','mobile_refresh_timesheet']);
  }
});

test('legacy fallback never overrides explicit occurrence, review or project mismatches',async()=>{
  for(const configure of [
    h=>{h.review.occurrenceId='another-occurrence';},
    h=>{h.review.occurrenceId=undefined;},
    h=>{h.review.id='another-review';h.review.occurrenceId=null;},
    h=>{h.review.projectId='another-project';h.review.occurrenceId=null;},
  ]){
    const h=harness();configure(h);
    await assert.rejects(h.service.loadTimesheetByReview('project-one','occurrence-one','review-one'),/does not match/);
    assert.equal(h.counters().legacyChecks,0);
  }
  const linked=harness();linked.setLegacyCandidates([{id:'occurrence-one'},{id:'another-occurrence'}]);
  await linked.service.loadTimesheetByReview('project-one','occurrence-one','review-one');
  assert.equal(linked.counters().legacyChecks,0,'exact occurrence IDs do not need a legacy lookup');
});

test('direct new-start requests fail closed for missing, Outside and coarse Inside GPS',async()=>{
  for (const [latitude,accuracy,workZone] of [[7.4,3,null],[7.401,40,zone],[7.4,40,zone]]) {
    const h=harness();h.setPosition(latitude,accuracy);
    await assert.rejects(h.service.startOrLoadTimesheet('project-one','occurrence-one',{
      scheduledJob:Promise.resolve(scheduledJobForZone(workZone)),
    }));
    assert.equal(h.calls.length,0);assert.equal(h.tracking.length,0);
  }
});

test('new starts reuse a recent verified Inside fix through navigation and activate tracking once',async()=>{
  const h=harness();await h.gps.getVerifiedInsideGPSFix(zone);
  await h.service.startOrLoadTimesheet('project-one','occurrence-one',{
    scheduledJob:Promise.resolve(scheduledJobForZone(zone)),sessionToken:Promise.resolve('fixture-private-token'),
  });
  assert.equal(h.counters().positionRequests,1);
  assert.deepEqual(h.calls.map(call=>call.name),['mobile_start_or_load_timesheet','mobile_confirm_sign_in_location','mobile_refresh_timesheet']);
  assert.equal(h.tracking.length,1);
  assert.equal(h.tracking[0][2].latitude,7.4,'pass real, verified start evidence to tracking');
  assert.equal(h.tracking[0][2].accuracyMetres,3);
  const fix=h.tracking[0][2];
  assert.deepEqual(h.calls[1].args,{p_token:'fixture-private-token',p_review_id:'review-one',
    p_latitude:fix.latitude,p_longitude:fix.longitude,p_gps_accuracy_metres:fix.accuracyMetres,
    p_gps_observed_at:new Date(fix.timestamp).toISOString()});
  const metrics=h.logs.filter(log=>log.args[0]==='[RESUME PERFORMANCE]');
  assert.deepEqual(metrics.map(log=>log.args[1].operation),['startGPS','startRPC','refreshRPC','trackingActivation']);
  assert.ok(!JSON.stringify(metrics).includes('fixture-private-token'));
  assert.ok(metrics.every(log=>Number.isFinite(log.args[1].durationMs)));
});

test('a failed sign-in GPS save reports the partial start without replaying the start RPC',async()=>{
  const h=harness();h.setConfirmError({message:'Audit unavailable'});
  await assert.rejects(h.service.startOrLoadTimesheet('project-one','occurrence-one',{
    scheduledJob:Promise.resolve(scheduledJobForZone(zone)),
  }),/shift started.*GPS audit could not be saved/);
  assert.deepEqual(h.calls.map(call=>call.name),['mobile_start_or_load_timesheet','mobile_confirm_sign_in_location']);
});

test('GPS-off occurrences start without a zone, location access or an inside reading', async () => {
  for (const workZone of [null, zone]) {
    const h = harness();
    h.setGpsOff(true, workZone);
    h.setPosition(40);
    if (!workZone) h.disableLocation();

    const result = await h.service.startOrLoadTimesheet('project-one', 'occurrence-one');

    assert.equal(result.occurrence.isGpsOff, true);
    assert.deepEqual(h.calls.map(call => call.name), [
      'mobile_get_scheduled_job', 'mobile_start_or_load_timesheet',
    ]);
    assert.deepEqual(h.calls[1].args, {
      p_token: 'fixture-private-token', p_project_id: 'project-one', p_occurrence_id: 'occurrence-one',
    });
    assert.equal(h.locationChecks(), 0);
    assert.equal(h.counters().positionRequests, 0);
    assert.deepEqual(h.tracking, []);
    assert.deepEqual(h.stoppedTracking, [result.review.id]);
  }
});

test('an existing GPS-off Timesheet reopens and starts and ends breaks with null GPS', async () => {
  const h = harness();
  h.setGpsOff(true, null);
  h.disableLocation();

  const result = await h.service.startOrLoadTimesheet('project-one', 'occurrence-one', {
    reviewId: 'review-one',
  });
  const { review, occurrence } = result;
  assert.equal(occurrence.isGpsOff, true);
  await h.service.startTimesheetBreak(review.id, null, occurrence.isGpsOff);
  await h.service.endTimesheetBreak(review.id, null, occurrence.isGpsOff);

  assert.deepEqual(h.calls.map(call => call.name), [
    'mobile_get_scheduled_job', 'mobile_refresh_timesheet',
    'mobile_start_break_with_gps', 'mobile_end_break_with_gps',
  ]);
  for (const call of h.calls.slice(2)) {
    assert.deepEqual(call.args, {
      p_token: 'fixture-private-token', p_review_id: review.id,
      p_latitude: null, p_longitude: null, p_gps_accuracy_metres: null,
      p_gps_observed_at: null, p_inside_zone: null,
    });
  }
  assert.equal(h.locationChecks(), 0);
  assert.deepEqual(h.tracking, []);
  assert.deepEqual(h.stoppedTracking, [review.id]);
});

test('ending a break requires verified Inside GPS before any resume RPC',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  for (const [latitude,accuracy,workZone] of [[7.4,3,null],[7.401,40,zone],[7.4,40,zone]]) {
    const h=harness();h.setPosition(latitude,accuracy);
    const rejected=assert.rejects(h.service.endTimesheetBreak('review-one',workZone));
    await flush();t.mock.timers.tick(15_000);await rejected;assert.equal(h.calls.length,0);
  }
  const h=harness();await h.service.endTimesheetBreak('review-one',zone);
  assert.deepEqual(h.calls.map(call=>call.name),['mobile_end_break_with_gps']);
});

test('request timing records rejected operations without exposing errors or results',async()=>{
  const {load,logs}=createLoader();const {measureTimesheetRequest}=load('src/utils/requestTiming.ts');
  const error=new Error('private-token-and-position');
  await assert.rejects(measureTimesheetRequest('testRPC',()=>Promise.reject(error)),err=>err===error);
  assert.equal(logs[0].args[1].outcome,'rejected');
  assert.ok(!JSON.stringify(logs).includes('private-token-and-position'));
});
