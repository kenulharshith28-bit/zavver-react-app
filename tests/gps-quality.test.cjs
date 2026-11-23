const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const {load} = createLoader({'expo-location':{Accuracy:{BestForNavigation:6}}});
const gps = load('src/services/gpsService.ts');
const {getCurrentZoneState} = load('src/utils/gpsFreshness.ts');
const now = 1_800_000_000_000;
const zone = {latitude:7.4,longitude:80.6,radiusMetres:10,zonePolygon:null};
const fix = (accuracyMetres=3, latitude=7.4, timestamp=now) =>
  ({latitude,longitude:80.6,accuracyMetres,timestamp});

test('shared GPS usability rejects invalid coordinates, accuracy and clocks at exact limits',()=>{
  for(const accuracy of [0,3,5,8,12,25,25.01,30,50,75]) assert.equal(gps.isUsableGPS(7.4,80.6,accuracy,now,now),true);
  for(const accuracy of [-1,75.01,NaN,Infinity,null]) assert.equal(gps.isUsableGPS(7.4,80.6,accuracy,now,now),false);
  for(const [lat,lon] of [[91,80.6],[-91,80.6],[7.4,181],[7.4,-181],[NaN,80.6],[7.4,Infinity]])
    assert.equal(gps.isUsableGPS(lat,lon,3,now,now),false);
  for(const timestamp of [NaN,Infinity,0,-1,now-30_001,now+5001])
    assert.equal(gps.isUsableGPS(7.4,80.6,3,timestamp,now),false);
  for(const timestamp of [now-30_000,now+5000]) assert.equal(gps.isUsableGPS(7.4,80.6,3,timestamp,now),true);
});

test('3–50m accuracy changes preserve strict 10m envelopes and never turn uncertainty into Inside',()=>{
  for(const accuracy of [3,5,8,10,12,25,26,50]) {
    const centre=gps.assessWorkZone(zone,fix(accuracy),now);
    assert.equal(centre.state,accuracy<=10?'inside':'uncertain');
    assert.equal(centre.accuracyMetres,accuracy,'retain reported horizontal accuracy');
    const outside=gps.assessWorkZone(zone,fix(accuracy,7.4003),now);
    assert.equal(outside.state,accuracy<=23?'outside':'uncertain');
    assert.equal(gps.assessWorkZone(zone,fix(accuracy,7.40009),now).state,'uncertain');
  }
  const distance=gps.distanceMetres(7.4,80.6,7.4003,80.6);
  assert.equal(gps.assessWorkZone({...zone,radiusMetres:distance+3},fix(3,7.4003),now).state,'inside');
  assert.equal(gps.assessWorkZone({...zone,radiusMetres:distance-3},fix(3,7.4003),now).state,'uncertain');
});

test('obvious teleports become uncertain without smoothing away short real exits or a vehicle journey',()=>{
  const previous=fix(3,7.4,now-1000);
  assert.equal(gps.assessWorkZone(zone,fix(3,7.41),now,previous).state,'uncertain');
  assert.equal(gps.isPlausibleGPSMovement(previous,fix(3,7.41)),false);
  assert.equal(gps.assessWorkZone(zone,fix(3,7.4003),now,previous).state,'outside');
  assert.equal(gps.assessWorkZone(zone,fix(3,7.41,now+60_000),now+60_000,previous).state,'outside');
  assert.equal(gps.assessWorkZone(zone,fix(3),now+1000,previous).state,'inside','recover using the last usable fix');
});

test('delayed native samples are historical; current-position labels still expire after 30 seconds',()=>{
  const old=fix(3,7.4003,now-300_000);
  assert.equal(gps.assessWorkZone(zone,old,now).state,'unavailable');
  assert.equal(gps.assessRecordedWorkZone(zone,old,now-600_000,now).state,'outside');
  assert.equal(getCurrentZoneState('outside',old.timestamp,now,gps.MAX_FIX_AGE_MS),'Unknown');
  assert.equal(getCurrentZoneState('inside',now,now,gps.MAX_FIX_AGE_MS),'Inside');
  assert.equal(getCurrentZoneState('uncertain',now,now,gps.MAX_FIX_AGE_MS),'Uncertain');
  assert.equal(getCurrentZoneState('unavailable',now,now,gps.MAX_FIX_AGE_MS),'Unknown');
  assert.equal(getCurrentZoneState('inside',now+5001,now,gps.MAX_FIX_AGE_MS),'Unknown');
  assert.equal(getCurrentZoneState('inside',null,now,gps.MAX_FIX_AGE_MS),'Unknown');
});

