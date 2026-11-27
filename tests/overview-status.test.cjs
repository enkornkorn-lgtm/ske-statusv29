const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function section(from,to){const a=html.indexOf(from),b=html.indexOf(to,a);assert(a>=0&&b>a);return html.slice(a,b);}
const code=section('const STATUSES=[','// "จบงาน"')+section('function renderStatusPersonRow','function renderStatusGroupedByProvince')
  +section('function _skeStatusFingerprint','function _isEmployeeStatusPatch')+section('function clearJobLinkWhenLeavingGotJob','function doSave()');
function fixture(){
  const emp={id:'E',status:'repairing',name:'คนขับ',plate:'รถ 1',note:'งาน',currentJobPlanId:'งาน 1'},items={};
  const province={replaceChildren(){this.value='';},add(){}};
  const form={dataset:{},elements:{province},closest:()=>dialog,querySelector:s=>items[s]??={}};
  const dialog={open:false,showModal(){this.open=true;},close(){this.open=false;},querySelector:()=>form};
  const field={querySelector:()=>({})},summary={},writes=[],leaves=[],alerts=[];
  const ctx=vm.createContext({adminMode:true,adminRole:'super',employees:[emp],document:{getElementById:id=>({overviewStatusDialog:dialog,overviewProvinceField:field,overviewStatusSummary:summary}[id])},
    esc:String,Option:class {},PROVINCES:['เลย'],isValidProvince:s=>s==='เลย',getS:id=>ctx.statuses.find(s=>s.id===id),alert:s=>alerts.push(s),confirm:()=>true,
    isLeaveActiveToday:e=>!!e.onLeave,_leaveIdentity:()=>'',_leaveRunAction:async(...args)=>{leaves.push(args);return true;},
    fbPatchEmployee:async(...args)=>{writes.push(args);},_skeRouteStatusFields:()=>({}),recordRouteStatusTransition(){},recordRunLogIfNeeded(){},renderAdmin(){},showDocUploadToast(){}});
  for(const k of ['avatarImg','skeIcon','phoneLink','lineLink','leaveTodayBadge','renderEmployeePhoneLocation','renderEmployeeRouteDeviation','statusTimeShort'])ctx[k]=()=>'';
  vm.runInContext(code+';this.statuses=STATUSES;',ctx);
  return {ctx,emp,form,field,dialog,writes,leaves,alerts,choose:(value,status=emp.status)=>ctx.adminQuickStatus({value,dataset:{employeeId:'E',status}}),save:()=>ctx.saveOverviewStatus(form)};
}
test('each overview row lists every vehicle status and leave, with no free-text action',()=>{
  const {ctx,emp}=fixture(),ids=Array.from(ctx.statuses,s=>s.id);assert.equal(ids.length,10);
  for(const st of ctx.statuses){
    const row=ctx.renderStatusPersonRow({...emp,status:st.id},st);
    assert.deepEqual([...row.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]),['',...ids,'leave']);
    assert(row.includes('value="'+st.id+'" disabled'));assert(!row.includes('พิมพ์เอง'));
  }
  ctx.adminRole='viewer';assert(!ctx.renderStatusPersonRow(emp,ctx.statuses[0]).includes('<select'));
});
test('every different status confirms before a targeted write; four statuses require a valid province',async()=>{
  for(const target of fixture().ctx.statuses){
    const r=fixture();if(r.emp.status===target.id)r.emp.status='loading';
    await r.choose(target.id);assert.equal(r.writes.length,0);assert(r.dialog.open);
    if(['standby','traveling','returning','done'].includes(target.id)){
      assert.equal(r.field.hidden,false);r.form.elements.province.value='ผิด';await r.save();assert.equal(r.writes.length,0);r.form.elements.province.value='เลย';
    }else assert.equal(r.field.hidden,true);
    await r.save();assert.equal(r.writes.length,1);const [id,patch,opts]=r.writes[0];
    assert.equal(id,r.emp.id);assert.equal(patch.status,target.id);assert.equal(opts.source,'admin-quick-status');assert.equal(opts.expected.status,r.emp.status);
    assert(!('note' in patch));assert(!('onLeave' in patch));assert.equal(!!patch.standbyAt,target.id==='standby');
    if(target.id==='got_job')assert(!('currentJobPlanId' in patch));
    assert.equal(r.dialog.open,false);
  }
});
test('leave stays a distinct confirmed action; cancel, invalid, inactive, and stale selections do not write',async()=>{
  const r=fixture();r.ctx.confirm=()=>false;await r.choose('leave');assert.equal(r.leaves.length,0);
  r.ctx.confirm=()=>true;await r.choose('leave');assert.equal(r.leaves[0][1],'quick-start');assert.equal(r.writes.length,0);
  for(const id of ['overview_label','finish_job','inactive','repairing']){await r.choose(id);assert(!r.dialog.open);}
  await r.choose('got_job');r.dialog.close();await r.save();assert.equal(r.writes.length,0);
  for(const change of [r=>{r.emp.status='traveling';},r=>{r.emp.onLeave=true;},r=>{r.ctx.adminRole='viewer';},r=>{r.emp.plate='รถ 2';}]){
    const x=fixture();await x.choose('got_job');change(x);await x.save();assert.equal(x.writes.length,0);
  }
  r.emp.plate='';await r.choose('standby');assert(!r.dialog.open);
});
test('server rechecks live status, leave, plate and conflict without limiting changes to standby',()=>{
  const guard=section("if(source==='admin-quick-status'&&","const event={id:requestId");
  const run=(current,target,extra={})=>vm.runInNewContext('(function(){'+guard+'return true;})()',
    {current,base:{plate:'1'},source:'admin-quick-status',patch:{status:target},adminMode:true,adminRole:'super',STATUSES:fixture().ctx.statuses,
     _leaveStage:r=>r.onLeave?'active':'none',_skeStatusFingerprint:r=>r.revision,expected:1,...extra});
  const row={status:'traveling',plate:'1',revision:1};assert.equal(run(row,'got_job'),true);
  for(const value of [{...row,onLeave:true},{...row,status:'inactive'},{...row,plate:'2'},{...row,revision:2}])assert(!run(value,'got_job'));
  for(const target of ['custom','traveling','finish_job','leave'])assert(!run(row,target));
  assert(!run(row,'got_job',{adminRole:'viewer'}));
});
