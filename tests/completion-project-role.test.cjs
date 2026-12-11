const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

function completionScreen(isProjectSupervisor, baseRole, options = {}) {
  const calls = [], routes = [], alerts = [];
  const data = {
    isProjectSupervisor, projectRole: isProjectSupervisor ? 'Supervisor' : 'Cleaner',
    staff: { role: baseRole }, project: { code: 'JOB', title: 'Project', type: 'Cleaning' },
    occurrence: { date: '2026-11-06' }, activityLogs: [], breaks: [],
    review: { status: 'Complete', signInTime: '2026-11-06T08:00:00Z',
      signOutTime: options.ended ? '2026-11-06T09:00:00Z' : null,
      workingHours: 1, preInspectionPhotos: [], postInspectionPhotos: [] },
  };
  let index = 0;
  // Preloaded screen state; deliberately retain Incomplete even for a cleaner
  // to prove hidden or stale selection state cannot be submitted by that role.
  const states = [data, false, false, '', 'Incomplete', false];
  const chrome = Object.fromEntries(['Card','ErrorState','GradientButton','LoadingState','StatusPill','ZevversScreen']
    .map(name => [name, name]));
  const service = {
    finishTimesheet: async (...args) => { calls.push(['finish', ...args]); },
    endTimesheet: async (...args) => {
      calls.push(['end', ...args]);
      if (options.reject) throw new Error('Save unavailable');
    },
  };
  const inspection = {
    loadInspectionSummaries: async () => options.inspections ?? {
      pre: {photoCount: 1, remarks: ''}, post: {photoCount: 1, remarks: ''},
    },
  };
  const screen = createLoader({
    react: {useEffect: () => {}, useMemo: fn => fn(), useState: () => {
      const position = index++;
      return [states[position], value => { states[position] = value; }];
    }},
    'react-native': {Alert: {alert: (...args) => alerts.push(args)}, Modal:'Modal', Pressable:'Pressable', Text:'Text', View:'View'},
    '@expo/vector-icons': {Ionicons:'Icon'},
    'expo-router': {useLocalSearchParams: () => ({jobId:'project',occurrenceId:'occurrence',reviewId:'review'}),
      useRouter: () => ({replace: path => routes.push(path), back: () => {}})},
    '../components/ZevversChrome': chrome, '../services/timesheetService': service,
    '../services/inspectionService': inspection,
    '../styles/CompleteJobScreen.styles': {styles:{}}, '../styles/zavverTheme': {colors:{}},
  }).load('app/jobs/[jobId]/complete.tsx').default;
  function render() {
    index = 0;
    const nodes = [], texts = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (typeof node === 'string') { texts.push(node); return; }
      if (!node || typeof node !== 'object') return;
      nodes.push(node); visit(node.props?.children);
    }
    const tree = screen(); visit(tree); return {tree,nodes,texts};
  }
  async function confirm() {
    const button = render().nodes.find(node => node.type === 'GradientButton');
    assert.equal(button.props.disabled, false);
    button.props.onPress();
    const {nodes} = render();
    assert.equal(nodes.find(node => node.type === 'Modal').props.visible, true);
    await nodes.find(node => node.type === 'Pressable' && node.props.children?.props?.children === 'YES, ALL SECURED').props.onPress();
    // The native press handler starts the async submit without returning it.
    await new Promise(resolve => setImmediate(resolve));
  }
  return {calls,routes,alerts,render,confirm};
}

test('a base Supervisor assigned as a cleaner gets only Confirm/Cancel and cannot submit a hidden status selection', async () => {
  const h = completionScreen(false, 'Supervisor');
  const view = h.render();
  assert.equal(view.tree.props.title, 'End Shift');
  assert.ok(!view.texts.includes('Completion Status'));
  assert.ok(!view.texts.includes('Complete'));
  assert.ok(!view.texts.includes('Incomplete'));
  assert.equal(view.nodes.find(node => node.type === 'GradientButton').props.label, 'CONFIRM');
  assert.ok(view.texts.includes('CANCEL'));
  assert.equal(view.nodes.filter(node => node.type === 'Pressable' && node.props.accessibilityState?.selected !== undefined).length, 0);
  await h.confirm();
  assert.deepEqual(h.calls, [['end','review']]);
  assert.deepEqual(h.routes, ['/history']);
});

