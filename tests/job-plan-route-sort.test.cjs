const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('function jobPlanRouteSortKey('),end=html.indexOf('function renderJobPlanDateGroup(',start);
assert(start>=0&&end>start);
const load=IntlImpl=>new Function('Intl',html.slice(start,end)+';return sortJobPlanRowsBySimilarRoute;')(IntlImpl);
const sort=load(Intl), ids=rows=>rows.map(r=>r.id);
const row=(id,route,standbyTime='',displayAppendOrder=0)=>({id,route,standbyTime,displayAppendOrder});

test('natural route and time ordering, normalized separators, stable ties, blanks and appended rows',()=>{
  const rows=[
    row('new2','AAA','',2),row('empty',''),row('ten','LH-10'),row('late','LH-2','12:00'),
    row('first',' lh_2 ','8:00'),row('tie','ＬＨ／２','8:00'),row('new1','ZZZ','',1)
  ].map(Object.freeze);
  Object.freeze(rows);
  assert.deepEqual(ids(sort(rows)),['first','tie','late','ten','empty','new1','new2']);
  assert.deepEqual(ids(rows),['new2','empty','ten','late','first','tie','new1']);
});

test('Thai routes retain original localeCompare ordering; tied append orders still use IDs, not route names',()=>{
  const routes=['เชียงใหม่ 10','ลำปาง','ขอนแก่น','เชียงใหม่-2','นครสวรรค์','ขอนแก่น','กรุงเทพฯ'];
  const regular=routes.map((r,i)=>row(String(i),r,i===2?'9:00':'7:00'));
  const expected=regular.slice().sort((a,b)=>a.route.replaceAll(' ','-').localeCompare(b.route.replaceAll(' ','-'),['en','th'],{numeric:true,sensitivity:'base'})
    ||a.standbyTime.localeCompare(b.standbyTime,undefined,{numeric:true}));
  const appended=[row('z','AAA','',1),row('a','ZZZ','',1)];
  assert.deepEqual(ids(sort([...appended,...regular])),[...ids(expected),'a','z']);
  appended[0].route='แก้ชื่อ';assert.deepEqual(ids(sort([...regular,...appended])),[...ids(expected),'a','z']);
});

test('no collation setup at startup; comparators reused across day groups and redraws',()=>{
  let count=0;
  const trackedSort=load({Collator:function(...args){count++;return new Intl.Collator(...args);}});
  assert.deepEqual(trackedSort(null),[]);const one=[row('x','สาย 2')];
  assert.notEqual(trackedSort(one),one);assert.equal(count,0);
  for(let i=0;i<30;i++)trackedSort([...one,row('y','สาย 10'),row('z','สาย 2','9:00')]);
  assert.equal(count,2);
});
