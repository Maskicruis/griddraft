'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),p=require('../src/project.cjs'),d=require('../src/durations.cjs'),engine=require('../src/engine.cjs');
test('all four standard catalogs use the 92 source procedures, 80 supplied durations and 12 explicit blanks',()=>{
 const w=require('../src/workflow-defaults.cjs'),records=w.records();assert.equal(records.length,92);assert.equal(records.filter(r=>r.days===null).length,12);
 assert.deepEqual(Object.fromEntries(['wind','road','collector','substation'].map(s=>[s,records.filter(r=>r.scope===s).length])),{wind:24,road:17,collector:21,substation:30});
 assert.equal(records.find(r=>r.key==='wind.P05').days,.5);assert.equal(records.find(r=>r.key==='substation.P23').days,null);
 const defaults=d.parseDurations(d.blankDurationText());assert.equal(defaults.records.length,92);assert.equal(d.resolve(defaults,'wind.P05').days,.5);
 const graph=p.generateProject({version:1,name:'新标准模板',units:[{type:'wind',count:1},{type:'substation',count:1}]}).graph;
 assert.equal(graph.nodes.find(n=>n.id==='WT01.P05').duration,.5);assert.equal(graph.nodes.find(n=>n.id==='WT01.P01').duration,undefined);
 assert.equal(graph.nodes.find(n=>n.id==='SS01.P23').duration,undefined);assert.throws(()=>engine.cpm(graph),e=>e.code==='MISSING_DURATION');
});
test('new standard defaults append without replacing user TXT or old reference values, then preserve per-project overrides',()=>{
 const old='[wind.blinding]\n工期=7\n[wind.P05]\n工期=1.5\n[REF.R6]\n工程=substation\n工期=3\n';
 const merged=d.mergeWorkflowDefaults(old);assert.equal(merged.added,91);assert.ok(merged.text.startsWith(old));assert.equal(d.mergeWorkflowDefaults(merged.text).added,0);
 const catalog=d.parseDurations(merged.text),templates=d.applyTemplateDefaults(p.templates(),catalog),graph=p.generateProject({version:1,name:'覆盖默认',templates,units:[{type:'wind',count:1}]}).graph;
 assert.equal(graph.nodes.find(n=>n.id==='WT01.P05').duration,1.5);const node=graph.nodes.find(n=>n.id==='WT01.P05'),manual=engine.edit(graph,[{op:'put-node',node:{...node,duration:2.5}}]);
 assert.equal(d.applyGraphDefaults(manual,d.parseDurations(d.blankDurationText())).graph.nodes.find(n=>n.id===node.id).duration,2.5);
});
test('half-day CPM, AOA, engineering audit and resource intervals retain exact noninteger durations',()=>{
 const graph={version:1,title:'半天计划',nodes:[{id:'A',label:'测量',duration:.5},{id:'B',label:'施工',duration:1}],edges:[{id:'AB',from:'A',to:'B',lag:.5}]};
 assert.equal(engine.cpm(graph).duration,2);assert.equal(require('../src/network-audit.cjs').auditNetwork(graph).status,'checks-passed');
 assert.equal(require('../src/aoa.cjs').buildNetwork(graph).duration,2);assert.throws(()=>engine.normalize({...graph,nodes:[{id:'A',label:'invalid',duration:.1}]}),/工期/);
  const parallel={version:1,title:'半天共享资源',nodes:['WT01','WT02'].map(unit=>({id:unit+'.a',label:unit,unit,unitType:'wind',duration:.5})),edges:[]};
  const config={version:1,faces:[2],objective:'duration',transferDays:0,entryCode:'a',releaseCode:'a',resources:[{id:'people',label:'人员',capacity:1,rate:0,billing:'busy'}],materials:[],profiles:{'*':{resources:{people:1},materials:{}}},costs:{overheadPerDay:0,faceSetup:0,facePerDay:0}};
  const result=require('../src/planner.cjs').comparePlans(parallel,config);assert.equal(result.scenarios[0].duration,1);assert.deepEqual(result.scenarios[0].tasks.map(t=>t.start).sort(),[0,.5]);
});
test('default-file migration backs up existing content, appends the source catalog once, and preserves overrides',async t=>{
  const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),root=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft defaults migration '));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const old='[wind.P05]\n工期=2.5\n[REF.R6]\n工程=substation\n工期=3\n',store=require('../src/duration-store.cjs').createDurationStore(root);await store.importBytes(Buffer.from(old));
  const first=await store.ensureDefaults();assert.equal(first.added,91);assert.equal(d.resolve(first.catalog,'wind.P05').days,2.5);assert.equal((await store.history()).length,1);assert.equal((await store.ensureDefaults()).added,0);
});
