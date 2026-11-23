const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');
const {load} = createLoader();
const invoice = load('src/utils/invoiceDocument.ts');
const team = load('src/utils/historyTeam.ts');
const row = (overrides={}) => ({reviewId:'review-one',id:'JOB-1',type:'House',status:'completed',date:'2026-10-20',displayDate:'20 Oct 2026',projectAddress:'10 <Road> & Lane',scheduledHours:2,workedHours:2,approvedHours:null,hourlyRate:30,workerId:'worker-one',workerName:'Sam <script>alert(1)</script>',clientId:'',clientName:'',clientAddress:'',icon:'house',...overrides});

test('invoice uses recorded hours or actual approved hours and sums rounded AUD line amounts',()=>{
  const doc=invoice.createInvoiceDocument([row({workedHours:1.5,hourlyRate:33.33}),row({reviewId:'review-two',id:'JOB-2',workedHours:3,approvedHours:2.25,hourlyRate:20})],new Date(2026,9,20));
  assert.equal(doc.total,95);assert.deepEqual(doc.rows.map(item=>item.cents),[5000,4500]);
  assert.match(doc.html,/\$95\.00/);assert.match(doc.html,/Billable hours/);assert.match(doc.html,/Not provided/);
  assert.deepEqual(doc.rows.map(item=>item.hours),[1.5,2.25]);
  assert.match(doc.referenceNumber,/^ZAV-REF-20261020-[A-Z0-9]+$/);
  assert.doesNotMatch(doc.html,/Invoice number|Approved hours|Account name|Worked hours/i);
  assert.equal(doc.invoiceNumber,undefined);
  assert.equal(doc.worker.accountName,undefined);assert.equal(doc.worker.accountNumber,'Not provided');
  assert.ok(!doc.html.includes('12345678'));assert.ok(!doc.html.includes('INV-2026-0041'));
});

test('invoice rejects mixed workers, duplicate reviews, invalid hours/rates, and missing required data',()=>{
  assert.throws(()=>invoice.createInvoiceDocument([]),/Select at least/);
  assert.throws(()=>invoice.createInvoiceDocument([row(),row({reviewId:'two',workerId:'worker-two'})]),/only one worker/);
  assert.throws(()=>invoice.createInvoiceDocument([row(),row()]),/duplicate/);
  assert.throws(()=>invoice.createInvoiceDocument([row({status:'incomplete'})]),/Only completed jobs/);
  for(const overrides of [{workedHours:NaN},{hourlyRate:-1},{approvedHours:Infinity},{date:'unknown'},{workerName:''}]){
    assert.throws(()=>invoice.createInvoiceDocument([row(overrides)]));
  }
});

