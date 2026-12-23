'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {auditNetwork}=require('../src/network-audit.cjs');
const {buildNetwork}=require('../src/aoa.cjs');
const graph=require('../examples/engineering-reference.json');

test('engineering audit covers diagram invariants and CLI exposes the same report',()=>{
  const report=auditNetwork(graph);
  assert.equal(report.status,'checks-passed');
  assert.equal(report.checks.length,11);
  assert.ok(report.drawing.ok);
  assert.equal(report.duration,14);
  assert.deepEqual(report.criticalActivities,['C','G','J']);
  const result=spawnSync(process.execPath,[require.resolve('../bin/griddraft.cjs'),'audit','-'],{input:JSON.stringify(graph),encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),report);
});

test('audit detects corrupted float, missing activity, cycles and an extra dependency',()=>{
  const check=(change,id)=>{
    const network=buildNetwork(graph);change(network);
    const result=auditNetwork(graph,network);
    assert.equal(result.status,'issues-found');
    assert.equal(result.checks.find(c=>c.id===id).ok,false);
  };
  check(n=>n.arrows.find(a=>a.activityId==='F').freeFloat=99,'time-parameters');
  check(n=>n.arrows.splice(n.arrows.findIndex(a=>a.activityId==='F'),1),'activity-coverage');
  check(n=>n.arrows.push({from:n.finish,to:n.start,kind:'dummy',duration:0}),'endpoints');
  check(n=>{
    const a=n.arrows.find(a=>a.activityId==='D'),b=n.arrows.find(a=>a.activityId==='E');
    n.arrows.push({from:a.to,to:b.from,kind:'dummy',duration:0});
  },'dependency-equivalence');
});
