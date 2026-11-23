const assert=require('node:assert/strict');
const test=require('node:test');
const createLoader=require('./helpers/load-ts.cjs');

test('History retains every returned GPS row and sorts original event times without inventing crossings',()=>{
  const {historyActivityRows}=createLoader().load('src/utils/historyActivity.ts');
  const input=[
    {id:'return',eventType:'zone_enter',insideZone:true,eventTime:'2026-10-22T01:00:42.900Z',note:'internal'},
    {id:'exit',eventType:'zone_exit',insideZone:false,eventTime:'2026-10-22T01:00:10.123Z',note:'internal'},
    {id:'unknown',eventType:'zone_enter',insideZone:null,eventTime:'2026-10-22T01:01:00Z',note:null},
  ];
  const rows=historyActivityRows(input);
  assert.deepEqual(rows.map(row=>row.id),['exit','return','unknown']);
  assert.equal(rows[0].label,'Zone Exit — Outside');assert.equal(rows[1].label,'Zone Entry — Inside');
  assert.equal(rows[2].label,'Zone Entry — Unknown');
  assert.equal(rows[0].time,input[1].eventTime,'retain original observation precision');
  assert.equal(input[0].id,'return','sorting must not mutate the loaded API data');
  assert.deepEqual(historyActivityRows([]),[]);
  assert.ok(!JSON.stringify(rows).includes('internal'),'internal notes and idempotency details stay out of presentation');
});

test('diagnostics show distinct callback, observation, queue, error and installed build evidence without secrets',()=>{
  const {load}=createLoader({'expo-location':{Accuracy:{BestForNavigation:6}}});
  const {trackingDiagnosticRows}=load('src/utils/trackingDiagnostics.ts');
  const now=1_800_000_000_000;
  const status={foregroundTracking:false,foregroundPermission:'granted',nativeTaskRunning:true,backgroundPermission:'granted',
    lastNativeCallback:{receivedAt:now,locationCount:1},lastForegroundCallbackAt:null,
    lastValidFixAt:now-300_000,lastFixAt:now-300_000,lastAccuracyMetres:40,lastDistanceMetres:111,
    lastConfirmedZoneState:'outside',lastZoneState:'outside',pendingEvents:1,lastSyncStatus:'Pending',lastSyncedAt:null,
    lastSyncError:'Network unavailable',lastTrackingError:null,token:'private-session',latitude:7.4,longitude:80.6};
  const rows=Object.fromEntries(trackingDiagnosticRows(status,'1.0.0','14',now));
  assert.equal(rows['Current observed zone'],'Unknown','a new callback cannot make delayed GPS current');
  assert.equal(rows['Last confirmed zone (observed)'],'outside');
  assert.equal(rows['Pending transitions'],'1');assert.equal(rows['Supabase sync'],'Pending');
  assert.equal(rows['Distance from project centre (last observation)'],'111 m');assert.equal(rows['App version / native build'],'1.0.0 / 14');
  assert.notEqual(rows['Last GPS callback'],rows['Last valid GPS observation']);
  assert.ok(!JSON.stringify(rows).includes('private-session'));assert.ok(!JSON.stringify(rows).includes('80.6'));
  assert.doesNotThrow(()=>trackingDiagnosticRows({...status,lastValidFixAt:null,lastDistanceMetres:null},null,null,now));
  const stopped=Object.fromEntries(trackingDiagnosticRows({...status,nativeTaskRunning:false,lastFixAt:now},'1.0.0','14',now));
  assert.equal(stopped['Current observed zone'],'Unknown','an old Inside/Outside label cannot imply collection still runs');
});

test('history detail loader returns all saved activity rows through the existing session-validated RPC',async()=>{
  const calls=[];const activityLogs=[{id:'exit',eventType:'zone_exit'},{id:'return',eventType:'zone_enter'}];
  const {load}=createLoader({
    '../lib/supabase':{supabase:{rpc:async(name,args)=>{calls.push({name,args});return {data:{success:true,data:{activityLogs}},error:null};}}},
    '../utils/currentUser':{getMobileSessionToken:async()=>'private-token',clearCurrentSession:async()=>{}},
  });
  const service=load('src/services/historyService.ts');const result=await service.loadJobHistoryDetail('review-one');
  assert.deepEqual(result.activityLogs,activityLogs);assert.equal(calls[0].name,'mobile_get_job_history_detail');
  assert.equal(calls[0].args.p_review_id,'review-one');assert.equal(calls[0].args.p_token,'private-token');
});
