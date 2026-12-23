'use strict';

// Work-face numbers are local to a discipline. A display grouping is not a
// resource schedule. Only an explicitly selected assignment overrides it.
const trades={
  wind:{name:'风机工程',measure:'台'},substation:{name:'升压站工程',measure:'座'},
  collector:{name:'集电线路工程',measure:'组'},road:{name:'场内交通工程',measure:'段'}
};
const byNumber=(a,b)=>a.localeCompare(b,'en',{numeric:true});
const ordered=units=>[...units].sort(byNumber);
function rangeOf(units){
  const ranges=[];
  for(const id of ordered(units)){
    const match=/^(.*?)(\d+)$/.exec(id),last=ranges.at(-1);
    if(match&&last&&match[1]===last.prefix&&Number(match[2])===last.next){
      last.end=id;last.next++;
    }else ranges.push({prefix:match?.[1],next:match?Number(match[2])+1:null,id});
  }
  return ranges.map(r=>r.id+(r.end?'–'+r.end:'')).join('、');
}
function unitFaces(graph){
  const units=new Map(graph.nodes.filter(n=>n.unit).map(n=>[n.unit,n.unitType]));
  const output=new Map(),max={};
  function assign(type,ids,count){
    if(!ids.length)return;
    const offset=max[type]||0;
    ids.forEach((id,i)=>output.set(id,offset+1+Math.floor(i*count/ids.length)));
    max[type]=offset+count;
  }
  for(const u of graph.project?.units||[]){
    const ids=Array.from({length:u.count},(_,i)=>u.prefix+String(i+1).padStart(2,'0'));
    assign(u.type,ids,u.faceCount??(u.type==='wind'&&u.count===27?3:1));
  }
  for(const type of Object.keys(trades)){
    const ids=ordered([...units.keys()].filter(id=>units.get(id)===type&&!output.has(id)));
    assign(type,ids,type==='wind'&&ids.length===27?3:1);
  }
  for(const [id,face] of Object.entries(graph.workFaces??{}))if(units.has(id))output.set(id,face);
  return output;
}
function faceRows(graph,groups,units,timing,draft,index){
  const faces=unitFaces(graph),result=[],variants=new Map();
  for(const group of groups){
    const sets=new Map();
    for(const id of ordered(group.units)){
      const face=faces.get(id);
      if(!sets.has(face))sets.set(face,[]);
      sets.get(face).push(id);
    }
    for(const [face,ids] of sets){
      const trade=trades[group.type],first=ids[0],work=units.get(first).filter(n=>n.kind!=='milestone');
      const key=group.type+'/'+face,variant=1+(variants.get(key)||0);
      variants.set(key,variant);
      const sourceIds=ids.flatMap(id=>units.get(id).map(n=>n.id));
      const name='工作面'+face+' · '+trade.name;
      const row={id:'S'+(++index),label:name,face,group:group.id,key,variant,type:group.type,
        units:ids,range:rangeOf(ids),measure:trade.measure,quantity:ids.length+trade.measure,stepCount:work.length,
        stages:group.stages,sourceIds,first:(work[0]||units.get(first)[0]).id,
        missing:work.filter(n=>n.duration===undefined).length,estimated:work.some(n=>n.estimated)};
      if(!draft){
        row.es=Math.min(...sourceIds.map(id=>timing.get(id).es));
        row.ef=Math.max(...sourceIds.map(id=>timing.get(id).ef));
      }
      result.push(row);
    }
  }
  const order=Object.keys(trades);
  result.sort((a,b)=>a.face-b.face||order.indexOf(a.type)-order.indexOf(b.type)||byNumber(a.units[0],b.units[0]));
  for(const r of result){
    r.variants=variants.get(r.key);
    if(r.variants>1)r.label+=' · '+r.variant+'/'+r.variants;
  }
  return result;
}

// A projection for reading only. The summary signature includes the exact
// boundary IDs and lag values. Every omitted unit therefore has an equivalent
// sibling on this same face, including identical incoming and outgoing gates.
function faceProjection(graph,summary){
  if(!summary.faces.some(f=>f.units.length>1))return null;
  const omit=new Set(summary.faces.flatMap(f=>f.units.slice(1)));
  const nodes=graph.nodes.filter(n=>!omit.has(n.unit));
  const ids=new Set(nodes.map(n=>n.id));
  const edges=graph.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
  return {...graph,nodes,edges};
}
function makeFaceNetwork(graph,summary){
  const folded=faceProjection(graph,summary);
  if(!folded)return null;
  const net=require('./aoa.cjs').buildNetwork(folded,{allowDraft:true});
  if(net.duration!==summary.duration)throw Error('工作面汇总与原计划工期不一致，请查看逐台网络。');
  net.faces=summary.faces;
  if(net.faces.length===1){
    const [face]=net.faces;
    net.title+=' · '+face.label+' · '+face.range;
  }
  net.originalMissing=summary.missing;
  net.estimatedCount=summary.estimatedCount;
  net.sourceActivities=graph.nodes.filter(n=>n.kind!=='milestone').length;
  return net;
}
// The optimizer may interleave turbines (e.g. 01,04,07). Carry its actual
// assignment to the reader, never replacing the individual start/finish dates.
function scenarioRows(graph,groups,assignment){
  const workFaces={...graph.workFaces,...Object.fromEntries(assignment.flatMap(f=>f.units.map(id=>[id,f.face])))};
  const units=new Map();
  for(const node of graph.nodes)if(node.unit){
    if(!units.has(node.unit))units.set(node.unit,[]);
    units.get(node.unit).push(node);
  }
  return faceRows({...graph,workFaces},groups,units,null,true,0)
    .map(({label,range,units,quantity,type})=>({label,range,units,quantity,type}));
}
module.exports={unitFaces,rangeOf,faceRows,faceProjection,makeFaceNetwork,scenarioRows,trades};
