const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));

function serviceHarness() {
  let token = 'private-session', response;
  const calls = [];
  const loader = createLoader({
    '../utils/currentUser': {getMobileSessionToken: async () => token},
    '../lib/supabase': {supabase: {rpc: async (name,args) => {
      calls.push({name,args}); return response;
    }}},
  });
  return {calls, logs:loader.logs, get:loader.load('src/services/projectTeamService.ts').getProjectTeam,
    setToken:value=>{token=value;}, setResponse:value=>{response=value;}};
}

test('assigned team uses the mobile RPC and project assignment roles, including explicit flags and duplicates', async () => {
  const h = serviceHarness();
  h.setResponse({error:null,data:{success:true,data:{members:[
    {id:'lead',name:'David',role:'Supervisor',baseRole:'Cleaner'},
    {id:'worker',name:' John ',role:'Cleaner',baseRole:'Supervisor'},
    {id:'flag',name:'Alex',role:'Supervisor',isActualSupervisor:false},
    {id:'lead',name:'David',role:'Cleaner'},
  ]}}});
  const team = await h.get('project-one');
  assert.deepEqual(h.calls,[{name:'mobile_get_project_team',args:{p_project_id:'project-one',p_token:'private-session'}}]);
  assert.deepEqual(team.map(member=>[member.id,member.name,member.role,member.isActualSupervisor]),[
    ['lead','David','Supervisor',true],['flag','Alex','Cleaner',false],['worker','John','Cleaner',false],
  ]);
  h.setResponse({error:null,data:{success:true,data:{members:[]}}});
  assert.deepEqual(await h.get('project-one'),[]);
});

test('missing sessions, RPC failures and malformed teams fail without pretending the team is empty', async () => {
  const h = serviceHarness();
  h.setToken(null);
  await assert.rejects(h.get('project-one'),/session has expired/);
  assert.equal(h.calls.length,0);
  h.setToken('private-session');
  h.setResponse({error:{message:'Invalid or expired mobile session'},data:null});
  await assert.rejects(h.get('project-one'),/session has expired/);
  for(const response of [
    {error:{code:'PGRST202'},data:null},
    {error:{message:'Permission denied'},data:null},
    {error:null,data:{success:false}},
    {error:null,data:{success:true,data:{}}},
    {error:null,data:{success:true,data:{members:[{id:'wrong',role:'Admin'}]}}},
  ]) {
    h.setResponse(response);
    await assert.rejects(h.get('project-one'),/assigned team|Assigned team/);
  }
  assert.ok(!JSON.stringify(h.logs).includes('private-session'));
});

function componentHarness() {
  let stateIndex = 0, memoIndex = 0, effect;
  const state = [], memos = [], requests = [];
  const requestRef = {current:0};
  const loader = createLoader({
    react:{
      useRef:()=>requestRef,
      useState:initial=>{
        const position=stateIndex++;
        if(!(position in state))state[position]=initial;
        return [state[position],value=>{state[position]=typeof value==='function'?value(state[position]):value;}];
      },
      useCallback:(fn,deps)=>{
        const position=memoIndex++,previous=memos[position];
        if(!previous||deps.some((value,index)=>value!==previous.deps[index]))memos[position]={fn,deps};
        return memos[position].fn;
      },
    },
    'expo-router':{useFocusEffect:callback=>{
      if(effect?.callback!==callback){effect?.cleanup();effect={callback,cleanup:callback()};}
    }},
    'react-native':{ActivityIndicator:'ActivityIndicator',Pressable:'Pressable',Text:'Text',View:'View',
      StyleSheet:{create:value=>value,hairlineWidth:1}},
    '../services/projectTeamService':{getProjectTeam:project=>new Promise((resolve,reject)=>requests.push({project,resolve,reject}))},
    '../styles/zavverTheme':{colors:{}},
    './ZevversChrome':{Card:'Card'},
  });
  const Component=loader.load('src/components/AssignedProjectTeam.tsx').AssignedProjectTeam;
  const props={projectId:'project-one',currentStaffId:'worker'};
  return {requests,props,
    render:()=>{stateIndex=0;memoIndex=0;const element=Component(props);return element.type(element.props);},
    blur:()=>{effect?.cleanup();effect=null;},
    currentMembers:()=>state[0],
  };
}
function text(node) {
  if(Array.isArray(node))return node.map(text).join('');
  if(node&&typeof node==='object')return text(node.props?.children);
  return typeof node==='string'||typeof node==='number'?String(node):'';
}
function nodes(node) {
  if(Array.isArray(node))return node.flatMap(nodes);
  if(!node||typeof node!=='object')return [];
  return [node,...nodes(node.props?.children)];
}
const team=[
  {id:'lead',name:'David',role:'Supervisor',isActualSupervisor:true},
  {id:'worker',name:'John',role:'Cleaner',isActualSupervisor:false},
];

test('assigned team loads independently, groups staff and identifies the current worker without edit actions', async () => {
  const h=componentHarness();
  const initial=text(h.render());
  assert.match(initial,/Assigned Team.*Loading assigned team/);
  assert.doesNotMatch(initial,/No supervisor assigned|No cleaning staff assigned/);
  assert.equal(h.requests[0].project,'project-one');
  h.requests[0].resolve(team);await settle();
  const view=h.render(),output=text(view);
  assert.match(output,/Supervisor.*David.*Cleaning Staff.*John \(You\)/);
  assert.equal(nodes(view).filter(node=>node.type==='Pressable').length,0);
  h.blur();h.render();assert.equal(h.requests.length,2,'returning to Timesheet refreshes assignments');
  h.requests[1].resolve([]);await settle();
  assert.match(text(h.render()),/No supervisor assigned.*No cleaning staff assigned/);
  h.blur();
});

test('team failures offer a retry, retain last loaded staff and ignore replies after blur', async () => {
  const h=componentHarness();h.render();
  h.requests[0].reject(Error('Network unavailable'));await settle();
  let view=h.render();
  assert.match(text(view),/Network unavailable.*Retry assigned team/);
  assert.doesNotMatch(text(view),/No supervisor assigned|No cleaning staff assigned/);
  nodes(view).find(node=>node.type==='Pressable').props.onPress();h.render();
  h.requests[1].resolve(team);await settle();h.render();
  h.blur();h.render();h.requests[2].reject(Error('Refresh failed'));await settle();
  view=h.render();assert.match(text(view),/Refresh failed.*David.*John/);
  h.blur();h.render();h.blur();
  h.requests[3].resolve([]);await settle();
  assert.deepEqual(h.currentMembers(),team,'a reply after leaving cannot replace the displayed roster');
});
