'use strict';

const { normalize, cpm, GraphError } = require('./engine.cjs');
const stages = new Map(require('../data/workflow-defaults.json').records.map(row=>[row.key,row]));

// Only use a named work section if a catalog row or its saved source matches.
// An imported ID that happens to look like P01 is insufficient.
function section(task) {
  if(!task?.unit)return {};
  const key=task.unitType+'.'+task.id.slice(task.unit.length+1);
  const row=stages.get(key);
  const stage=row&&(task.durationBasis?.key===key||task.label===task.unit+' '+row.label)
    ? row.stage.replace(/^[一二三四五六七八九十]+、/,'') : undefined;
  return {unit:task.unit,...(stage?{stage}:{})};
}

// Eliminate only a zero-lag constraint already implied by another predecessor.
// This is valid even for drafts: all supported durations and lags are nonnegative.
// Never change the input edges, or remove a positive lag.
function reducePredecessors(tasks,incoming){
  const parents=new Map();
  let redundant=0;
  for(const id of tasks){
    const links=incoming.get(id),ancestors=new Set();
    for(const key of links.keys())for(const older of parents.get(key))ancestors.add(older);
    for(const [key,lag] of links){
      if(!lag&&ancestors.has(key)){links.delete(key);redundant++;}
      ancestors.add(key);
    }
    parents.set(id,ancestors);
  }
  return redundant;
}

function ordered(events, arrows, rank) {
  const next = new Map(events.map(id => [id, []]));
  const incoming = new Map(events.map(id => [id, 0]));
  for (const edge of arrows) {
    next.get(edge.from).push(edge);
    incoming.set(edge.to, incoming.get(edge.to) + 1);
  }
  const queue = events.filter(id => incoming.get(id) === 0);
  const result = [];
  while (queue.length) {
    if (rank) queue.sort((a,b) => rank(a)-rank(b));
    const id = queue.shift();
    result.push(id);
    for (const edge of next.get(id)) {
      const left = incoming.get(edge.to) - 1;
      incoming.set(edge.to, left);
      if (!left) queue.push(edge.to);
    }
  }
  if (result.length !== events.length) throw new GraphError('CYCLE', '网络中存在循环。');
  return { result, next };
}