test('a base Cleaner assigned as project supervisor can select either completion status', async () => {
  for (const selected of ['Complete','Incomplete']) {
    const h = completionScreen(true, 'Cleaner');
    const view = h.render();
    assert.equal(view.tree.props.title, 'Complete Job');
    assert.equal(view.tree.props.subtitle, 'REVIEW AND CONFIRM TIMESHEET');
    assert.equal(view.nodes.find(node => node.type === 'GradientButton').props.label, 'CONFIRM');
    assert.ok(view.texts.includes('CANCEL'));
    assert.equal(view.nodes.filter(node => node.type === 'Pressable' && node.props.accessibilityState?.selected !== undefined).length, 2);
    assert.ok(view.texts.includes('Completion Status'));
    const option = view.nodes.find(node => node.type === 'Pressable' && node.props.children?.props?.children === selected);
    assert.ok(option); option.props.onPress();
    await h.confirm();
    assert.deepEqual(h.calls, [['finish','review',selected]]);
  }
});

test('supervisor completion requires pre- and post-inspection photos for either outcome', async () => {
  const noPre = {pre: {photoCount: 0, remarks: ''}, post: {photoCount: 4, remarks: ''}};
  const message = 'Please upload pre-inspection images before ending this job.';
  for (const status of ['Complete', 'Incomplete']) {
    const h = completionScreen(true, 'Cleaner', {inspections: noPre});
    const option = h.render().nodes.find(node => node.props?.children?.props?.children === status);
    assert.ok(option);
    option.props.onPress();
    await h.confirm();
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.routes, []);
    assert.deepEqual(h.alerts, [['Inspection photos required', message]]);
    assert.equal(h.render().nodes.find(node => node.type === 'ErrorState').props.message, message);
  }

  const unavailable = completionScreen(true, 'Cleaner', {
    inspections: {pre: {photoCount: 4, remarks: ''}, post: null},
  });
  await unavailable.confirm();
  assert.deepEqual(unavailable.calls, []);
  assert.deepEqual(unavailable.routes, []);
  assert.match(unavailable.render().nodes.find(node => node.type === 'ErrorState').props.message,
    /Unable to verify the inspection photos/);
});

test('inspection summaries count uploaded photos and mark unavailable responses separately', async () => {
  const calls = [];
  const {load} = createLoader({
    'expo-file-system/legacy': {},
    '../utils/currentUser': {getMobileSessionToken: async () => 'mobile-token'},
    '../lib/supabase': {supabase: {functions: {invoke: async (name, {body}) => {
      calls.push([name, body]);
      return body.inspectionType === 'pre'
        ? {data: {success: true, data: {photos: [{id: '1'}, {id: '2'}, {id: '3'}, {id: '4'}], remarks: 'Saved'}}, error: null}
        : {data: null, error: {message: 'Offline'}};
    }}}},
  });
  const {pre, post} = await load('src/services/inspectionService.ts').loadInspectionSummaries('review');
  assert.deepEqual(pre, {photoCount: 4, remarks: 'Saved'});
  assert.equal(post, null);
  assert.deepEqual(calls, ['pre', 'post'].map(inspectionType => [
    'mobile-inspection-media', {action: 'list', reviewId: 'review', inspectionType, token: 'mobile-token'},
  ]));
});

test('ended shifts cannot be submitted again and failed sign-out stays on the review screen', async () => {
  const ended = completionScreen(false, 'Cleaner', {ended:true});
  assert.equal(ended.render().nodes.find(node => node.type === 'GradientButton').props.disabled, true);
  const failed = completionScreen(false, 'Cleaner', {reject:true});
  await failed.confirm();
  assert.deepEqual(failed.routes, []);
  assert.equal(failed.render().nodes.find(node => node.type === 'ErrorState').props.message, 'Save unavailable');
});

function roleService(assignment, roleError = null) {
  const calls = [], tracking = [];
  const staff = {id:'worker',role:'Supervisor'};
  const runtime = {review:{id:'review',projectId:'project',occurrenceId:'occurrence',
    cleanerId:null,supervisorId:'worker'},breaks:[],activityLogs:[]};
  const service = createLoader({
    '../lib/supabase': {supabase:{
      rpc: async (name,args) => {
        calls.push({name,args});
        if (name === 'mobile_get_scheduled_job') {
          if (roleError) return {data:null,error:roleError};
          if (!assignment) return {data:null,error:{code:'P0001',message:'You are not assigned to this project.'}};
          return {data:{project:{id:'project'},occurrence:{id:'occurrence',is_gps_off:false},
            isProjectSupervisor:assignment.is_actual_supervisor},error:null};
        }
        return {data:{success:true,data:runtime},error:null};
      },
      from: () => assert.fail('Completion must not read project tables directly'),
    }},
    '../utils/currentUser': {getCurrentStaff:async()=>staff,getMobileSessionToken:async()=>'session'},
    './gpsService': {}, './breakLocationService': {},
    './backgroundLocationService': {finishTrackedShift:async(id,request)=>{
      tracking.push(id); return request();
    }},
  }).load('src/services/timesheetService.ts');
  return {service,calls,tracking};
}

