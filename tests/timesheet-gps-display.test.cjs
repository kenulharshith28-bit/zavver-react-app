const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

test('Timesheet expires displayed distance and accuracy even when no new observation arrives',()=>{
  let now=1_800_000_000_000,stateIndex=0;
  const timestamp=now;
  const data={review:{id:'review-one',signInTime:new Date(now-60_000).toISOString(),signOutTime:null,
    preInspectionPhotos:[],postInspectionPhotos:[]},project:{code:'JOB',title:'Project'},
    staff:{id:'worker-one'},occurrence:{date:'2026-10-22'},activityLogs:[],breaks:[]};
  const status={reviewId:'review-one',nativeTaskRunning:true,lastZoneState:'inside',lastDistanceMetres:5,
    lastAccuracyMetres:3,lastLocation:{latitude:7.4,longitude:80.6,accuracyMetres:3,timestamp}};
  const chrome=Object.fromEntries(['Card','EmptyState','ErrorState','GradientButton','LoadingState','StatusPill','ZevversScreen']
    .map(name=>[name,name]));
  const {load}=createLoader({
    react:{useRef:initial=>({current:initial}),useCallback:fn=>fn,useMemo:fn=>fn(),
      useSyncExternalStore:(_subscribe,get)=>get(),
      useState:initial=>[stateIndex++===0?data:stateIndex===2?false:initial,()=>{}]},
    'react-native':{Alert:{},Pressable:'Pressable',Text:'Text',View:'View'},
    '@expo/vector-icons':{Ionicons:'Icon',MaterialCommunityIcons:'Icon'},
    'expo-router':{useFocusEffect:()=>{},useRouter:()=>({}),useLocalSearchParams:()=>({jobId:'project-one',occurrenceId:'occurrence-one'})},
    'expo-location':{Accuracy:{BestForNavigation:6}},
    '../components/ZevversChrome':chrome,'../components/ProjectTaskChecklist':()=>null,
    '../components/GpsTrackingStatus':()=>null,
    '../components/AssignedProjectTeam':{AssignedProjectTeam:'AssignedProjectTeam'},
    '../components/PropertyConditionCard':{PropertyConditionCard:'PropertyConditionCard'},
    '../hooks/useZoneActivityLogger':{useZoneActivityLogger:()=>{}},
    '../hooks/useForegroundClock':{useForegroundClock:()=>now},
    '../services/backgroundLocationService':{getTrackingStatus:()=>status,subscribeTrackingStatus:()=>()=>{}},
    '../services/locationServiceHealthService':{getLocationServiceHealthStatus:()=>({reviewId:null}),subscribeLocationServiceHealthStatus:()=>()=>{}},
    '../services/timesheetService':{},'../services/jobDetailsService':{},'../services/projectTasksService':{},
    '../services/inspectionService':{},
    '../styles/TimesheetScreen.styles':{styles:{}},'../styles/zavverTheme':{colors:{}},
    '../utils/currentUser':{},
  });
  const screen=load('app/jobs/[jobId]/timesheet.tsx').default;
  const rows=()=>{
    stateIndex=0;const result={};
    const visit=node=>{
      if(Array.isArray(node)){node.forEach(visit);return;}
      if(!node||typeof node!=='object')return;
      if(node.key==='Distance'||node.key==='Accuracy')result[node.key]=node.props.children[1].props.children;
      visit(node.props?.children);
    };
    visit(screen());return result;
  };
  assert.deepEqual(rows(),{Distance:'5 m',Accuracy:'3 m'});
  now=timestamp+30_001;
  assert.deepEqual(rows(),{Distance:'Stale — waiting for GPS',Accuracy:'Stale — waiting for GPS'});
  status.liveForegroundObservation={fix:{latitude:7.4,longitude:80.6,accuracyMetres:2,timestamp:now},
    assessment:{state:'inside',distanceMetres:7,accuracyMetres:2}};
  assert.deepEqual(rows(),{Distance:'7 m',Accuracy:'2 m'},'a live foreground sample refreshes the real screen without remounting or a native callback');
  assert.equal(status.lastLocation.timestamp,timestamp,'UI must preserve the native audit observation');
  status.liveForegroundObservation=null;
  status.lastLocation={...status.lastLocation,timestamp:now};
  assert.deepEqual(rows(),{Distance:'5 m',Accuracy:'3 m'},'new observations restore current measurements');
});
