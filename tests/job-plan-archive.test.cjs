const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function section(from,to){const a=html.indexOf(from),b=html.indexOf(to,a);assert(a>=0&&b>a);return html.slice(a,b);}
const script=section("let _jpOpenArchiveMonth=",'function currentJobPlanMonth(')+section('function jobPlanRowsInMonth(','function validateJobPlanMonthDeletion(')+section('function renderJobPlan(){','// เติมเส้นทาง');
function fixture(){
  const list={},nodes={},calls=[];
  const document={getElementById:id=>id==='jobPlanList'?list:nodes[id]};
  const rows=['2026-09-01','2026-10-02','2026-10-01','2026-11-01','2026-12-01'].map((workDate,i)=>({id:i,workDate}));
  const ctx=vm.createContext({document,window:{},jobPlanRows:rows,updateJobPlanMonthPreview(){},currentJobPlanMonth:()=>'2026-11',fmtJobMonthLabel:x=>x,
    renderJobPlanDateGroup:(d,rs)=>{calls.push(d);return rs.map(r=>'row:'+r.id+';').join('');},renderJobPlanMonthTools:mk=>{calls.push('tools:'+mk);return 'tools';}});
  vm.runInContext(script,ctx);ctx.renderJobPlan();
  for(const mk of ['2026-09','2026-10']){
    const classes=()=>({add(){},remove(){}}),body={classList:classes(),replaceChildren(){this.innerHTML='';}},button={setAttribute(k,v){this[k]=v;}};
    nodes['acc_jpmonth_'+mk]={body,button,classList:classes(),querySelector:s=>s==='button'?button:body};
  }
  return {ctx,rows,calls,list,sep:nodes['acc_jpmonth_2026-09'],oct:nodes['acc_jpmonth_2026-10']};
}
test('initial draw builds only current and future days, archived headers have empty bodies',()=>{
  const f=fixture();assert.deepEqual(f.calls,['2026-11-01','2026-12-01']);
  assert.match(f.list.innerHTML,/jpArchive_2026-10" class="acc-body hidden"[^>]*><\/div>/);assert(!f.list.innerHTML.includes('row:1;'));
});
test('opening/switching/collapsing draws only requested days, latest rows, and month actions',()=>{
  const f=fixture();f.calls.length=0;f.rows.push({id:'late',workDate:'2026-10-02'});
  f.ctx.toggleJobPlanMonth('2026-10');assert.deepEqual(f.calls,['tools:2026-10','2026-10-01','2026-10-02']);assert.match(f.oct.body.innerHTML,/row:late;/);
  f.ctx.toggleJobPlanMonth('2026-09');assert.equal(f.oct.body.innerHTML,'');assert.equal(f.oct.button['aria-expanded'],'false');assert.match(f.sep.body.innerHTML,/jpMonthTools_2026-09/);
  f.calls.length=0;f.ctx.toggleJobPlanMonth('2026-09');assert.deepEqual(f.calls,[]);assert.equal(f.sep.body.innerHTML,'');
});
test('realtime redraw preserves only the expanded archive; a removed month is forgotten',()=>{
  const f=fixture();f.ctx.toggleJobPlanMonth('2026-10');f.rows.push({id:'new',workDate:'2026-10-03'});
  f.calls.length=0;f.ctx.renderJobPlan();assert(f.list.innerHTML.includes('row:new;'));assert(!f.calls.includes('2026-09-01'));
  f.ctx.jobPlanRows=f.rows.filter(r=>!r.workDate.startsWith('2026-10'));f.ctx.renderJobPlan();assert(!f.list.innerHTML.includes('acc_jpmonth_2026-10'));
  f.ctx.jobPlanRows=f.rows;f.calls.length=0;f.ctx.renderJobPlan();assert.deepEqual(f.calls,['2026-11-01','2026-12-01']);
});
