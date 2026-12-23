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

// Recompute earliest and latest event times independently of AOA conversion.
// Following only zero-float, tight arcs must connect the whole critical route.
function verifyTiming(network,events){
  const incoming=new Map(),outgoing=new Map();
  for(const a of network.arrows){
    if(!events.has(a.from)||!events.has(a.to))return false;
    if(!incoming.has(a.to))incoming.set(a.to,[]);
    if(!outgoing.has(a.from))outgoing.set(a.from,[]);
    incoming.get(a.to).push(a);outgoing.get(a.from).push(a);
  }
  for(const e of network.events){
    const early=e.id===network.start?0:Math.max(...(incoming.get(e.id)||[]).map(a=>events.get(a.from).early+a.duration));
    const late=e.id===network.finish?network.duration:Math.min(...(outgoing.get(e.id)||[]).map(a=>events.get(a.to).late-a.duration));
    if(e.early!==early||e.late!==late||early>late)return false;
  }
  return true;
}
function auditNetwork(input,network=buildNetwork(input,{allowDraft:true}),{sheet}={}){
  const graph=normalize(input),draft=graph.nodes.some(n=>n.kind!=='milestone'&&n.duration===undefined);
  const analysis=draft?null:cpm(graph),checks=[];
  const check=(id,label,ok)=>checks.push({id,label,ok:Boolean(ok)});
  const events=new Map(network.events.map(event=>[event.id,event]));
  const work=network.arrows.filter(arrow=>arrow.kind==='activity'),sourceWork=graph.nodes.filter(node=>node.kind!=='milestone');
  const sourceTime=new Map(analysis?.nodes.map(node=>[node.id,node]));
  const forward=reachability([...events.keys()],network.arrows),source=reachability(graph.nodes.map(node=>node.id),graph.edges);
  check('numbering','事件编号唯一，箭尾编号小于箭头编号',events.size===network.events.length&&network.events.every(e=>Number.isInteger(e.id)&&e.id>0)&&network.arrows.every(a=>events.has(a.from)&&events.has(a.to)&&a.from<a.to));
  check('endpoints','单一起点、终点；全部事件均位于起终点之间',forward&&network.events.filter(e=>!network.arrows.some(a=>a.to===e.id)).length===1&&network.events.filter(e=>!network.arrows.some(a=>a.from===e.id)).length===1&&network.events.every(e=>forward(network.start,e.id)&&forward(e.id,network.finish)));
  check('unique-pairs','每项工作具有唯一的 i–j 代号',new Set(network.arrows.map(a=>a.from+'-'+a.to)).size===network.arrows.length);
  check('activity-coverage','源工作全部保留，名称及工期一致',work.length===sourceWork.length&&new Set(work.map(a=>a.activityId)).size===sourceWork.length&&sourceWork.every(n=>work.some(a=>a.activityId===n.id&&a.duration===n.duration&&a.label===n.label)));
  check('dummy-duration','虚工作持续时间为零；显式等待单独标识',network.arrows.every(a=>['activity','dummy','lag'].includes(a.kind)&&(draft&&a.kind==='activity'&&a.duration===undefined||require('./time-values.cjs').validDays(a.duration))&&(a.kind!=='dummy'||a.duration===0)&&(a.kind!=='lag'||a.duration>0)));
  if(!draft){
  check('event-times','逐事件正推、逆推校核最早及最迟时间',verifyTiming(network,events));
  const critical=network.arrows.filter(a=>a.critical);
  const path=reachability([...events.keys()],critical);
  check('critical-continuity','关键线路贯通起终点，关键箭线间没有时间间隔',
    path&&path(network.start,network.finish)&&critical.every(a=>path(network.start,a.from)&&path(a.to,network.finish)&&
      events.get(a.to)?.early===events.get(a.from)?.early+a.duration&&a.totalFloat===0));
  check('time-parameters','ES、EF、TF、FF 与事件时间一致',network.arrows.every(a=>{
    const from=events.get(a.from),to=events.get(a.to);
    return from&&to&&a.earlyStart===from.early&&a.earlyFinish===from.early+a.duration&&a.totalFloat===to.late-a.earlyFinish&&a.freeFloat===to.early-a.earlyFinish&&a.gapAtHead===a.freeFloat&&a.freeFloat>=0&&a.totalFloat>=a.freeFloat&&a.critical===(a.totalFloat===0);
  }));
  check('source-cpm','转换前后工期、各实工作 ES/EF/TF 一致',analysis.duration===network.duration&&work.every(a=>{
    const expected=sourceTime.get(a.activityId);
    return expected&&expected.es===a.earlyStart&&expected.ef===a.earlyFinish&&expected.tf===a.totalFloat;
  }));
  }else{
    check('draft','待填工期已保留，未推算时标、时差或关键线路',network.draft&&network.duration===undefined&&
      network.missing===sourceWork.filter(n=>n.duration===undefined).length&&network.arrows.every(a=>a.critical===undefined&&a.earlyStart===undefined&&a.totalFloat===undefined));
  }
  const markers=network.events.flatMap(e=>e.milestones.map(m=>({...m,at:e.early})));
  const originals=graph.nodes.filter(n=>n.kind==='milestone');
  check('milestones','里程碑编号、名称与数量完整，已计算的时刻与源计划一致',originals.length===markers.length&&originals.every(n=>
    markers.some(m=>m.id===n.id&&m.label===n.label&&(draft||sourceTime.get(n.id).es===m.at))));
  let equivalent=Boolean(source&&forward);
  if(equivalent)outer:for(const a of work)for(const b of work)if(a!==b&&source(a.activityId,b.activityId)!==forward(a.to,b.from)){equivalent=false;break outer;}
  check('dependency-equivalence','实工作之间的先后关系未新增、未遗漏',equivalent);
  const missing=sourceWork.filter(n=>n.duration===undefined).map(n=>n.id);
  const connected=new Set(graph.edges.flatMap(e=>[e.from,e.to]));
  const disconnected=graph.nodes.length>1?sourceWork.filter(n=>!connected.has(n.id)).map(n=>n.id):[];
  const valid=checks.every(c=>c.ok);
  // Geometric tests are separate from the semantic ones. Do not attempt to
  // route malformed external networks just to diagnose a structural error.
  const drawing=valid?(sheet||require('./sheet-check.cjs').checkDrawing(network)):null;
  return {version:1,status:!valid?'issues-found':draft?'draft-checked':'checks-passed',checks,drawing,missing,disconnected,
    redundantLinks:network.redundantLinks??0,...(draft?{draft:true}:{duration:network.duration}),events:network.events.length,activities:work.length,
    dummyWork:network.arrows.filter(a=>a.kind==='dummy').length,
    compactedJunctions:network.compactedJunctions??0,
    criticalActivities:work.filter(a=>a.critical).map(a=>a.activityId),
    notes:[
      '这是已实现绘图规则的程序检查，不等同于整部标准符合性鉴定。',
      draft?'部分工期待填写，暂不校核时标、时间参数和关键线路。':'关键工作按计算工期作为完成约束判定（TF=0），未设置独立的要求工期。',
      ...(disconnected.length?['源图有 '+disconnected.length+' 道独立工作，请复核是否漏接关系。']:[]),
      ...(graph.project?['模板按清单顺序初排，工序顺序及跨专业衔接需由项目人员确认。']:[]),
      '仅支持 FS 和非负0.5逻辑日倍数的时滞；日历、资源约束、SS/FF/SF 尚未参与计算。',
      ...(graph.nodes.some(n=>n.estimated&&n.duration!==undefined)?['包含模板占位工期，需补充本项目工期。']:[])
    ]};
}
module.exports={auditNetwork};
