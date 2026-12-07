'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { cpm } = require('../src/engine.cjs');
const { buildNetwork, renderNetwork } = require('../src/aoa.cjs');
const fuyu = require('../examples/fuyu-demo.json');

function successors(edges) {
  const next = new Map();
  for (const {from, to} of edges) {
    if (!next.has(from)) next.set(from, []);
    next.get(from).push(to);
  }
  return next;
}

function canReach(next, from, to) {
  const seen = new Set(), remaining = [from];
  while (remaining.length) {
    const here = remaining.pop();
    if (here === to) return true;
    if (seen.has(here)) continue;
    seen.add(here);
    remaining.push(...(next.get(here) || []));
  }
  return false;
}

test('the Fuyu example produces a unique start and finish, dummy work and 34-day critical route', () => {
  const network = buildNetwork(fuyu);
  assert.equal(network.duration, 34);
  assert.equal(network.kind, 'activity-on-arrow');
  assert.deepEqual(network.arrows.filter(a => a.kind === 'activity' && a.critical).map(a => a.activityId), ['RD','F08-P','F08-B','CL-L']);
  assert.ok(network.arrows.some(a => a.kind === 'dummy'));
  assert.ok(network.arrows.some(a => a.kind === 'activity' && a.freeFloat > 0));
  const output = renderNetwork(network);
  assert.match(output, /双代号时标网络图/);
  assert.match(output, /D34/);
  assert.match(output, /stroke-dasharray=/);
  assert.match(output, /data-kind="activity" data-critical="true"/);
  assert.match(output, / Q[\d.]+ /);
  assert.equal(output, renderNetwork(buildNetwork(fuyu)));
  assert.doesNotMatch(renderNetwork(network,{view:'logic'}), />D34<| Q[\d.]+ /);
});

test('the published engineering teaching example retains its 14-day critical path and work floats',()=>{
  const network=buildNetwork(require('../examples/engineering-reference.json'));
  const work=new Map(network.arrows.filter(a=>a.activityId).map(a=>[a.activityId,a]));
  assert.equal(network.duration,14);
  assert.deepEqual([...work.values()].filter(a=>a.critical).map(a=>a.activityId),['C','G','J']);
  for(const [id,es,ef,tf,ff] of [['A',0,3,1,0],['B',0,4,1,0],['C',0,7,0,0],['D',3,8,1,0],
    ['E',4,6,1,1],['F',8,13,1,1],['G',7,10,0,0],['H',7,12,2,2],['J',10,14,0,0]]){
    const a=work.get(id);
    assert.deepEqual([a.earlyStart,a.earlyFinish,a.totalFloat,a.freeFloat],[es,ef,tf,ff],id);
  }
  // There is one i-j pair per arrow, including necessary dummy work. A diagram
  // may use different event numbers from the source teaching drawing.
  assert.ok(network.compactedJunctions>0);
  const early=new Map(network.events.map(e=>[e.id,e.early]));
  for(const a of network.arrows)assert.equal(a.freeFloat,early.get(a.to)-a.earlyFinish);
});

test('a dummy contraction preserves a labelled milestone and its following float',()=>{
  const network=buildNetwork({version:1,title:'保留验收事件',nodes:[
    {id:'A',label:'A',duration:2},{id:'B',label:'B',duration:5},
    {id:'M',label:'验收节点',kind:'milestone',duration:0},{id:'C',label:'C',duration:1}
  ],edges:[{id:'am',from:'A',to:'M'},{id:'mc',from:'M',to:'C'},{id:'bc',from:'B',to:'C'}]});
  const milestone=network.events.find(e=>e.milestones.some(m=>m.id==='M'));
  assert.equal(milestone.early,2);
  const a=network.arrows.find(a=>a.activityId==='A');
  assert.equal(a.freeFloat,0);
  assert.equal(a.sourceFreeFloat,0);
  assert.ok(network.arrows.some(a=>a.kind==='dummy'&&a.freeFloat===3));
});

test('branching work retains source AON float separately from its AOA event float',()=>{
  const network=buildNetwork({version:1,title:'分叉后分别汇合',nodes:[
    {id:'A',label:'A',duration:2},{id:'B',label:'B',duration:5},{id:'E',label:'E',duration:4},
    {id:'C',label:'C',duration:1},{id:'D',label:'D',duration:1}
  ],edges:[['A','C'],['B','C'],['A','D'],['B','D'],['E','D']].map(([from,to],i)=>({id:'E'+i,from,to}))});
  const a=network.arrows.find(a=>a.activityId==='A');
  assert.equal(a.sourceFreeFloat,3);
  assert.equal(a.freeFloat,0);
  assert.equal(a.gapAtHead,0);
  assert.equal(network.arrows.filter(d=>d.from===a.to&&d.kind==='dummy').length,2);
});

test('converted networks preserve reachability and CPM across merged and parallel paths', () => {
  let seed = 64;
  const random = max => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed >>> 8) % max;
  };
  for (let sample = 0; sample < 70; sample++) {
    const nodes = Array.from({length:9}, (_,i) => {
      const kind = random(5) === 0 ? 'milestone' : 'task';
      return {id:'T'+i,label:'工序 '+i,kind,duration:kind==='milestone'?0:random(8)};
    });
    const edges = [];
    for (let i=0;i<nodes.length;i++) for (let j=i+1;j<nodes.length;j++) {
      if (random(4)===0) edges.push({id:'L'+i+'-'+j,from:nodes[i].id,to:nodes[j].id,lag:random(4)});
    }
    const graph = {version:1,title:'测试 '+sample,nodes,edges};
    const network = buildNetwork(graph);
    const from = successors(edges), to = successors(network.arrows);
    const work = network.arrows.filter(a => a.kind==='activity');
    assert.equal(network.duration, cpm(graph).duration);
    assert.equal(new Set(network.arrows.map(a => a.from+'-'+a.to)).size,network.arrows.length);
    for (const event of network.events) {
      assert.ok(canReach(to,network.start,event.id));
      assert.ok(canReach(to,event.id,network.finish));
    }
    assert.ok(network.arrows.every(a => a.from<a.to));
    for (const a of work) for (const b of work) {
      if(a===b) continue;
      assert.equal(canReach(to,a.to,b.from),canReach(from,a.activityId,b.activityId),`sample ${sample}, ${a.activityId} → ${b.activityId}`);
    }
  }
});