test('current project assignment overrides both the base role and a former coordinator snapshot', async () => {
  for (const assigned of [true,false]) {
    const h = roleService({is_actual_supervisor:assigned});
    const result = await h.service.loadTimesheetByReview('project','occurrence','review');
    assert.equal(result.isProjectSupervisor, assigned);
    assert.equal(result.projectRole, assigned ? 'Supervisor' : 'Cleaner');
  }
  for (const [assignment,error] of [[null,null],[null,{message:'Network unavailable'}]]) {
    const h = roleService(assignment,error);
    await assert.rejects(h.service.loadTimesheetByReview('project','occurrence','review'), /assigned|Unable to load the scheduled job/);
  }
});

test('End Shift uses the existing authenticated own-review RPC and tracking cleanup without accepting a status', async () => {
  const h = roleService({is_actual_supervisor:false});
  await h.service.endTimesheet('review');
  assert.deepEqual(h.tracking, ['review']);
  assert.deepEqual(h.calls, [{name:'mobile_finish_timesheet',args:{p_token:'session',p_review_id:'review',p_status:'Complete'}}]);
});

test('Timesheet entry labels match the project role and a signed-out review cannot reopen completion', () => {
  let stateIndex = 0;
  const routes = [];
  const data = {isProjectSupervisor:false,staff:{role:'Supervisor'},
    review:{id:'review',signInTime:'2026-11-06T08:00:00Z',signOutTime:null,status:'Complete',
      preInspectionPhotos:[],postInspectionPhotos:[]},
    project:{code:'JOB',title:'Project'},occurrence:{date:'2026-11-06'},activityLogs:[],breaks:[]};
  const chrome = Object.fromEntries(['Card','EmptyState','ErrorState','GradientButton','LoadingState','StatusPill','ZevversScreen']
    .map(name=>[name,name]));
  const screen = createLoader({
    react:{useRef:initial=>({current:initial}),useCallback:fn=>fn,useMemo:fn=>fn(),
      useSyncExternalStore:(_subscribe,get)=>get(),
      useState:initial=>[stateIndex++===0?data:stateIndex===2?false:initial,()=>{}]},
    'react-native':{Alert:{},Pressable:'Pressable',Text:'Text',View:'View'},
    '@expo/vector-icons':{Ionicons:'Icon',MaterialCommunityIcons:'Icon'},
    'expo-router':{useFocusEffect:()=>{},useRouter:()=>({push:path=>routes.push(path)}),
      useLocalSearchParams:()=>({jobId:'project',occurrenceId:'occurrence'})},
    'expo-location':{Accuracy:{BestForNavigation:6}},
    '../components/ZevversChrome':chrome,'../components/ProjectTaskChecklist':()=>null,
    '../components/GpsTrackingStatus':()=>null,'../hooks/useZoneActivityLogger':{useZoneActivityLogger:()=>{}},
    '../components/AssignedProjectTeam':{AssignedProjectTeam:'AssignedProjectTeam'},
    '../components/PropertyConditionCard':{PropertyConditionCard:'PropertyConditionCard'},
    '../hooks/useForegroundClock':{useForegroundClock:()=>Date.now()},
    '../services/backgroundLocationService':{getTrackingStatus:()=>({}),subscribeTrackingStatus:()=>()=>{}},
    '../services/locationServiceHealthService':{getLocationServiceHealthStatus:()=>({reviewId:null}),subscribeLocationServiceHealthStatus:()=>()=>{}},
    '../services/timesheetService':{},'../services/jobDetailsService':{},'../services/projectTasksService':{},
    '../services/inspectionService':{},
    '../styles/TimesheetScreen.styles':{styles:{}},'../styles/zavverTheme':{colors:{}},'../utils/currentUser':{},
  }).load('app/jobs/[jobId]/timesheet.tsx').default;
  const controls = () => {
    stateIndex = 0; const nodes = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node || typeof node !== 'object') return;
      nodes.push(node); visit(node.props?.children);
    }
    visit(screen());
    return {button:nodes.find(node=>node.type==='GradientButton' && node.props.danger),
      pill:nodes.find(node=>node.type==='StatusPill')};
  };
  let view = controls();
  assert.equal(view.button.props.label,'END SHIFT');
  assert.equal(view.pill.props.label,'In progress');
  data.isProjectSupervisor = true; data.staff.role = 'Cleaner';
  view = controls(); assert.equal(view.button.props.label,'END / COMPLETE JOB');
  assert.equal(view.pill.props.label,'Complete');
  data.review.signOutTime = '2026-11-06T09:00:00Z';
  view = controls(); assert.equal(view.button.props.disabled,true);
  view.button.props.onPress(); assert.deepEqual(routes,[]);
});
