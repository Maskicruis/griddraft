'use strict';
const {normalize,cpm}=require('./engine.cjs');
const {buildNetwork}=require('./aoa.cjs');

// DAG reachability in bitsets, including paths through zero-duration milestones.
function reachability(ids,edges){
  const index=new Map(ids.map((id,i)=>[id,i])),next=ids.map(()=>[]),indegree=ids.map(()=>0);
  for(const edge of edges){
    if(!index.has(edge.from)||!index.has(edge.to))return null;
    const a=index.get(edge.from),b=index.get(edge.to);next[a].push(b);indegree[b]++;
  }
  const order=[];for(let i=0;i<ids.length;i++)if(!indegree[i])order.push(i);
  for(let cursor=0;cursor<order.length;cursor++)for(const b of next[order[cursor]])if(!--indegree[b])order.push(b);
  if(order.length!==ids.length)return null;
  const words=Math.ceil(ids.length/32),bits=ids.map(()=>new Uint32Array(words));
  for(const a of order.slice().reverse())for(const b of next[a]){
    bits[a][b>>>5]|=1<<(b&31);
    for(let word=0;word<words;word++)bits[a][word]|=bits[b][word];
  }
  return (from,to)=>from===to||Boolean(bits[index.get(from)]?.[index.get(to)>>>5]&(1<<(index.get(to)&31)));
}

function auditNetwork(input,network=buildNetwork(input)){
  const graph=normalize(input),analysis=cpm(graph),checks=[];
  const check=(id,label,ok)=>checks.push({id,label,ok:Boolean(ok)});
  const events=new Map(network.events.map(event=>[event.id,event]));
  const work=network.arrows.filter(arrow=>arrow.kind==='activity'),sourceWork=graph.nodes.filter(node=>node.kind!=='milestone');
  const sourceTime=new Map(analysis.nodes.map(node=>[node.id,node]));
  const forward=reachability([...events.keys()],network.arrows),source=reachability(graph.nodes.map(node=>node.id),graph.edges);
  check('numbering','事件编号唯一，箭尾编号小于箭头编号',events.size===network.events.length&&network.events.every(e=>Number.isInteger(e.id)&&e.id>0)&&network.arrows.every(a=>events.has(a.from)&&events.has(a.to)&&a.from<a.to));
  check('endpoints','单一起点、终点；全部事件均位于起终点之间',forward&&network.events.filter(e=>!network.arrows.some(a=>a.to===e.id)).length===1&&network.events.filter(e=>!network.arrows.some(a=>a.from===e.id)).length===1&&network.events.every(e=>forward(network.start,e.id)&&forward(e.id,network.finish)));
  check('unique-pairs','每项工作具有唯一的 i–j 代号',new Set(network.arrows.map(a=>a.from+'-'+a.to)).size===network.arrows.length);
  check('activity-coverage','源工作全部保留，名称及工期一致',work.length===sourceWork.length&&new Set(work.map(a=>a.activityId)).size===sourceWork.length&&sourceWork.every(n=>work.some(a=>a.activityId===n.id&&a.duration===n.duration&&a.label===n.label)));
  check('dummy-duration','虚工作持续时间为零；显式等待单独标识',network.arrows.every(a=>['activity','dummy','lag'].includes(a.kind)&&require('./time-values.cjs').validDays(a.duration)&&(a.kind!=='dummy'||a.duration===0)&&(a.kind!=='lag'||a.duration>0)));
  check('time-parameters','ES、EF、TF、FF 与事件时间一致',network.arrows.every(a=>{
    const from=events.get(a.from),to=events.get(a.to);
    return from&&to&&a.earlyStart===from.early&&a.earlyFinish===from.early+a.duration&&a.totalFloat===to.late-a.earlyFinish&&a.freeFloat===to.early-a.earlyFinish&&a.gapAtHead===a.freeFloat&&a.freeFloat>=0&&a.totalFloat>=a.freeFloat&&a.critical===(a.totalFloat===0);
  }));
  check('source-cpm','转换前后工期、各实工作 ES/EF/TF 一致',analysis.duration===network.duration&&work.every(a=>{
    const expected=sourceTime.get(a.activityId);
    return expected&&expected.es===a.earlyStart&&expected.ef===a.earlyFinish&&expected.tf===a.totalFloat;
  }));
  let equivalent=Boolean(source&&forward);
  if(equivalent)outer:for(const a of work)for(const b of work)if(a!==b&&source(a.activityId,b.activityId)!==forward(a.to,b.from)){equivalent=false;break outer;}
  check('dependency-equivalence','实工作之间的先后关系未新增、未遗漏',equivalent);
  return {version:1,status:checks.every(c=>c.ok)?'checks-passed':'issues-found',checks,
    duration:network.duration,events:network.events.length,activities:work.length,
    dummyWork:network.arrows.filter(a=>a.kind==='dummy').length,
    compactedJunctions:network.compactedJunctions??0,
    criticalActivities:work.filter(a=>a.critical).map(a=>a.activityId),
    notes:[
      '这是已实现绘图规则的程序检查，不等同于整部标准符合性鉴定。',
      '关键工作按计算工期作为完成约束判定（TF=0）；未设置独立的要求工期。',
      '仅支持 FS 和非负0.5逻辑日倍数的时滞；日历、资源约束、SS/FF/SF 尚未参与计算。',
      ...(graph.nodes.some(n=>n.estimated)?['包含模板占位工期，需补充本项目工期。']:[])
    ]};
}
module.exports={auditNetwork};
