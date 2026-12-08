'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createDurationStore}=require('../src/duration-store.cjs');
async function temporary(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft software '));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
test('conversational default edits keep reference rows, reject stale changes and restore backed-up text',async t=>{
  const root=await temporary(t),seed=path.join(root,'工期默认值.txt');
  const original='# private source\n[REF.R5]\n名称=垫层来源\n工程=wind\n工期=3\n[wind.blinding]\n名称=垫层\n引用=REF.R5\n';
  await fs.writeFile(seed,original);const store=createDurationStore(path.join(root,'user'),seed,{getProjectRoot:async()=>root});
  const current=await store.read();await assert.rejects(()=>store.patch([{key:'REF.R5',days:8}],current.catalog.hash),/基准/);
  const changed=await store.patch([{key:'wind.blinding',days:5}],current.catalog.hash);
  const next=await store.read();assert.equal(next.catalog.records[0].days,3);assert.equal(next.catalog.records[1].days,5);assert.equal(next.catalog.records[1].ref,null);
  await assert.rejects(()=>store.patch([{key:'wind.blinding',days:7}],current.catalog.hash),/已变化/);
  assert.equal((await store.history())[0].id,changed.historyId);
  await store.restore(changed.historyId,next.catalog.hash);assert.equal((await store.read()).text,original);
});
test('controlled material imports expose Excel validation and file tokens without inventing IDs',async t=>{
  const root=await temporary(t),store=createDurationStore(root),graph=require('../examples/engineering-reference.json');
  const inputs={graph:{bytes:Buffer.from(JSON.stringify(graph)),path:path.join(root,'plan.json'),name:'plan.json'},excel:{bytes:await fs.readFile(path.resolve(__dirname,'../examples/excel-plan.xlsx')),name:'plan.xlsx'}};
  const materials=require('../src/materials.cjs').createMaterialManager({home:{readFile:async id=>inputs[id]},durationStore:store,cacheFile:path.join(root,'cache.json'),writeCache:async()=>{},chooseFile:async()=>null});
  const opened=await materials.load('graph','graph');assert.deepEqual(materials.adopt(opened.token).graph,require('../src/engine.cjs').normalize(graph));assert.throws(()=>materials.adopt('unknown'),/过期/);
  const inspection=await materials.load('excel','excel');assert.equal(inspection.canGenerate,true);assert.ok((await materials.generate()).nodes.length>0);
  const mapped=await materials.configure({sheet:inspection.selected,mapping:{id:null}});assert.equal(mapped.canGenerate,false);await assert.rejects(()=>materials.generate(),/待核对/);
});
test('agent software tools import a whole graph, change defaults, and apply only eligible project durations',async t=>{
  const root=await temporary(t),store=createDurationStore(root);await store.importBytes(Buffer.from('[wind.blinding]\n名称=风机垫层\n工期=3\n'));
  const engine=require('../src/engine.cjs'),graph=engine.normalize({version:1,title:'test',nodes:[{id:'WT01-blinding',label:'垫层',unit:'WT01',unitType:'wind',duration:1,estimated:true}],edges:[]});
  const workspace={graph,actions:[],replace(value){this.graph=engine.normalize(value);return {changed:true};}},tools={},events=[];
  require('../src/agent-operations.cjs').registerAgentOperations((name,desc,params,run)=>tools[name]=run,workspace,{loadMaterial:async()=>({graph,token:'local-token',name:'plan.json'}),getDurationCatalog:async()=>(await store.read()).catalog,patchDurations:(p,h)=>store.patch(p,h),durationHistory:()=>store.history()},event=>events.push(event));
  await tools.load_material({type:'graph',fileId:'plan.json'});assert.deepEqual(workspace.actions,[{action:'adopt_file',token:'local-token'}]);
  const current=await store.read();await tools.update_duration_defaults({expectedHash:current.catalog.hash,patches:[{key:'wind.blinding',days:6}]});
  await tools.apply_duration_defaults();assert.equal(workspace.graph.nodes[0].duration,6);assert.match(events[0].text,/备份/);
});
test('agent interface actions reject arbitrary commands, paths and invalid scales',()=>{
  const validate=require('../src/interface-actions.cjs').validateAction,graph=require('../examples/fuyu-demo.json');
  assert.throws(()=>validate({action:'exec',command:'bad'},graph),/不支持/);
  assert.throws(()=>validate({action:'export_svg',filename:'../outside'},graph),/文件名/);
  assert.throws(()=>validate({action:'zoom',scale:99},graph),/缩放/);
  const value=validate({action:'configure_model',provider:'compatible',endpoint:'https://api.siliconflow.cn/v1',model:'deepseek-ai/DeepSeek-V3',key:'never-send'},graph);assert.equal(value.key,undefined);
});