function buildNetwork(input,{allowDraft=false}={}) {
  const graph = normalize(input);
  if (!graph.nodes.length) throw new GraphError('EMPTY_NETWORK', '至少添加一道工作后才能生成双代号网络。');
  const missing=graph.nodes.filter(n=>n.kind!=='milestone'&&n.duration===undefined).length;
  const draft=allowDraft&&missing>0;
  const calculated = draft?null:cpm(graph);
  const byId = new Map(graph.nodes.map(n => [n.id,n]));
  const incoming = new Map(graph.nodes.map(n => [n.id,new Map()]));
  for (const e of graph.edges) {
    const targets = incoming.get(e.to);
    targets.set(e.from, Math.max(targets.get(e.from) ?? 0, e.lag));
  }
  const { result: tasks, next: successors } = ordered([...byId.keys()],graph.edges);
  const redundantLinks=reducePredecessors(tasks,incoming);
  const events = [0], markers = new Map(), arrows = [];
  const starts = new Map(), ends = new Map(), junctions = new Map();
  const createEvent = () => { events.push(events.length); return events.at(-1); };
  const add = (from,to,duration,kind,label,activityId) => arrows.push({ from,to,duration,kind,label,activityId });
  for (const id of tasks) {
    const task = byId.get(id);
    const constraints = new Map();
    for (const [predecessor, lag] of incoming.get(id)) {
      const event = ends.get(predecessor);
      constraints.set(event, Math.max(constraints.get(event) ?? 0,lag));
    }
    const links = [...constraints].sort((a,b) => a[0]-b[0]);
    let start = 0;
    if (links.length === 1 && links[0][1] === 0) start = links[0][0];
    else if (links.length) {
      const key = JSON.stringify(links);
      if (junctions.has(key)) start = junctions.get(key);
      else {
        start = createEvent();
        junctions.set(key,start);
        for (const [event,lag] of links) add(event,start,lag,lag?'lag':'dummy',lag?'等待 '+lag+' 天':'虚工作');
      }
    }
    starts.set(id,start);
    if (task.kind === 'milestone') {
      ends.set(id,start);
      if (!markers.has(start)) markers.set(start,[]);
      markers.get(start).push({ id, label: task.label });
    } else {
      const end = createEvent();
      ends.set(id,end);
      add(start,end,task.duration,'activity',task.label,id);
    }
  }

  // Merge a terminal activity into the project end when its arrow pair is unique.
  // Parallel terminal activities with the same starting event keep separate end events.
  const sinks = [...new Set(tasks.filter(id => !successors.get(id).length).map(id => ends.get(id)))];
  let finish;
  if (sinks.length === 1) finish = sinks[0];
  else {
    finish = createEvent();
    const useFrom = new Set();
    for (const sink of sinks) {
      const sameEventStillUsed = arrows.some(e => e.from===sink);
      const edge = arrows.find(e => e.to===sink && e.kind==='activity');
      if (!sameEventStillUsed && edge && !markers.has(sink) && !useFrom.has(edge.from)) {
        edge.to = finish;
        useFrom.add(edge.from);
        events.splice(events.indexOf(sink),1);
        ends.set(edge.activityId,finish);
      } else if (!arrows.some(e=>e.from===sink&&e.to===finish)) {
        add(sink,finish,0,'dummy','虚工作');
        useFrom.add(sink);
      }
    }
  }
  // A single zero-duration outlet can often be contracted. Keep a junction if
  // contracting it would lose a milestone or create duplicate i-j work pairs.
  // This puts available float on the actual incoming work wherever possible.
  let compacted=0,changed=true;
  while(changed){
    changed=false;
    const ins=new Map(events.map(id=>[id,[]])),outs=new Map(events.map(id=>[id,[]]));
    for(const arrow of arrows){ins.get(arrow.to).push(arrow);outs.get(arrow.from).push(arrow);}
    const pairs=new Set(arrows.map(arrow=>arrow.from+'-'+arrow.to));
    for(const event of events){
      const outgoing=outs.get(event),incoming=ins.get(event);
      if(event===0||event===finish||markers.has(event)||outgoing.length!==1||outgoing[0].kind!=='dummy'||!incoming.length)continue;
      const target=outgoing[0].to;
      if(incoming.some(arrow=>arrow.from===target||pairs.has(arrow.from+'-'+target)))continue;
      const newPairs=incoming.map(arrow=>arrow.from+'-'+target);
      if(new Set(newPairs).size!==newPairs.length)continue;
      for(const arrow of incoming)arrow.to=target;
      arrows.splice(arrows.indexOf(outgoing[0]),1);events.splice(events.indexOf(event),1);
      for(const [id,end] of ends)if(end===event)ends.set(id,target);
      compacted++;changed=true;break;
    }
  }
  const { result: topology, next } = ordered(events,arrows);
  const es = new Map(events.map(id=>[id,0])), ls = new Map(), layer = new Map(events.map(id=>[id,0]));
  for (const event of topology) for (const e of next.get(event)) {
    if(!draft)es.set(e.to,Math.max(es.get(e.to),es.get(event)+e.duration));
    layer.set(e.to,Math.max(layer.get(e.to),layer.get(event)+1));
  }
  // An unfinished schedule has a topology, but no dates, floats or criticality.
  // Number events by layer; never substitute a duration to run CPM.
  if(draft){
    const numbered=ordered(events,arrows,id=>layer.get(id)).result;
    const number=new Map(numbered.map((id,i)=>[id,i+1]));
    return {version:1,kind:'activity-on-arrow',title:graph.title,draft:true,missing,
      start:number.get(0),finish:number.get(finish),compactedJunctions:compacted,redundantLinks,
      events:numbered.map(id=>({id:number.get(id),layer:layer.get(id),milestones:markers.get(id)||[]})),
      arrows:arrows.map((arrow,i)=>({...arrow,...section(byId.get(arrow.activityId)),id:'A'+(i+1),from:number.get(arrow.from),to:number.get(arrow.to)}))};
  }
  const total = es.get(finish);
  for (const event of topology.slice().reverse()) {
    const leaves = next.get(event);
    ls.set(event,leaves.length?Math.min(...leaves.map(e=>ls.get(e.to)-e.duration)):total);
  }
  const timetable = new Map(calculated.nodes.map(n=>[n.id,n]));
  const numbered = ordered(events,arrows,id=>es.get(id)).result;
  const number = new Map(numbered.map((id,i)=>[id,i+1]));
  if (total!==calculated.duration) throw new GraphError('NETWORK_MISMATCH','转换后的工期与源图不一致。');
  const uniquePairs = new Set();
  const outputArrows = arrows.map((arrow,i)=>{
    const {from,to,duration,kind,activityId,label} = arrow;
    const pair = number.get(from)+'-'+number.get(to);
    if(uniquePairs.has(pair))throw new GraphError('NETWORK_MISMATCH','存在重复双代号 '+pair+'。');
    uniquePairs.add(pair);
    const earlyStart=es.get(from),earlyFinish=earlyStart+duration;
    const totalFloat=ls.get(to)-earlyFinish;
    const expected=timetable.get(activityId);
    if(expected&&(expected.es!==earlyStart||expected.ef!==earlyFinish||expected.tf!==totalFloat))
      throw new GraphError('NETWORK_MISMATCH','工作 '+activityId+' 的时间参数在转换后不一致。');
    return { id:'A'+(i+1),from:number.get(from),to:number.get(to),kind,label,duration,
      ...(activityId?{activityId,...section(byId.get(activityId))}:{}),earlyStart,earlyFinish,totalFloat,
      freeFloat:es.get(to)-earlyFinish,...(expected?{sourceFreeFloat:expected.ff}:{}),gapAtHead:es.get(to)-earlyFinish,
      critical:totalFloat===0 };
  });
  for (const [id, event] of starts) {
    if (byId.get(id).kind==='milestone' && timetable.get(id).es!==es.get(event))
      throw new GraphError('NETWORK_MISMATCH','里程碑 '+id+' 的时间参数在转换后不一致。');
  }
  return {version:1,kind:'activity-on-arrow',title:graph.title,duration:total,start:number.get(0),finish:number.get(finish),compactedJunctions:compacted,redundantLinks,
    ...(graph.nodes.some(node=>node.estimated)?{estimatedCount:graph.nodes.filter(node=>node.estimated).length}:{}),
    events:numbered.map(id=>({id:number.get(id),early:es.get(id),late:ls.get(id),layer:layer.get(id),milestones:markers.get(id)||[]})),
    arrows:outputArrows};
}

function renderNetwork(network,{view='time',pixelsPerDay,...options}={}) {
  if(network.draft&&view!=='logic')throw new GraphError('MISSING_DURATION','请补齐工期后再绘制时标图，或切换到双代号结构。');
  if (!['time','logic'].includes(view)) throw new GraphError('INVALID_VIEW','视图须为 time 或 logic。');
  if (pixelsPerDay!==undefined&&(!Number.isInteger(pixelsPerDay)||pixelsPerDay<4||pixelsPerDay>120))
    throw new GraphError('INVALID_SCALE','每日像素须为 4 至 120 的整数。');
  const renderer=require('./time-layout.cjs');
  return renderer[view==='time'?'renderTimeNetwork':'renderLogicNetwork'](network,{...options,pixelsPerDay});
}

module.exports={buildNetwork,renderNetwork,ordered};
