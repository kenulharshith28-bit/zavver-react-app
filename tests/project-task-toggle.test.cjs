const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

const alice = {staffId:'worker-one',name:'Alice',username:'alice',completedAt:'2026-11-12T10:00:00Z'};
const bob = {staffId:'worker-two',name:'Bob',username:'bob',completedAt:'2026-11-12T10:01:00Z'};
const task = {id:'task-one',status:'completed',name:'Clean floor',description:'',completedByName:'Alice',
  completedByCurrentUser:true,completions:[alice]};
function harness() {
  const calls=[];let token='private-session',error=null,response;
  const loader=createLoader({
    '../utils/currentUser':{getMobileSessionToken:async()=>token,clearCurrentSession:async()=>{}},
    '../lib/supabase':{supabase:{rpc:async(name,args)=>{
      calls.push({name,args});
      const status=name==='mobile_complete_project_task'?'completed':'pending';
      return {data:response===undefined?{success:true,data:{taskId:args.p_project_task_id,status,
        completedBy:status==='completed'?'worker-one':null,completedAt:status==='completed'?alice.completedAt:null,
        completedByCurrentUser:status==='completed',completions:status==='completed'?[alice]:[]}}:response,error};
    }}},
    '@expo/vector-icons':{Ionicons:'Icon'},
    'react-native':{ActivityIndicator:'ActivityIndicator',Pressable:'Pressable',Text:'Text',View:'View',StyleSheet:{create:value=>value}},
    '../styles/zavverTheme':{colors:{}},
  });
  return {loader,calls,service:loader.load('src/services/projectTasksService.ts'),
    setToken:value=>{token=value;},setError:value=>{error=value;},setResponse:value=>{response=value;}};
}
function checkboxes(node,result=[]) {
  if(Array.isArray(node)){node.forEach(child=>checkboxes(child,result));return result;}
  if(!node||typeof node!=='object')return result;
  if(node.props?.accessibilityRole==='checkbox')result.push(node);
  checkboxes(node.props?.children,result);return result;
}

test('a completed checkbox can be pressed to untick and the server-confirmed status renders unchecked',async()=>{
  const h=harness(),Checklist=h.loader.load('src/components/ProjectTaskChecklist.tsx').default;
  const props={tasks:[task],onToggle:current=>h.service.setProjectTaskStatus(current.id,'review-one',current.completedByCurrentUser?'pending':'completed')};
  const completed=checkboxes(Checklist(props))[0];
  assert.equal(completed.props.disabled,false);assert.equal(completed.props.accessibilityState.checked,true);
  const saved=await completed.props.onPress();assert.equal(saved.status,'pending');assert.equal(saved.completedBy,null);
  assert.deepEqual(h.calls,[{name:'mobile_uncomplete_project_task',args:{p_token:'private-session',p_project_task_id:'task-one',p_job_review_id:'review-one'}}]);
  const pending=checkboxes(Checklist({...props,tasks:[{...task,...saved}]}))[0];
  assert.equal(pending.props.accessibilityState.checked,false);await pending.props.onPress();
  assert.equal(h.calls[1].name,'mobile_complete_project_task');
});

function textContent(node) {
  if(Array.isArray(node))return node.map(textContent).join('');
  if(node==null||typeof node==='boolean')return '';
  if(typeof node!=='object')return String(node);
  return textContent(node.props?.children);
}

test('Bob sees Alice while unchecked, adds his tick, and Alice removes only hers',async()=>{
  const h=harness(),Checklist=h.loader.load('src/components/ProjectTaskChecklist.tsx').default;
  const props={tasks:[{...task,completedByCurrentUser:false}],
    onToggle:current=>h.service.setProjectTaskStatus(current.id,'review-one',current.completedByCurrentUser?'pending':'completed')};
  const initial=Checklist(props),row=checkboxes(initial)[0];
  assert.equal(row.props.accessibilityState.checked,false);
  assert.match(textContent(initial),/Completed by Alice/);
  h.setResponse({success:true,data:{taskId:task.id,status:'completed',completedByCurrentUser:true,completions:[alice,bob]}});
  const both=await row.props.onPress();
  assert.equal(h.calls[0].name,'mobile_complete_project_task');
  assert.match(textContent(Checklist({...props,tasks:[{...task,...both}]})),/Completed by Alice, Bob/);
  h.setResponse({success:true,data:{taskId:task.id,status:'completed',completedBy:bob.staffId,
    completedByCurrentUser:false,completions:[bob]}});
  const remaining=await checkboxes(Checklist({...props,tasks:[{...task,...both}]}))[0].props.onPress();
  assert.equal(h.calls[1].name,'mobile_uncomplete_project_task');
  const afterUndo=Checklist({...props,tasks:[{...task,...remaining}]});
  assert.equal(checkboxes(afterUndo)[0].props.accessibilityState.checked,false);
  assert.match(textContent(afterUndo),/Completed by Bob/);
  assert.doesNotMatch(textContent(afterUndo),/Alice/);
});

test('read-only and in-flight task rows stay disabled in both directions',()=>{
  const h=harness(),Checklist=h.loader.load('src/components/ProjectTaskChecklist.tsx').default;
  for(const status of ['pending','completed'])for(const lock of [{readOnly:true},{updatingTaskId:'other-task'}]){
    const row=checkboxes(Checklist({tasks:[{...task,status}],onToggle:()=>{},...lock}))[0];
    assert.equal(row.props.disabled,true);assert.equal(row.props.accessibilityState.disabled,true);
  }
});

test('task edits fail on missing sessions, rejected saves and mismatched server confirmations',async()=>{
  const h=harness();h.setToken(null);
  await assert.rejects(h.service.setProjectTaskStatus('task-one','review-one','pending'),/session has expired/);
  assert.equal(h.calls.length,0);h.setToken('private-session');
  h.setError({code:'P0001',message:'The shift is not active',details:'private-session'});
  await assert.rejects(h.service.setProjectTaskStatus('task-one','review-one','pending'),/not active/);
  assert.ok(!JSON.stringify(h.loader.logs).includes('private-session'));
  h.setError(null);
  for(const data of [null,{success:false},{success:true,data:{taskId:'other-task',status:'pending'}},
    {success:true,data:{taskId:'task-one',status:'completed'}},
    {success:true,data:{taskId:'task-one',status:'pending',completedByCurrentUser:true,completions:[]}},
    {success:true,data:{taskId:'task-one',status:'pending',completedByCurrentUser:false,completions:[bob]}}]){
    h.setResponse(data);await assert.rejects(h.service.setProjectTaskStatus('task-one','review-one','pending'),/Unable to update/);
  }
  assert.equal(h.calls.length,7,'each user action sends once; failures are not replayed');
});
