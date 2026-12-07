'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildNetwork,renderNetwork}=require('../src/aoa.cjs');
const {timeGeometry,logicGeometry}=require('../src/time-layout.cjs');
const {routePoints}=require('../src/network-route.cjs');
function scenario(){
  const nodes=[],edges=[];
  for(let unit=0;unit<12;unit++)for(let step=0;step<5;step++){
    const id='T'+unit+'-'+step;
    nodes.push({id,label:'第'+unit+'分区综合楼基础混凝土浇筑养护及质量验收工序'+step,duration:step===0?120:step===1?1:20});
    if(step)edges.push({id:'E'+id,from:'T'+unit+'-'+(step-1),to:id});
  }
  return {version:1,title:'长周期与密集工序',nodes,edges};
}
test('adaptive time layout preserves proportional clock and separates every label and nearby event',()=>{
  const graph=scenario(),network=buildNetwork(graph),before=JSON.stringify(network);
  const layout=timeGeometry(network,{viewport:{width:1000,height:650}});
  assert.equal(JSON.stringify(network),before);
  assert.ok(Number.isFinite(layout.score));
  assert.ok(layout.width/layout.height<6);
  const labels=[...layout.labels.values()];
  assert.equal(labels.length,network.arrows.filter(row=>row.activityId||row.kind==='lag').length);
  for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++){
    const a=labels[i],b=labels[j];
    assert.ok(a.left+a.width<=b.left||b.left+b.width<=a.left||a.top+a.height<=b.top||b.top+b.height<=a.top,'Label boxes overlap');
  }
  for(const event of network.events){
    const p=layout.locations.get(event.id);
    assert.ok(Math.abs(p.x-layout.margin-event.early*layout.scale)<1e-6);
  }
  const points=[...layout.locations.values()];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)if(points[i].y===points[j].y)assert.ok(Math.abs(points[i].x-points[j].x)>=38);
  const svg=renderNetwork(network);
  assert.equal((svg.match(/data-label-for=/g)||[]).length,labels.length);
  assert.doesNotMatch(svg,/network-flow/);
  assert.match(renderNetwork(network,{animated:true}),/prefers-reduced-motion/);
  const logic=logicGeometry(network),structural=renderNetwork(network,{view:'logic'});
  assert.equal(logic.labels.size,labels.length);
  assert.equal((structural.match(/data-label-for=/g)||[]).length,labels.length);
  assert.doesNotMatch(structural,/…/);
});

test('engineering figure has separate durations below arrows, white events and top/bottom rulers',()=>{
  const network=buildNetwork(require('../examples/engineering-reference.json'));
  const layout=timeGeometry(network),svg=renderNetwork(network);
  assert.equal((svg.match(/data-duration-for=/g)||[]).length,9);
  assert.equal((svg.match(/>D14<\/text>/g)||[]).length,2);
  for(const a of network.arrows.filter(a=>a.activityId)){
    const box=layout.labels.get(a.id),y=layout.routeY.get(a.id);
    assert.ok(box.top+box.height<y);
    assert.ok(box.durationY>y);
  }
  assert.match(svg,/<circle [^>]*fill="#fff"/);
  assert.match(svg,/stroke="#c4262e" stroke-width="3"/);
  assert.match(svg,/stroke="#202a36" stroke-width="1.6"/);
});

test('reference arrows cannot run through an unrelated event circle when changing lanes',()=>{
  const network=buildNetwork(require('../examples/engineering-reference.json'));
  const distance=(p,a,b)=>{
    const t=Math.max(0,Math.min(1,((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/((b.x-a.x)**2+(b.y-a.y)**2)));
    return Math.hypot(p.x-a.x-t*(b.x-a.x),p.y-a.y-t*(b.y-a.y));
  };
  for(const layout of [timeGeometry(network),logicGeometry(network)])for(const a of network.arrows){
    const points=routePoints(layout.locations.get(a.from),layout.locations.get(a.to),layout.routeY.get(a.id));
    for(let i=1;i<points.length;i++)assert.ok(points[i].x>=points[i-1].x,'Time cannot run backwards');
    for(const event of network.events)if(event.id!==a.from&&event.id!==a.to)for(let i=1;i<points.length;i++)
      assert.ok(distance(layout.locations.get(event.id),points[i-1],points[i])>=15,`${a.id} crosses event ${event.id}`);
  }
});
test('manual scale remains uniform and animation does not change time or geometry',()=>{
  const network=buildNetwork(require('../examples/fuyu-demo.json'));
  assert.equal(timeGeometry(network,{pixelsPerDay:20}).scale,20);
  const still=renderNetwork(network),animated=renderNetwork(network,{animated:true});
  assert.equal(still.match(/viewBox="([^"]+)"/)[1],animated.match(/viewBox="([^"]+)"/)[1]);
  assert.match(renderNetwork(network,{view:'logic',animated:true}),/grid-flow/);
  assert.throws(()=>renderNetwork(network,{pixelsPerDay:0}),/像素/);
});
