const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function section(from,to){const a=html.indexOf(from),b=html.indexOf(to,a);assert(a>=0&&b>a,from);return html.slice(a,b);}
const script=[
  section('window.fbRecallAndDeleteJob =','window.fbDeleteJobPlanRow ='),
  section('async function _completeEmployeeStatusIntent(','async function _flushEmployeeStatusIntent('),
  section('function _prepareJobCompletion(','let _statusSaving='),
  section('function buildJobNoteText(','function getOpenEmployeeJobRows('),
  section('function clearJobLinkWhenLeavingGotJob(','function doSave('),
  section('function _buildJobDispatchPatch(','async function syncJobNoteToEmployee('),
  section('function _jobReassignPlanSignature(','function _jobReassignEmployeeSignature('),
  section('function _jobReassignHistory(','function _validateJobReassignmentEmployees('),
  section('function jobPlanMonthSignature(','let _jpMonthPreparing='),
  section('function _reserveJobDeletion(','function updateJobPlanField('),
  section('function renderJobPlanRowTR(','function jobPlanRouteSortKey(')
].join('\n');
function fixture(){
  const row={id:'j1',route:'A → B',workDate:'2026-12-07',standbyTime:'10:00',empId:'p',empName:'คนแรก',dispatched:true,assignmentState:'active',previousEmployeeStatus:'returning',previousEmployeeNote:'ก่อนรับงาน',previousEmployeeProvince:'เลย'};
  const emp={id:'p',status:'got_job',statusRevision:3,currentJobPlanId:'j1',note:'A → B',jobWorkDate:row.workDate,updatedAt:'before',statusHistory:[]};
  const db={jobPlan:{7:row},employees:{12:emp}},alerts=[],writes=[],messages=[];
  const win={_employeeListSynced:true,_fbConnected:true,fbDataReady:()=>true,_jobReassignDrafts:new Map()};
  const snapshot=v=>({val:()=>structuredClone(v)});
  const ctx=vm.createContext({
    db,window:win,navigator:{onLine:true},adminRole:'super',adminMode:true,_jpMonthCreating:false,_recordWriteBusy:{},
    _obHasFresh:()=>false,_isEmployeeDeleted:()=>false,_statusWrites:new Map(),_firebaseServerTimeOffset:0,
    SKE_WRITE_TIMEOUT_MS:10,SKE_APP_VERSION:'test',_withTimeout:p=>p,ref:(_,path)=>path,get:async path=>snapshot(db[path]),
    _acceptStatusAcknowledgement(){},_leaveStage:e=>e.leaveStage||'none',isPastWorkDate:()=>false,isCancelledJobPlanRow:()=>false,
    fmtJobDateFull:s=>s,fmtJobDate:s=>s,esc:s=>s,jobPlanEmpOptionsHTML:()=>'',jobPlanTimeOptionsHTML:()=>'',_jobTypeOptionsHTML:()=>'',
    jobPlanRows:[structuredClone(row)],alert:m=>alerts.push(m),confirm:m=>{messages.push(m);return true;},
    renderJobPlan(){},showDocUploadToast(){},console:{warn(){}},
    runTransaction:async(path,fn,opts)=>{
      assert.equal(opts.applyLocally,false);
      const [root,key]=path.split('/'),obj=key?db[root]:db,k=key||root;
      if(ctx.beforeTx)ctx.beforeTx(path,writes.length);
      const value=fn(structuredClone(obj[k]));
      if(value===undefined)return {committed:false,snapshot:snapshot(obj[k])};
      obj[k]=structuredClone(value);writes.push(path);
      ctx.jobPlanRows=Object.values(db.jobPlan||{});
      return {committed:true,snapshot:snapshot(value)};
    }
  });
  vm.runInContext(script,ctx);
  return {db,ctx,win,alerts,writes,messages,del:()=>ctx.delJobPlanRow('j1')};
}
test('super sees delete on dispatched rows; viewer cannot delete via UI or callable API',async()=>{
  const f=fixture(),row=f.db.jobPlan[7];
  assert.match(f.ctx.renderJobPlanRowTR(row),/delJobPlanRow/);
  assert.doesNotMatch(f.ctx.renderJobPlanRowTR({...row,pendingReassignment:{}}),/delJobPlanRow/);
  f.ctx.adminRole='viewer';
  assert.doesNotMatch(f.ctx.renderJobPlanRowTR(row),/delJobPlanRow/);
  assert.match(f.ctx.renderJobPlanRowTR({...row,dispatched:false}),/delJobPlanRow/);
  await f.del();await assert.rejects(f.win.fbRecallAndDeleteJob(row),/สิทธิ์เต็ม/);
  assert.equal(f.writes.length,0);
});
test('confirmation names the actual driver; cancelling, offline and stale data leave both records intact',async()=>{
  const f=fixture();f.ctx.confirm=()=>false;await f.del();assert.equal(f.writes.length,0);
  f.ctx.confirm=()=>true;f.win._fbConnected=false;await f.del();assert.equal(f.writes.length,0);
  f.win._fbConnected=true;f.db.jobPlan[7].empId='new';await f.del();assert.equal(f.writes.length,0);
  assert.equal(f.db.employees[12].status,'got_job');
});
test('recall restores previous status and removes only the confirmed row, even with a resend draft',async()=>{
  const f=fixture();f.win._jobReassignDrafts.set('j1',{targetId:'other'});
  f.db.jobPlan.other={id:'other',route:'A → B',empId:'someone',dispatched:true};
  await f.del();assert.deepEqual(f.alerts,[]);assert.match(f.messages[0],/คนแรก/);assert.match(f.messages[0],/A → B/);
  assert.deepEqual(Object.keys(f.db.jobPlan),['other']);assert.equal(f.win._jobReassignDrafts.size,0);
  const e=f.db.employees[12];assert.equal(e.status,'returning');assert.equal(e.note,'ก่อนรับงาน');assert.equal(e.province,'เลย');
  assert.equal(e.currentJobPlanId,null);assert.equal(e.statusRevision,4);assert.equal(e.statusHistory.length,1);
});
test('deleting a queued or completed trip does not change a different current assignment',async()=>{
  for(const assignmentState of ['queued','completed']){
    const f=fixture();f.db.jobPlan[7].assignmentState=assignmentState;f.ctx.jobPlanRows[0].assignmentState=assignmentState;
    f.db.employees[12].currentJobPlanId='other';const before=structuredClone(f.db.employees);
    await f.del();assert.equal(f.db.jobPlan,null);assert.deepEqual(f.db.employees,before);
  }
});
test('a driver update racing recall is preserved while removing the link',async()=>{
  const f=fixture();f.ctx.beforeTx=path=>{if(path==='employees/12')Object.assign(f.db.employees[12],{status:'traveling',note:'คนขับกรอก',updatedAt:'new'});};
  await f.del();const e=f.db.employees[12];assert.equal(e.status,'traveling');assert.equal(e.updatedAt,'new');
  assert.equal(e.note,'คนขับกรอก');assert.equal(e.currentJobPlanId,null);assert.equal(f.db.jobPlan,null);
});
test('lost connection after promotion: retry finalizes once without recalling the next job',async()=>{
  const f=fixture();
  f.db.jobPlan.q={id:'j2',route:'B → C',empId:'p',workDate:'2026-12-08',assignmentState:'queued',dispatched:true};
  f.ctx.beforeTx=(_,n)=>{if(n===2)throw Error('disconnect');};
  await f.del();assert.equal(f.alerts.length,1);assert.equal(f.db.employees[12].currentJobPlanId,'j2');
  assert.match(f.ctx.renderJobPlanRowTR(f.db.jobPlan[7]),/ลบต่อ/);assert.doesNotMatch(f.ctx.renderJobPlanRowTR(f.db.jobPlan.q),/delJobPlanRow/);
  f.ctx.beforeTx=null;await f.del();
  assert.deepEqual(Object.keys(f.db.jobPlan),['q']);assert.equal(f.db.jobPlan.q.assignmentState,'active');
  assert.equal(f.db.jobPlan.q.pendingDeletion,undefined);assert.equal(f.db.employees[12].statusRevision,4);
  assert.equal(f.db.employees[12].currentJobPlanId,'j2');assert.match(f.db.employees[12].note,/B → C/);
});
test('failure before driver acknowledgement leaves a recoverable plan; retry preserves an independent new job',async()=>{
  const f=fixture();
  f.ctx.beforeTx=path=>{if(path==='employees/12')throw Error('offline');};
  await f.del();assert.ok(f.db.jobPlan[7].pendingDeletion);assert.equal(f.db.employees[12].currentJobPlanId,'j1');
  f.ctx.beforeTx=null;Object.assign(f.db.employees[12],{currentJobPlanId:'new',note:'งานใหม่'});
  await f.del();assert.equal(f.db.jobPlan,null);assert.equal(f.db.employees[12].note,'งานใหม่');
  assert.equal(f.db.employees[12].currentJobPlanId,'new');
});
test('driver finish skips a queued job being removed and still records history if plan reconciliation fails',async()=>{
  const f=fixture(),events=[];
  Object.assign(f.ctx,{
    getCurrentEmployeeJobRow:()=>f.db.jobPlan[7],
    getOpenEmployeeJobRows:()=>[{id:'q',assignmentState:'queued',pendingDeletion:{rowId:'q'}},{id:'keep',assignmentState:'queued'}],
    _statusIntentCompleted:new Set(),_getStatusIntent:()=>null,_persistStatusIntents(){},_refreshStatusIntentUI(){},
    recordRunLogIfNeeded:()=>events.push('run'),recordRouteStatusTransition:()=>events.push('route'),setTimeout(){},_flushEmployeeStatusIntent(){}
  });
  const finishPlan=f.ctx._prepareJobCompletion(f.db.employees[12]);assert.equal(finishPlan.next.id,'keep');
  f.win.fbFinishStatusJobs=async()=>{throw Error('removed');};
  const entry={id:'finish',empId:'p',patch:{},meta:{finishPlan,prev:f.db.employees[12],finalStatus:'done'}};
  await f.ctx._completeEmployeeStatusIntent(entry,{});await f.ctx._completeEmployeeStatusIntent(entry,{});
  assert.deepEqual(events,['run','route']);
});
