const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j);}
const source=[
  section('window.fbSetJobPlanPartner =','window.fbSaveJobPlanRows ='),
  section('function _jobPlanPartnerValues(','function fmtJobDate('),
  section('function renderJobPlanRowTR(','function jobPlanRouteSortKey('),
  section('async function onJobPlanEmpChange(','async function sendJobReassignment('),
  section('function exportJobPlanCSV(','function weekdayNumOf(')
].join('\n');
function setup(){
  const row={id:'job',workDate:'2026-12-12',route:'A–B',standbyTime:'15:00',remark:'',dispatched:false};
  const emp={id:'emp',name:'ชื่อเดียวกัน',plate:'11-1111',phone:'123',status:'traveling'};
  const win={fbDataReady:()=>true,_fbConnected:true};
  const nodes=Object.fromEntries(['jpOutsideDialog','jpOutsideRoute','jpOutsideName','jpOutsidePlate','jpOutsideMessage'].map(id=>[id,{}]));
  const dialog=nodes.jpOutsideDialog;Object.assign(dialog,{open:false,showModal(){this.open=true;},close(){this.open=false;},querySelectorAll:()=>[]});
  let saved=structuredClone(row);const writes=[],dispatches=[],alerts=[];
  const ctx=vm.createContext({window:win,document:{getElementById:id=>nodes[id]},adminMode:true,adminRole:'super',employees:[emp],jobPlanRows:[row],
    canDispatchJobPlan:()=>ctx.adminMode&&['super','viewer'].includes(ctx.adminRole),navigator:{onLine:true},db:{},_obHasFresh:()=>false,_recordWriteBusy:{},
    _deferredData:new Map([['jobPlan',{snapshot:{forEach:cb=>cb({key:'4',val:()=>saved})}}]]),_isEmployeeDeleted:()=>false,
    ref:(_,p)=>p,runTransaction:async(p,fn,opt)=>{assert.equal(p,'jobPlan/4');assert.equal(opt.applyLocally,false);
      const result=fn(structuredClone(saved));if(!result)return {committed:false};saved=structuredClone(result);writes.push(p);ctx.jobPlanRows=[structuredClone(saved)];return {committed:true};},
    fmtJobDateFull:x=>x,renderJobPlan(){},showDocUploadToast(){},showDocUploadPopup(){},hideDocUploadPopup(){},alert:m=>alerts.push(m),
    confirm:()=>true,isPastWorkDate:()=>false,saveJobPlan:async()=>{},syncJobNoteToEmployee:r=>{dispatches.push(r.id);return {assignmentState:'active'};},
    esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),_jobTypeOptionsHTML:()=>'',jobPlanTimeOptionsHTML:()=>''
  });
  vm.runInContext(source,ctx);return {ctx,emp,row,nodes,dialog,win,writes,dispatches,alerts,read:()=>saved};
}
test('select, save, reopen and edit a partner with the same name as a registered driver',async()=>{
  const f=setup(),{ctx,nodes,dialog}=f;
  assert.match(ctx.renderJobPlanRowTR(f.row),/รถร่วม — พิมพ์ชื่อและทะเบียน/);
  ctx.openJobPlanOutsideDriver('job');dialog.close();assert.equal(f.writes.length,0);
  ctx.openJobPlanOutsideDriver('job');nodes.jpOutsideName.value=' ชื่อเดียวกัน ';nodes.jpOutsidePlate.value=' ';
  await ctx.submitJobPlanOutsideDriver();assert.equal(dialog.open,true);assert.equal(f.writes.length,0);
  nodes.jpOutsidePlate.value=' 70-7777 ชลบุรี ';await ctx.submitJobPlanOutsideDriver();assert.equal(dialog.open,false);
  assert.deepEqual(f.read().externalDriver,{name:f.emp.name,plate:'70-7777 ชลบุรี'});assert.equal(f.read().empId,'');assert.equal(f.read().phone,'');
  ctx.openJobPlanOutsideDriver('job');assert.equal(nodes.jpOutsidePlate.value,'70-7777 ชลบุรี');nodes.jpOutsideName.value='คนขับ <A>';await ctx.submitJobPlanOutsideDriver();
  const view=ctx.renderJobPlanRowTR(f.read());assert.match(view,/คนขับ &lt;A&gt; \(รถร่วม\)/);assert.match(view,/70-7777 ชลบุรี/);assert.doesNotMatch(view,/onclick="dispatchJobPlanRow/);
  assert.equal(f.emp.status,'traveling');assert.equal(ctx.employees.length,1);
});
test('partner can be cleared or replaced with a registered employee without dispatching',async()=>{
  const f=setup();for(const id of ['',f.emp.id]){
    await f.win.fbSetJobPlanPartner(f.read(),{name:'ร่วม',plate:'ทะเบียน'});
    await f.ctx.onJobPlanEmpChange('job',id);assert.equal(f.read().externalDriver,undefined);assert.equal(f.read().empId,id);
    assert.equal(f.read().phone,id?f.emp.phone:'');assert.equal(f.read().dispatched,false);
  }
  assert.deepEqual(f.dispatches,[]);assert.equal(f.emp.status,'traveling');
});
test('a stale form, pending recall or reassignment, dispatched plan, offline or non-admin cannot replace the assignee',async()=>{
  const f=setup(),value={name:'A',plate:'B'},write=()=>f.win.fbSetJobPlanPartner(f.row,value);
  f.read().route='other';await assert.rejects(write);f.read().route=f.row.route;
  for(const k of ['pendingDeletion','pendingReassignment','dispatched']){f.read()[k]=true;await assert.rejects(write);delete f.read()[k];}
  f.win._fbConnected=false;await assert.rejects(write);f.win._fbConnected=true;f.ctx.adminMode=false;await assert.rejects(write);
  assert.deepEqual(f.writes,[]);
});
test('single and whole-day dispatch skip the partner; CSV has name and plate but no status',async()=>{
  const f=setup(),{ctx}=f;await f.win.fbSetJobPlanPartner(f.row,{name:'+คนขับ',plate:'70-7777'});
  const partner=f.read();ctx.jobPlanRows=[partner,{...f.row,id:'second',empId:f.emp.id,empName:f.emp.name}];
  await ctx.dispatchJobPlanRow('job');await ctx.dispatchJobPlan(f.row.workDate);assert.deepEqual(f.dispatches,['second']);
  assert.equal(partner.dispatched,false);let blob;ctx.Blob=Blob;ctx.URL={createObjectURL:b=>{blob=b;return 'test';},revokeObjectURL(){}};
  ctx.document.createElement=()=>({click(){},remove(){}});ctx.document.body={appendChild(){}};ctx.setTimeout=()=>{};ctx._jobTypeValue=()=>'';
  ctx.exportJobPlanCSV([partner],'test.csv');
  const csv=await blob.text();assert.match(csv,/,'\+คนขับ,70-7777,,,\s*$/);assert.doesNotMatch(csv,/ยังไม่มอบหมาย|รอจ่ายงาน/);
});
