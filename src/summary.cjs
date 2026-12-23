'use strict';

const {normalize,cpm,GraphError}=require('./engine.cjs');
const {types}=require('./project.cjs');
const {faceRows,trades,rangeOf}=require('./face-view.cjs');
const ELK=require('elkjs/lib/elk.bundled.js');
const sort=rows=>rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const local=(id,unit)=>id.startsWith(unit+'.')?id.slice(unit.length+1):id;
const label=(node,unit)=>node.label.startsWith(unit+' ')?node.label.slice(unit.length+1):node.label;

// Equivalence deliberately includes external endpoint IDs: connected or differently
// constrained instances must not be combined just because their labels look alike.
function buildSummary(input,{allowDraft=false}={}){
  const graph=normalize(input);
  const missing=graph.nodes.filter(n=>n.kind!=='milestone'&&n.duration===undefined).length;
  const draft=allowDraft&&missing>0;
  const analysis=draft?null:cpm(graph);
  if(draft)require('./aoa.cjs').ordered(graph.nodes.map(n=>n.id),graph.edges);
  const timing=new Map(analysis?.nodes.map(row=>[row.id,row]));
  const byId=new Map(graph.nodes.map(node=>[node.id,node]));
  const units=new Map();
  for(const node of graph.nodes)if(node.unit){
    if(!units.has(node.unit))units.set(node.unit,[]);
    units.get(node.unit).push(node);
  }
  const equivalent=new Map();
  for(const [unit,nodes] of units){
    const ids=new Set(nodes.map(node=>node.id));
    const internal=graph.edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to));
    const boundary=graph.edges.filter(edge=>ids.has(edge.from)!==ids.has(edge.to));
    const signature=JSON.stringify({
      nodes:sort(nodes.map(node=>[local(node.id,unit),label(node,unit),node.kind,node.duration,node.estimated??false,node.unitType,node.durationBasis??null])),
      edges:sort(internal.map(edge=>[local(edge.from,unit),local(edge.to,unit),edge.lag,edge.label])),
      boundary:sort(boundary.map(edge=>ids.has(edge.from)?['out',local(edge.from,unit),edge.to,edge.lag,edge.label]:
        ['in',edge.from,local(edge.to,unit),edge.lag,edge.label]))
    });
    if(!equivalent.has(signature))equivalent.set(signature,{units:[],nodes,internal,boundary});
    equivalent.get(signature).units.push(unit);
  }
  const nodes=[],edges=[],groups=[],mapping=new Map();
  function addNode(row,sourceIds){
    const times=sourceIds.map(id=>timing.get(id));
    const result={id:'S'+(nodes.length+1),...row,sourceIds,
      ...(draft?{missing:sourceIds.filter(id=>byId.get(id).kind!=='milestone'&&byId.get(id).duration===undefined).length}:
        {es:Math.min(...times.map(t=>t.es)),ef:Math.max(...times.map(t=>t.ef)),critical:times.some(t=>t.tf===0)}),
      estimated:sourceIds.some(id=>byId.get(id).estimated===true)};
    nodes.push(result);for(const id of sourceIds)mapping.set(id,result.id);
    return result;
  }
  for(const node of graph.nodes)if(!node.unit)addNode({label:node.label,kind:node.kind,units:[]},[node.id]);
  for(const item of equivalent.values()){
    const unit=item.units[0],pending=new Map(item.nodes.map(node=>[node.id,0]));
    for(const edge of item.internal)pending.set(edge.to,pending.get(edge.to)+1);
    const ready=item.nodes.filter(node=>pending.get(node.id)===0),order=[];
    while(ready.length){
      ready.sort((a,b)=>local(a.id,unit).localeCompare(local(b.id,unit)));
      const node=ready.shift();order.push(node);
      for(const edge of item.internal.filter(edge=>edge.from===node.id)){
        pending.set(edge.to,pending.get(edge.to)-1);
        if(pending.get(edge.to)===0)ready.push(byId.get(edge.to));
      }
    }
    const incoming=new Set(item.boundary.filter(edge=>byId.get(edge.to).unit===unit).map(edge=>edge.to));
    const outgoing=new Set(item.boundary.filter(edge=>byId.get(edge.from).unit===unit).map(edge=>edge.from));
    // Cut before every external entrance and after every external exit. Contiguous
    // topological sections keep the projected network acyclic and expose all gates.
    const stages=[];let current=[];
    for(const node of order){
      if(incoming.has(node.id)&&current.length){stages.push(current);current=[];}
      current.push(node);
      if(outgoing.has(node.id)){stages.push(current);current=[];}
    }
    if(current.length)stages.push(current);
    const group={id:'G'+(groups.length+1),units:item.units,type:item.nodes[0].unitType,stages:[]};
    for(const [index,stage] of stages.entries()){
      const keys=new Set(stage.map(node=>local(node.id,unit)));
      const sourceIds=item.units.flatMap(id=>units.get(id).filter(node=>keys.has(local(node.id,id))).map(node=>node.id));
      const node=addNode({label:trades[group.type].name+(stages.length>1?' · '+(stage.length===1?label(stage[0],unit):'施工段 '+(index+1)):''),
        kind:'module',group:group.id,units:item.units,stage:index+1,stageCount:stages.length,
        stepCount:stage.length,first:label(stage[0],unit),last:label(stage.at(-1),unit)},sourceIds);
      group.stages.push(node.id);
    }
    groups.push(group);
  }
  const merged=new Map(),critical=new Set(analysis?.criticalEdges);
  for(const edge of graph.edges){
    const from=mapping.get(edge.from),to=mapping.get(edge.to);
    if(from===to)continue;
    const key=JSON.stringify([from,to,edge.lag,edge.label]);
    if(!merged.has(key)){
      const row={id:'R'+(edges.length+1),from,to,lag:edge.lag,label:edge.label,sourceIds:[],critical:false};
      merged.set(key,row);edges.push(row);
    }
    const row=merged.get(key);row.sourceIds.push(edge.id);row.critical||=critical.has(edge.id);
  }
  // This is a display projection. Only the source network supplies schedule values.
  require('./aoa.cjs').ordered(nodes.map(n=>n.id),edges);
  return {version:1,kind:'module-summary',title:graph.title,...(draft?{draft:true,missing}:{duration:analysis.duration}),
    sourceNodeCount:graph.nodes.length,estimatedCount:graph.nodes.filter(n=>n.estimated).length,
    repeatedGroups:groups.filter(group=>group.units.length>1).length,groups,nodes,edges,
    faces:faceRows(graph,groups,units,timing,draft,nodes.length)};
}

