'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateProject}=require('../src/project.cjs');
const {normalize,cpm}=require('../src/engine.cjs');
const {buildSummary,renderSummary}=require('../src/summary.cjs');
const {makeFaceNetwork,rangeOf}=require('../src/face-view.cjs');
const {renderNetwork}=require('../src/aoa.cjs');
const {createPresentation}=require('../src/presentation.cjs');
const {comparePlans}=require('../src/planner.cjs');
const brief=require('../examples/project-brief.json');
const summary=g=>buildSummary(g,{allowDraft:true});
const nine=()=>generateProject({...brief,units:[{type:'wind',count:9,faceCount:1}]}).graph;

test('27 turbines: one shared P09 per face, no edits to source IDs, durations or gates',async()=>{
  const {graph}=generateProject(brief),snapshot=structuredClone(graph);
  const s=summary(graph);
  assert.deepEqual(s.faces.map(f=>[f.label,f.range]),[
    ['工作面1 · 风机工程','WT01–WT09'],['工作面1 · 升压站工程','SS01'],['工作面1 · 集电线路工程','CL01'],
    ['工作面2 · 风机工程','WT10–WT18'],['工作面3 · 风机工程','WT19–WT27']]);
  assert.equal(s.faces[0].stepCount,24);
  assert.equal(s.faces[0].missing,3);
  const originals=graph.nodes.filter(n=>s.faces[0].sourceIds.includes(n.id));
  assert.equal(originals.filter(n=>n.kind==='milestone').length,9);
  assert.equal(originals.filter(n=>n.kind!=='milestone').length,216);
  const svg=await renderSummary(s);
  assert.equal((svg.match(/data-module=/g)||[]).length,5);
  assert.match(svg,/全场受电及并网条件确认/);
  assert.doesNotMatch(await renderSummary(s,{relations:true}),/data-face-overview/);
  const net=makeFaceNetwork(graph,s),work=net.arrows.filter(a=>a.activityId);
  assert.equal(net.originalMissing,87);
  assert.equal(net.sourceActivities,699);
  assert.equal(net.duration,undefined);
  assert.equal(work.length,123);
  assert.deepEqual(work.filter(a=>a.label.includes('模板安装与钢筋绑扎')).map(a=>a.activityId).sort(),['WT01.P09','WT10.P09','WT19.P09']);
  const {pages}=await createPresentation(graph,{networkView:'summary'});
  assert.equal(pages.length,31);
  assert.equal(pages[1].items.length,699);
  assert.equal(pages[1].compact.items.length,123);
  assert.equal(pages.find(p=>p.unit==='WT09').members.length,9);
  assert.deepEqual(graph,snapshot);
});
test('single face stays identifiable and any duration or link discrepancy is visible separately',()=>{
  const g=nine(),s=summary(g),net=makeFaceNetwork(g,s);
  assert.equal(s.faces.length,1);
  const svg=renderNetwork(net,{view:'logic'});
  assert.match(svg,/工作面1 · 风机工程 · WT01–WT09/);
  assert.equal(net.arrows.filter(a=>a.activityId==='WT01.P09').length,1);
  assert.equal(net.arrows.find(a=>a.activityId==='WT01.P09').duration,5);
  const node=g.nodes.find(n=>n.id==='WT05.P09');
  node.duration=6;
  const changed=summary(g);
  assert.deepEqual(changed.faces.map(f=>f.range),['WT01–WT04、WT06–WT09','WT05']);
  assert.equal(makeFaceNetwork(g,changed).arrows.filter(a=>a.activityId?.endsWith('.P09')).length,2);
  node.duration=5;
  g.edges.find(e=>e.to==='WT04.P09').lag=1;
  assert.equal(summary(g).faces.length,2);
  g.edges.push({from:'WT01.P10',to:'WT03.P15',id:'extra'});
  assert.equal(summary(g).faces.length,4);
});
test('explicit assignments and nonconsecutive unit lists survive normalization and rendering',()=>{
  const g=nine();
  assert.equal(rangeOf(['WT10','WT09','WT01','WT03']),'WT01、WT03、WT09–WT10');
  assert.throws(()=>normalize({...g,workFaces:{WT01:0}}),/工作面/);
  const custom=normalize({...g,workFaces:{WT02:2,WT07:2}});
  assert.deepEqual(summary(custom).faces.map(f=>f.range),['WT01、WT03–WT06、WT08–WT09','WT02、WT07']);
  const {graph}=generateProject({...brief,units:[{type:'wind',count:9,faceCount:2}]});
  assert.deepEqual(summary(graph).faces.map(f=>f.range),['WT01–WT05','WT06–WT09']);
  assert.throws(()=>generateProject({...brief,units:[{type:'wind',count:2,faceCount:3}]}),/工作面/);
});
test('planning groups use actual optimizer assignments, not the contiguous default; CPM remains unchanged',()=>{
  const g=require('../examples/workfaces-demo.json');
  const r=comparePlans(g,require('../examples/workfaces-constraints.json'));
  for(const s of r.scenarios){
    const groups=s.displayGroups.filter(g=>g.type==='wind');
    assert.equal(groups.length,s.faceCount);
    for(const f of s.faces)assert.deepEqual(groups[f.face-1].units,[...f.units].sort());
    const workFaces=Object.fromEntries(s.faces.flatMap(f=>f.units.map(id=>[id,f.face])));
    const assigned=normalize({...g,workFaces}),sum=summary(assigned),net=makeFaceNetwork(assigned,sum);
    assert.deepEqual(sum.faces.map(f=>f.range),s.displayGroups.map(f=>f.range));
    assert.equal(net.duration,cpm(g).duration);
    assert.equal(s.tasks.length,g.nodes.length);
    assert.equal(g.workFaces,undefined);
  }
});
