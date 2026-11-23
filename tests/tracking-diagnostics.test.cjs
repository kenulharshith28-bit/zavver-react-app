const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
const {getGPSFreshness} = createLoader().load('src/utils/gpsFreshness.ts');

// Drive real hook effects against mocked OS events; no React Native runtime required.
function runtime(overrides={}) {
  const values=[], effects=[], listeners=new Set();
  let stateIndex=0, effectIndex=0;
  const appState={currentState:'active',addEventListener:(_event,fn)=>{
    listeners.add(fn);return{remove:()=>listeners.delete(fn)};
  }};
  const react={
    useState(initial){const i=stateIndex++;if(!(i in values))values[i]=typeof initial==='function'?initial():initial;
      return[values[i],value=>{values[i]=typeof value==='function'?value(values[i]):value;}];},
    useEffect(fn,deps){const i=effectIndex++,old=effects[i];
      if(!old||deps.some((value,j)=>value!==old.deps[j])){
        old?.cleanup?.();effects[i]={deps,cleanup:fn()};
      }
    },
  };
  const loader=createLoader({react,'react-native':{AppState:appState,Platform:{OS:'ios'}},...overrides});
  return {loader,appState,
    render(fn,...args){stateIndex=0;effectIndex=0;return fn(...args);},
    emit(state){appState.currentState=state;for(const fn of listeners)fn(state);},
    unmount(){for(const effect of effects)effect.cleanup?.();},
    listenerCount:()=>listeners.size,
  };
}

test('freshness expires without new GPS, includes never-received fixes, and rejects future timestamps',()=>{
  const now=1_800_000_000_000;
  assert.equal(getGPSFreshness(now-1000,now-60_000,now),'fresh');
  assert.equal(getGPSFreshness(now-120_001,now-200_000,now),'stale');
  assert.equal(getGPSFreshness(null,now-120_001,now),'stale');
  assert.equal(getGPSFreshness(null,now-1000,now),'waiting');
  assert.equal(getGPSFreshness(null,null,now),'waiting');
  assert.equal(getGPSFreshness(now+60_000,null,now),'stale');
  assert.equal(getGPSFreshness(now-30_001,null,now,30_000),'stale','live zone labels use the existing 30s limit');
});

test('UI clock expires GPS while visible, stops background timers and refreshes immediately on resume',t=>{
  const originalNow=Date.now, originalInterval=global.setInterval, originalClear=global.clearInterval;
  let now=1_800_000_000_000, nextId=0;
  const timers=new Map();
  Date.now=()=>now;
  global.setInterval=fn=>{const id=++nextId;timers.set(id,fn);return id;};
  global.clearInterval=id=>timers.delete(id);
  t.after(()=>{Date.now=originalNow;global.setInterval=originalInterval;global.clearInterval=originalClear;});
  const r=runtime(),{useForegroundClock}=r.loader.load('src/hooks/useForegroundClock.ts');
  const fixAt=now;
  assert.equal(r.render(useForegroundClock,true),now);
  assert.equal(timers.size,1);
  now+=120_001;for(const fn of timers.values())fn();
  assert.equal(getGPSFreshness(fixAt,fixAt,r.render(useForegroundClock,true)),'stale');
  r.emit('background');assert.equal(timers.size,0);
  now+=600_000;r.emit('active');
  assert.equal(r.render(useForegroundClock,true),now);
  assert.equal(timers.size,1);
  r.render(useForegroundClock,false);assert.equal(timers.size,0);
  r.unmount();assert.equal(r.listenerCount(),0);
});

test('Low Power Mode reports toggles and refreshes on foreground without polling or changing tracking',async()=>{
  let low=false,powerListener,reads=0,removed=0;
  const r=runtime({'expo-battery':{
    isAvailableAsync:async()=>true,
    isLowPowerModeEnabledAsync:async()=>{reads++;return low;},
    addLowPowerModeListener:fn=>{powerListener=fn;return{remove:()=>removed++};},
  }});
  const {useLowPowerModeStatus}=r.loader.load('src/hooks/useLowPowerModeStatus.ts');
  assert.equal(r.render(useLowPowerModeStatus,true),null);
  await flush();assert.equal(r.render(useLowPowerModeStatus,true),false);
  low=true;powerListener({lowPowerMode:true});
  assert.equal(r.render(useLowPowerModeStatus,true),true);
  r.emit('background');const before=reads;await flush();assert.equal(reads,before);
  low=false;r.emit('active');await flush();
  assert.equal(r.render(useLowPowerModeStatus,true),false);
  assert.equal(r.render(useLowPowerModeStatus,false),null);
  assert.equal(removed,1);assert.equal(r.listenerCount(),0);
  r.unmount();
});

test('an older battery read cannot overwrite a newer power-mode event',async()=>{
  let release,listener;
  const r=runtime({'expo-battery':{
    isAvailableAsync:async()=>true,
    isLowPowerModeEnabledAsync:()=>new Promise(resolve=>{release=resolve;}),
    addLowPowerModeListener:fn=>{listener=fn;return{remove(){}};},
  }});
  const {useLowPowerModeStatus}=r.loader.load('src/hooks/useLowPowerModeStatus.ts');
  r.render(useLowPowerModeStatus,true);await flush();
  listener({lowPowerMode:true});release(false);await flush();
  assert.equal(r.render(useLowPowerModeStatus,true),true);
  r.unmount();
});

test('unavailable battery readings remain unknown and do not prevent the tracking UI from running',async()=>{
  const r=runtime({'expo-battery':{
    isAvailableAsync:async()=>{throw Error('not available');},
    addLowPowerModeListener:()=>({remove(){}}),
  }});
  const {useLowPowerModeStatus}=r.loader.load('src/hooks/useLowPowerModeStatus.ts');
  r.render(useLowPowerModeStatus,true);await flush();
  assert.equal(r.render(useLowPowerModeStatus,true),null);
  r.unmount();
});

test('a failed power-mode subscription cannot crash the GPS screen',async()=>{
  const r=runtime({'expo-battery':{
    isAvailableAsync:async()=>false,
    addLowPowerModeListener:()=>{throw Error('unsupported native listener');},
  }});
  const {useLowPowerModeStatus}=r.loader.load('src/hooks/useLowPowerModeStatus.ts');
  assert.equal(r.render(useLowPowerModeStatus,true),null);
  await flush();assert.equal(r.render(useLowPowerModeStatus,true),null);
  r.unmount();assert.equal(r.listenerCount(),0);
});