const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const short=(text,n=23)=>[...text].slice(0,n).join('')+([...text].length>n?'…':'');
async function renderSummary(summary,{animated=false,embedMotionStyle=true,present=false,relations=false}={}){
  if(summary.kind!=='module-summary')throw new GraphError('INVALID_SUMMARY','需要模块汇总数据。');
  if(!relations&&summary.faces?.length)return require('./face-overview.cjs').overview(summary,{present});
  const output=await new ELK().layout({id:'summary',layoutOptions:{'elk.algorithm':'layered','elk.direction':'DOWN',
    'elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'32','elk.layered.spacing.nodeNodeBetweenLayers':present?'38':'48','elk.randomSeed':'1'},
    children:summary.nodes.map(node=>({id:node.id,width:node.kind==='module'?312:250,height:node.kind==='module'?(present?96:124):(present?60:74)})),
    edges:summary.edges.map(edge=>({id:edge.id,sources:[edge.from],targets:[edge.to]}))});
  const width=Math.max(860,Math.ceil((output.width||0)+40)),height=Math.max(330,Math.ceil((output.height||0)+150));
  const schedule=summary.draft?summary.missing+' 道工期待填 · 尚未计算关键线路':'源网络'+(summary.estimatedCount?'占位':'')+'工期 '+summary.duration+' 天';
  const crop=present?78:0,shownHeight=present?height-132:height;
  const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${shownHeight}" viewBox="0 ${crop} ${width} ${shownHeight}" role="img" font-family="Microsoft YaHei UI, Segoe UI, sans-serif">`,
    `<title>${escape(summary.title)} — 跨专业衔接</title><rect width="${width}" height="${height}" fill="#fbfdff"/>`,
    `<text x="22" y="34" font-size="22" font-weight="700" fill="#15314a">${escape(short(summary.title,29))} · 跨专业衔接</text>`,
    `<text x="22" y="62" font-size="16" fill="#516a82">${summary.sourceNodeCount} 个源节点 → ${summary.nodes.length} 个汇总节点 · ${schedule} · ${summary.repeatedGroups} 组重复模块</text>`,
    '<defs><marker id="summaryArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="#5283a6"/></marker></defs><g transform="translate(20 88)">'];
  if(animated&&embedMotionStyle)parts.push(require('./time-layout.cjs').motionStyle);
  for(const edge of output.edges??[]){
    const source=summary.edges.find(row=>row.id===edge.id);
    for(const section of edge.sections??[]){
      const points=[section.startPoint,...(section.bendPoints??[]),section.endPoint];
      const d=points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ');
      parts.push(`<g><title>${escape(source.label||'源网络依赖')} · 时滞 ${source.lag} 天 · ${source.sourceIds.length} 条源关系</title><path d="${d}" fill="none" stroke="${source.critical?'#b94440':'#5283a6'}" stroke-width="2" marker-end="url(#summaryArrow)"/></g>`);
      if(animated)parts.push(`<path d="${d}" class="network-flow" stroke="${source.critical?'#b94440':'#5283a6'}"/>`);
    }
  }
  for(const item of output.children){
    const node=summary.nodes.find(row=>row.id===item.id),module=node.kind==='module';
    const color=node.critical?'#b94440':'#28749a';
    const members=rangeOf(node.units);
    parts.push(`<g ${module?`data-module="${node.id}" data-unit="${escape(node.units[0])}" role="link" tabindex="0" aria-label="进入 ${escape(members)}"`:`data-source="${escape(node.sourceIds[0])}"`} transform="translate(${item.x} ${item.y})" style="cursor:${module?'pointer':'default'}"><title>${escape(node.units.join('、')||node.label)}\n${escape(node.first??'')} → ${escape(node.last??'')}\n源节点：${escape(node.sourceIds.join('、'))}</title>`,
      `<rect width="${item.width}" height="${item.height}" rx="12" fill="${module?'#edf6fc':'#f5f8fb'}" stroke="${color}" stroke-width="1.6"/>`,
      `<text x="15" y="29" font-size="18" font-weight="700" fill="#16334f">${escape(short(node.label,module?14:11))}</text>`);
    const span=summary.draft?(node.missing?node.missing+' 道待填':'已录入'):'D'+node.es+'–D'+node.ef;
    if(module)parts.push(`<text x="15" y="55" font-size="15" fill="${color}">${escape(short(members,13))}${node.stageCount>1?' · 分段 '+node.stage+'/'+node.stageCount:''}</text>`,
      present?'':`<text x="15" y="81" font-size="15" fill="#516a82">${escape(short(node.first===node.last?node.first:node.first+' → '+node.last,17))}</text>`,
      `<text x="15" y="${present?80:108}" font-size="15" fill="#186888">${span} · 每组 ${node.stepCount} 项　›</text>`);
    else parts.push(`<text x="15" y="${present?50:56}" font-size="15" fill="#516a82">${summary.draft?(node.kind==='milestone'?'里程碑':span):span+' · 源节点'}</text>`);
    parts.push('</g>');
  }
  parts.push(`</g><text x="22" y="${height-18}" font-size="15" fill="#516a82">汇总视图用于导航 · 外部控制点分段保留 · 详细工序见单位工程网络</text></svg>`);
  return parts.join('\n');
}

module.exports={buildSummary,renderSummary};
