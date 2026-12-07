'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {comparePlans,materialDay}=require('../src/planner.cjs');
const {spawnSync}=require('node:child_process');
function simple(count=27){return {version:1,title:'等长机组验证',nodes:Array.from({length:count},(_,i)=>({id:'WT'+(i+1)+'.work',label:'机组'+(i+1),duration:10,unit:'WT'+(i+1),unitType:'wind'})),edges:[]};}
function config(){return {version:1,faces:[2,3],objective:'duration',resources:[{id:'people',label:'人员',capacity:3,rate:0}],materials:[],profiles:{'*':{resources:{people:1}}},costs:{overheadPerDay:0,faceSetup:100000,facePerDay:0}};}

test('27 equal 10-day units require 140 vs 90 days for 2 vs 3 working faces',()=>{
  const c=config(),g=simple(),before=JSON.stringify(g);const r=comparePlans(g,c);
  assert.deepEqual(r.scenarios.map(s=>s.duration),[140,90]);
  assert.equal(r.recommended,'faces-3');assert.equal(r.optimality,'best-found');
  assert.equal(JSON.stringify(g),before);
  c.objective='cost';assert.equal(comparePlans(g,c).recommended,'faces-2');
  c.dueDay=100;assert.equal(comparePlans(g,c).recommended,'faces-3');
  c.budget=200000;assert.equal(comparePlans(g,c).recommended,null);
});
test('shared personnel bottleneck, deliveries and missing rates constrain recommendations',()=>{
  const c=config();c.resources[0].capacity=2;
  const r=comparePlans(simple(),c);assert.deepEqual(r.scenarios.map(s=>s.duration),[140,140]);
  for(const s of r.scenarios)assert.ok(s.utilization[0].peak<=2);
  c.materials=[{id:'steel',label:'钢材',initial:0,price:5,deliveries:[{day:20,quantity:27}]}];c.profiles['*'].materials={steel:1};
  const m=comparePlans(simple(),c);assert.ok(m.scenarios.every(s=>s.tasks.every(t=>t.start>=20)));
  c.resources[0].rate=null;c.objective='cost';assert.equal(comparePlans(simple(),c).recommended,null);
  c.materials[0].deliveries[0].quantity=26;assert.ok(comparePlans(simple(),c).scenarios.every(s=>!s.feasible));
});
test('material reservation preserves stock at future reservations when backfilling',()=>{
  const m={initial:1,deliveries:[{day:10,quantity:1}]};
  assert.equal(materialDay(m,[{time:5,quantity:1}],1,0),10);
  assert.equal(materialDay(m,[{time:5,quantity:1}],2,0),Infinity);
});
test('resources and all technical predecessors remain feasible in every returned schedule',()=>{
  const c=config();c.faces=[1,2,3];c.resources[0].capacity=2;
  const g=simple(9);g.nodes=g.nodes.flatMap(n=>[n,{...n,id:n.unit+'.next',label:'下道',duration:3}]);
  g.edges=Array.from({length:9},(_,i)=>({id:'E'+i,from:'WT'+(i+1)+'.work',to:'WT'+(i+1)+'.next',lag:2}));
  const r=comparePlans(g,c);
  for(const s of r.scenarios){
    const byId=new Map(s.tasks.map(t=>[t.id,t]));
    for(const edge of g.edges)assert.ok(byId.get(edge.to).start>=byId.get(edge.from).end+edge.lag);
    for(const time of s.tasks.flatMap(t=>[t.start,t.end]))assert.ok(s.tasks.filter(t=>t.start<=time&&t.end>time).length<=2);
    for(const face of s.faces){for(let i=1;i<face.units.length;i++)assert.ok(byId.get(face.units[i]+'.work').start>=byId.get(face.units[i-1]+'.next').end);}
  }
});
test('placeholder durations, missing demands, invalid stock and excessive face counts are explicit',()=>{
  const g=simple(3),c=config();g.nodes[0].estimated=true;
  assert.throws(()=>comparePlans(g,c),/占位/);delete g.nodes[0].estimated;
  c.profiles={};assert.throws(()=>comparePlans(g,c),/未配置/);
  c.profiles={'*':{resources:{people:4}}};assert.throws(()=>comparePlans(g,c),/超过/);
  c.profiles={'*':{resources:{people:1}}};c.faces=[4];assert.throws(()=>comparePlans(g,c),/不能超过/);
});

test('full 27-turbine demonstration includes station, collector, road and material/capacity feasibility',()=>{
  const graph=require('../examples/workfaces-demo.json'),config=structuredClone(require('../examples/workfaces-constraints.json'));
  config.faces=[2,3];const r=comparePlans(graph,config);
  assert.deepEqual(r.scenarios.map(s=>s.duration),[147,103]);
  for(const s of r.scenarios){
    const tasks=new Map(s.tasks.map(t=>[t.id,t]));
    assert.ok(s.tasks.some(t=>t.id==='SS01.ready'));
    for(const e of graph.edges)assert.ok(tasks.get(e.to).start>=tasks.get(e.from).end+(e.lag??0));
    for(const u of s.utilization)assert.ok(u.peak<=u.capacity);
    assert.equal(s.materials.find(m=>m.id==='concrete').quantity,2900);
    assert.equal(s.materials.find(m=>m.id==='cable').quantity,300);
  }
  assert.equal(r.estimated,118);
});

test('resource constraints survive graph save/reopen and CLI returns reproducible JSON',()=>{
  const engine=require('../src/engine.cjs'),c=config(),graph=engine.normalize({...simple(),planning:{version:1,config:c}});
  const reopened=engine.normalize(JSON.parse(JSON.stringify(graph)));assert.deepEqual(reopened,graph);
  const result=spawnSync(process.execPath,[require.resolve('../bin/griddraft.cjs'),'plan','-'],{input:JSON.stringify(reopened),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),JSON.parse(JSON.stringify(comparePlans(reopened))));
});