test('radius exits accept up to 75m only when the entire accuracy envelope is outside',()=>{
  const atDistance = (metres, accuracy) => fix(accuracy, 7.4 + metres / 6371000 * 180 / Math.PI);
  for (const [metres, accuracy, state] of [
    [2,5,'inside'], [6,5,'uncertain'], [15,10,'uncertain'], [100,40,'outside'], [200,90,'uncertain'],
    [100,75,'outside'], [100,75.01,'uncertain'], [100,NaN,'uncertain'],
    [100,-1,'uncertain'], [100,Infinity,'uncertain'],
  ]) assert.equal(gps.assessWorkZone(zone,atDistance(metres,accuracy),now).state,state,`${metres}m +/-${accuracy}m`);
  const coarse=atDistance(100,40);
  const distance=gps.distanceMetres(zone.latitude,zone.longitude,coarse.latitude,coarse.longitude);
  assert.equal(gps.assessWorkZone({...zone,radiusMetres:distance-40},coarse,now).state,'uncertain','touching the boundary is not Outside');
  assert.equal(gps.assessWorkZone({...zone,radiusMetres:200},coarse,now).state,'uncertain','coarse fixes can never authorize Inside');
  assert.equal(gps.assessWorkZone(zone,{...coarse,timestamp:now-30_001},now).state,'unavailable');
  assert.equal(gps.assessWorkZone(zone,atDistance(2000,40),now,fix(3,7.4,now-1000)).state,'uncertain','retain jump rejection');
  const polygon={type:'Polygon',coordinates:[[[80.59,7.39],[80.61,7.39],[80.61,7.41],[80.59,7.41],[80.59,7.39]]]};
  assert.equal(gps.assessWorkZone({...zone,zonePolygon:polygon},fix(40,7.42),now).state,'uncertain','polygon decisions retain 25m ceiling');
});

function locationHarness() {
  let observation={coords:{latitude:7.4,longitude:80.6,accuracy:3},timestamp:Date.now()};
  let requests=0,granted=true,onFix,onError;
  const {load}=createLoader({'expo-location':{
    Accuracy:{BestForNavigation:6},
    hasServicesEnabledAsync:async()=>true,
    getForegroundPermissionsAsync:async()=>({granted,canAskAgain:false}),
    enableNetworkProviderAsync:async()=>{},
    getCurrentPositionAsync:async()=>{requests++;return observation;},
    watchPositionAsync:async(options,callback,error)=>{onFix=callback;onError=error;return {remove(){}};},
  }});
  return {gps:load('src/services/gpsService.ts'),requests:()=>requests,
    setObservation:value=>{observation=value;},setGranted:value=>{granted=value;},
    emit:value=>onFix(value),fail:()=>onError('Location unavailable')};
}

test('Start reuses only recent Inside observations and reassesses changed or missing zones',async()=>{
  const h=locationHarness();
  await h.gps.getFreshGPSFix();
  await h.gps.getVerifiedInsideGPSFix(zone);
  assert.equal(h.requests(),1,'recent verified reading avoids another one-shot GPS request');
  await assert.rejects(h.gps.getVerifiedInsideGPSFix(null),/configure/);
  await assert.rejects(h.gps.getVerifiedInsideGPSFix({...zone,latitude:7.41}),/outside/);
  assert.equal(h.requests(),2,'zone changes must be reassessed');
});

test('expired, future, uncertain and outside cache entries require a new Inside fix',async()=>{
  for(const observation of [
    {coords:{latitude:7.4,longitude:80.6,accuracy:3},timestamp:Date.now()-10_001},
    {coords:{latitude:7.4,longitude:80.6,accuracy:3},timestamp:Date.now()+1000},
    {coords:{latitude:7.4,longitude:80.6,accuracy:40},timestamp:Date.now()},
    {coords:{latitude:7.401,longitude:80.6,accuracy:40},timestamp:Date.now()},
  ]) {
    const h=locationHarness();h.setObservation(observation);
    await h.gps.getFreshGPSFix();
    h.setObservation({coords:{latitude:7.4,longitude:80.6,accuracy:3},timestamp:Date.now()});
    await h.gps.getVerifiedInsideGPSFix(zone);
    assert.equal(h.requests(),2);
  }
});

test('newer watcher observations and permission/error changes invalidate cached Inside',async()=>{
  const h=locationHarness();await h.gps.getFreshGPSFix();
  await h.gps.watchGPSFixes(()=>{},()=>{});
  h.emit({coords:{latitude:7.401,longitude:80.6,accuracy:40},timestamp:Date.now()+1});
  h.setObservation({coords:{latitude:7.401,longitude:80.6,accuracy:40},timestamp:Date.now()});
  await assert.rejects(h.gps.getVerifiedInsideGPSFix(zone),/outside/);
  h.setObservation({coords:{latitude:7.4,longitude:80.6,accuracy:3},timestamp:Date.now()});
  await h.gps.getFreshGPSFix();h.setGranted(false);
  await assert.rejects(h.gps.getVerifiedInsideGPSFix(zone),/permission denied/);
  h.setGranted(true);await h.gps.getFreshGPSFix();h.fail();
  const before=h.requests();await h.gps.getVerifiedInsideGPSFix(zone);
  assert.equal(h.requests(),before+1);
});
