const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.join(__dirname,'..'),html=fs.readFileSync(path.join(base,'index.html'),'utf8'),wasm=fs.readFileSync(path.join(base,'route-engine/similarity-v1.wasm'));
function source(s,e){const i=html.indexOf(s),j=html.indexOf(e,i);assert(i>=0&&j>i,s);return html.slice(i,j);}
const core=source('function _skeDistancePointToSegmentMeters','function _skeEvaluateRouteDeviation')+
  source('function _skeSampleRoutePoints','function _skeRouteCatalogSnapshot');
function env(extra={}){const c=vm.createContext({WebAssembly,AbortController,URL,setTimeout,clearTimeout,SKE_ROUTE_CLUSTER_TOLERANCE_M:5000,SKE_ROUTE_CLUSTER_SIMILARITY:.85,
  document:{baseURI:'https://example.invalid/ske-statusv29/'},fetch:async url=>{assert.equal(url.pathname,'/ske-statusv29/route-engine/similarity-v1.wasm');return {ok:true,arrayBuffer:async()=>wasm};},...extra});
  vm.runInContext(core,c);return c;}
function fixture(){
  let state=0x534b4501;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const rows=Array.from({length:96},(_,i)=>{
    const pair=i%3,lane=Math.floor(i/3)%6,n=37+(i*11)%55;
    const pts=Array.from({length:n},(_,k)=>{const t=k/(n-1);return {
      lat:12+pair+2*t+.004*(random()-.5),lng:99+pair*.4+.2*t+.11*lane*Math.sin(Math.PI*t)+.008*Math.sin(3*Math.PI*t)+.004*(random()-.5)};});
    if(i%21===0)pts.reverse();if(i%22===0)pts[8]=pts[7];
    if(i%17===0)pts[3]={lat:'bad',lng:100};
    if(i%13===0)pts[10]={lat:String(pts[10].lat),lng:pts[10].lng};
    const at=new Date(Date.UTC(2026,7,1,0,i)).toISOString();
    return {id:'test-'+i,env:'fixture',name:'test',empId:'d'+(i%19),endedAt:at,updatedAt:at,state:'completed',baselineEligible:i%12!==0,referenceState:i%23===0?'approved':'provisional',points:pts,routeCode:'TEST-'+pair,routeKey:'PROVINCE:TEST-'+pair};});
  // Short, degenerate and just below/at/above 5 km. These records exercise the same sampling as the app.
  const point=lat=>({lat,lng:100});
  const edges=[[],[point(0)],...[0,5000,4999.999,5000.001].map(m=>[point(m/110540),point(m/110540)])];
  for(const [i,pts] of edges.entries()){
    rows.push({...rows[0],id:'edge-'+i,points:pts,routeCode:'TEST-EDGE',routeKey:'PROVINCE:EDGE',referenceState:'provisional'});
  }
  return rows;
}
test('production Rust module matches original on 5253 pairs, exact references and ordered group membership',async()=>{
  const c=env(),rows=fixture();
  const reference=c._skeClusterRoutePaths(rows);
  const kernel=await c._skeLoadRouteKernel();assert(kernel);
  let calls=0,ambiguous=0;const score=c._skeCreateRouteScorer({...kernel,score:(...args)=>{calls++;const n=kernel.score(...args);if(n<0)ambiguous++;return n;}});
  for(let i=0;i<rows.length;i++)for(let j=i;j<rows.length;j++)assert.equal(score(rows[i],rows[j]),c._skeRoutePathSimilarity(rows[i],rows[j]),rows[i].id+' / '+rows[j].id);
  assert.equal(calls,5253);assert(ambiguous>0,'exact threshold resolved by JS');
  const shape=clusters=>JSON.stringify(clusters.map(k=>[k.referenceTrack.id,k.tracks.map(t=>t.id)]));
  assert.equal(shape(c._skeClusterRoutePaths(rows)),shape(reference));
});
test('ring can compare more than 256 tracks without truncation, aliasing or stale samples',async()=>{
  const c=env(),k=await c._skeLoadRouteKernel();const score=c._skeCreateRouteScorer(k);
  const rows=Array.from({length:1025},(_,i)=>({id:i,points:[{lat:i%80,lng:i%120},{lat:i%80+0.2,lng:i%120}]}));
  // Fill all slots; next replacement would otherwise overwrite the first operand.
  for(let i=0;i<256;i++)score(rows[i],rows[i]);
  for(let i=256;i<rows.length;i++){for(const a of [rows[i-256],rows[0],rows[i]])assert.equal(score(a,rows[i]),c._skeRoutePathSimilarity(a,rows[i]));}
  const x=rows[2],y=rows[3];x.points=y.points;assert.equal(c._skeCreateRouteScorer(k)(x,y),1);
});
test('safe fallback for unsupported, blocked, invalid or stalled Wasm; only one asset request',async()=>{
  let fetches=0;const f=env({fetch:async()=>{fetches++;throw Error('offline');}});assert.equal(fetches,0);
  const results=await Promise.all([f._skeLoadRouteKernel(),f._skeLoadRouteKernel()]);assert.deepEqual(results,[null,null]);assert.equal(fetches,1);
  const unsupported=env({WebAssembly:undefined,fetch:()=>assert.fail('must not fetch')});assert.equal(await unsupported._skeLoadRouteKernel(),null);
  const invalid=env({fetch:async()=>({ok:true,arrayBuffer:async()=>new Uint8Array([0])})});assert.equal(await invalid._skeLoadRouteKernel(),null);
  const stalled=env({setTimeout:f=>setTimeout(f,1),fetch:()=>new Promise(()=>{})});assert.equal(await stalled._skeLoadRouteKernel(),null);
  const k=await env()._skeLoadRouteKernel(),r=fixture();const trap=f._skeCreateRouteScorer({...k,score(){throw Error('trap');}});
  assert.equal(trap(r[0],r[1]),f._skeRoutePathSimilarity(r[0],r[1]));assert.equal(f._skeCreateRouteScorer(null),f._skeRoutePathSimilarity);
});