test('dynamic invoice text is escaped and company details are fixed instead of read from saved records',()=>{
  const doc=invoice.createInvoiceDocument([row({companyName:'Client <b>Ltd</b>',companyAddress:'Old company street',workerAddress:'Sam\'s "Street" & Lane',workerAccountName:"Sam's Account"})]);
  assert.ok(!doc.html.includes('<script>'));assert.ok(!doc.html.includes('<b>Ltd</b>'));
  assert.match(doc.html,/Sam &lt;script&gt;/);assert.match(doc.html,/Sam&#39;s &quot;Street&quot; &amp; Lane/);
  assert.equal(doc.company.name,'Zavvers');assert.ok(!doc.html.includes('Old company street'));
  assert.ok(!doc.html.includes('Sam&#39;s Account'));assert.equal(invoice.escapeHtml('&<>"\''),'&amp;&lt;&gt;&quot;&#39;');
});

test('each preview document has a distinct reference even at the same instant and retains the exact company details',()=>{
  const date=new Date(2026,10,11,12);
  const first=invoice.createInvoiceDocument([row()],date);
  const second=invoice.createInvoiceDocument([row()],date);
  assert.notEqual(first.referenceNumber,second.referenceNumber);
  for(const doc of [first,second]) {
    assert.match(doc.referenceNumber,/^ZAV-REF-20261111-[A-Z0-9]+$/);
    assert.ok(doc.html.includes(`Reference: ${doc.referenceNumber}`));
    assert.ok(doc.html.includes(`<title>Invoice ${doc.referenceNumber}</title>`));
    assert.deepEqual(doc.company,{name:'Zavvers',addressLine1:'14A Newbury Street Balga',addressLine2:'WA 6061',email:'connect@zavvers.com.au',phone:'1800 957 229'});
    for(const value of Object.values(doc.company)) assert.ok(doc.html.includes(value));
  }
  first.company.name='Changed by caller';
  assert.equal(invoice.createInvoiceDocument([row()],date).company.name,'Zavvers');
  assert.throws(()=>invoice.createInvoiceDocument([row()],new Date(NaN)),/date must be valid/);
});

test('zero billable hours remain zero when approved, without showing a separate approval column',()=>{
  const doc=invoice.createInvoiceDocument([row({workedHours:3,approvedHours:0})]);
  assert.equal(doc.rows[0].hours,0);assert.equal(doc.total,0);
  assert.match(doc.html,/<td class="number">0\.00<\/td>/);
  assert.doesNotMatch(doc.html,/Approved hours|Worked hours/i);
});

test('native PDF generation shares its actual file and native print receives the full HTML',async()=>{
  const calls=[];
  const {load}=createLoader({
    'expo-print':{printToFileAsync:async options=>{calls.push(['pdf',options]);return{uri:'file:///cache/invoice.pdf'};},printAsync:async options=>{calls.push(['print',options]);}},
    'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async(uri,options)=>{calls.push(['share',uri,options]);}},
  });
  const service=load('src/services/invoiceOutputService.ts');const html=invoice.createInvoiceDocument([row()]).html;
  await service.outputInvoice(html,'pdf');await service.outputInvoice(html,'print');
  assert.equal(calls[0][1].html,html);assert.equal(calls[1][1],'file:///cache/invoice.pdf');
  assert.equal(calls[1][2].mimeType,'application/pdf');assert.equal(calls[1][2].UTI,'com.adobe.pdf');assert.equal(calls[2][1].html,html);
});

test('PDF failures and unsupported sharing never claim success; cancellation is recognized',async()=>{
  let shared=false;
  const {load}=createLoader({
    'expo-print':{printToFileAsync:async()=>{throw Error('PDF rendering failed');}},
    'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async()=>{shared=true;}},
  });
  const output=load('src/services/invoiceOutputService.ts');
  await assert.rejects(output.outputInvoice('<html>Invoice</html>','pdf'),/PDF rendering failed/);assert.equal(shared,false);
  const unavailable=createLoader({'expo-print':{},'expo-sharing':{isAvailableAsync:async()=>false}}).load('src/services/invoiceOutputService.ts');
  await assert.rejects(unavailable.outputInvoice('<html>Invoice</html>','pdf'),/sharing is unavailable/);
  assert.equal(output.isInvoiceOutputCancelled({code:'ERR_PRINT_INCOMPLETE'}),true);
  assert.equal(output.isInvoiceOutputCancelled(Error('Sharing cancelled')),true);
  assert.equal(output.isInvoiceOutputCancelled(Error('Printer unavailable')),false);
});

test('team data keeps project roles, deduplicates supervisors, and labels live assignments honestly',()=>{
  const result=team.normalizeHistoryTeam({basis:'current_assignments',capturedAt:null,members:[
    {id:'a',name:'Alex',role:'Cleaner',baseRole:'Cleaner'},
    {id:'b',name:'Beth',role:'Cleaner',baseRole:'Supervisor'},
    {id:'a',name:'Alex',role:'Supervisor',baseRole:'Cleaner'},
  ]});
  assert.deepEqual(result.members.map(member=>[member.id,member.role]),[['a','Supervisor'],['b','Cleaner']]);
  assert.match(team.historyTeamLabel(result),/Current assignments/);
  const snapshot=team.normalizeHistoryTeam({basis:'shift_start_snapshot',capturedAt:'2026-10-20T00:00:00Z',members:[]});
  assert.match(team.historyTeamLabel(snapshot),/shift started/);assert.deepEqual(snapshot.members,[]);
  assert.throws(()=>team.normalizeHistoryTeam({basis:'snapshot',members:[]}),/unsupported/);
  assert.throws(()=>team.normalizeHistoryTeam({basis:'shift_start_snapshot',capturedAt:null,members:[]}),/capture time/);
  assert.throws(()=>team.normalizeHistoryTeam({basis:'current_assignments',members:[{id:'a',name:'Alex',role:'Admin'}]}),/invalid/);
});

test('history-team RPC uses the existing session token and never queries unrestricted team tables',async()=>{
  const calls=[];
  const {load}=createLoader({
    '../lib/supabase':{supabase:{rpc:async(name,args)=>{calls.push([name,args]);return{data:{success:true,data:{basis:'current_assignments',capturedAt:null,members:[]}},error:null};}}},
    '../utils/currentUser':{getMobileSessionToken:async()=>'fixture-token',clearCurrentSession:async()=>{}},
  });
  const service=load('src/services/historyService.ts');await service.loadHistoryTeam('review-one');
  assert.deepEqual(calls,[['mobile_get_history_team',{p_review_id:'review-one',p_token:'fixture-token'}]]);
});


test('saved invoice records reject malformed storage instead of crashing the native preview',async()=>{
  let raw='[null]';
  const {load}=createLoader({'@react-native-async-storage/async-storage':{getItem:async()=>raw,setItem:async()=>{}}});
  const storage=load('src/utils/invoiceStorage.ts');
  await assert.rejects(storage.loadInvoiceRecords(),/incomplete/);
  raw='broken JSON';await assert.rejects(storage.loadInvoiceRecords(),/invalid/);
  raw=JSON.stringify([row()]);assert.equal((await storage.loadInvoiceRecords())[0].workerId,'worker-one');
  await assert.rejects(storage.saveInvoiceRecords([row(),row({reviewId:'two',workerId:'two'})]),/only one worker/);
});

test('location RPC deadline settles a hung request without exposing or rewriting its payload',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {load}=createLoader({'../lib/supabase':{supabase:{}},'../utils/currentUser':{getMobileSessionToken:async()=>null}});
  const service=load('src/services/gpsAuditService.ts');
  let complete;const response=new Promise(resolve=>{complete=resolve;});
  const bounded=service.boundedLocationRequest(response,3000);
  t.mock.timers.tick(3000);
  await assert.rejects(bounded,/timed out/);
  complete({success:true});
});
