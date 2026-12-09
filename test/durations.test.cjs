'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const d=require('../src/durations.cjs'),p=require('../src/project.cjs'),e=require('../src/engine.cjs');
test('text defaults fill templates while preserving source values and manual per-unit overrides',()=>{
  const catalog=d.parseDurations('[wind.blinding]\n名称=垫层\n工期=3\n来源=测试输入\n');
  const templates=d.applyTemplateDefaults(p.compatibilityTemplates(),catalog);
  const graph=p.generateProject({version:1,name:'默认值',units:[{type:'wind',count:2}],templates}).graph;
  assert.equal(graph.nodes.find(n=>n.id==='WT01.blinding').duration,3);
  assert.equal(graph.nodes.find(n=>n.id==='WT01.blinding').durationBasis.days,3);
  const node=graph.nodes.find(n=>n.id==='WT01.blinding');
  const manual=e.edit(graph,[{op:'put-node',node:{...node,duration:7}}]);
  const next=d.applyGraphDefaults(manual,d.parseDurations('[wind.blinding]\n工期=4\n'));
  assert.equal(next.graph.nodes.find(n=>n.id==='WT01.blinding').duration,7);
  assert.equal(next.graph.nodes.find(n=>n.id==='WT01.blinding').durationBasis.mode,'manual');
  assert.equal(next.graph.nodes.find(n=>n.id==='WT02.blinding').duration,4);
  assert.deepEqual(e.normalize(JSON.parse(JSON.stringify(next.graph))),next.graph);
});
test('reference rows remain distinct, summary rows and wrong-scope bindings cannot be applied',()=>{
  const raw='[REF.R6]\n名称=垫层施工\n工程=substation\n工期=3\n性质=工序候选\n[REF.R16]\n名称=垫层浇筑\n工程=substation\n工期=1\n性质=工序候选\n';
  assert.equal(d.parseDurations(raw).records.length,2);
  assert.equal(d.resolve(d.parseDurations(raw),'REF.R6'),null);
  assert.throws(()=>d.parseDurations(raw+'[wind.blinding]\n引用=REF.R6\n'),/工程范围/);
  const ref=d.parseDurations(raw+'[substation.blinding]\n引用=REF.R6\n');
  assert.equal(d.resolve(ref,'substation.blinding').days,3);
  assert.throws(()=>d.parseDurations('[REF.R2]\n工程=substation\n工期=195\n性质=汇总候选\n[substation.civil]\n引用=REF.R2'),/汇总/);
  assert.throws(()=>d.parseDurations('[wind.blinding]\n工期=abc'),/整数/);
  assert.throws(()=>d.parseDurations('[wind.blinding]\n工期=3\n[wind.blinding]\n工期=4'),/重复/);
});
