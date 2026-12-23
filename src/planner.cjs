'use strict';
const EPS=1e-7,id=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const natural=new Intl.Collator('en',{numeric:true}).compare;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
function fail(message){throw Object.assign(Error(message),{code:'RESOURCE_PLANNING'});}
function num(v,name,{max=1e12,integer=false,nullable=false}={}){
  if(nullable&&(v===null||v===undefined||v===''))return null;
  if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max||integer&&!Number.isInteger(v))fail(name+'须为非负'+(integer?'整数':'数值')+'。');return v;
}
function normalizeConfig(input){
  if(!object(input)||input.version!==1)fail('资源边界需要 version:1。');
  const faces=input.faces??[2,3];
  if(!Array.isArray(faces)||!faces.length||faces.length>27||new Set(faces).size!==faces.length)fail('填写1至27个不同的工作面数量。');
  faces.forEach(n=>{if(!Number.isInteger(n)||n<1||n>200)fail('工作面数量须为1至200整数。');});
  if(!['duration','cost'].includes(input.objective??'duration'))fail('目标须为duration或cost。');
  const list=(items,name,max)=>{if(!Array.isArray(items)||items.length>max)fail(name+'数量超限或格式无效。');return items;};
  const resources=list(input.resources??[],'人员机械',30).map(r=>{
    if(!object(r)||!id.test(r.id)||typeof r.label!=='string'||r.label.length>80)fail('资源编号或名称无效。');
    if(!['busy','project'].includes(r.billing??'project'))fail('资源计费方式无效。');
    return {id:r.id,label:r.label,unit:String(r.unit??'台/人').slice(0,20),capacity:num(r.capacity,r.label+'上限',{max:100000,integer:true}),
      availableFrom:num(r.availableFrom??0,'资源可用日',{max:100000,integer:true}),rate:num(r.rate,'资源日单价',{nullable:true}),billing:r.billing??'project'};
  });
  const materials=list(input.materials??[],'材料',30).map(m=>{
    if(!object(m)||!id.test(m.id)||typeof m.label!=='string'||m.label.length>80)fail('材料编号或名称无效。');
    return {id:m.id,label:m.label,unit:String(m.unit??'单位').slice(0,20),initial:num(m.initial??0,'期初材料量'),price:num(m.price,'材料单价',{nullable:true}),
      deliveries:list(m.deliveries??[],'材料到货批次',100).map(d=>({day:num(d.day,'到货日',{max:100000,integer:true}),quantity:num(d.quantity,'到货量')})).sort((a,b)=>a.day-b.day)};
  });
  for(const array of [resources,materials])if(new Set(array.map(r=>r.id)).size!==array.length)fail('存在重复的资源或材料编号。');
  if(!object(input.profiles)||Object.keys(input.profiles).length>1100)fail('请填写工序资源需求 profiles。');
  const profiles=Object.create(null);
  for(const [key,p] of Object.entries(input.profiles)){
    if(key!=='*'&&!id.test(key)||!object(p))fail('工序资源需求编号无效。');
    const demand=(values,known)=>{
      if(!object(values??{}))fail(key+'的资源需求须为对象。');const result=Object.create(null);
      for(const [name,value] of Object.entries(values??{})){
        if(!known.some(r=>r.id===name))fail(key+'引用了未配置的资源或材料：'+name);
        result[name]=num(value,key+'需求量',{integer:known===resources});
      }return result;
    };
    profiles[key]={resources:demand(p.resources,resources),materials:demand(p.materials,materials)};
  }
  const cost=input.costs??{};
  return {version:1,faces:faces.slice().sort((a,b)=>a-b),objective:input.objective??'duration',
    dueDay:num(input.dueDay,'目标完成日',{max:100000,integer:true,nullable:true}),budget:num(input.budget,'费用上限',{nullable:true}),
    transferDays:num(input.transferDays??0,'工作面转场天数',{max:10000,integer:true}),
    entryCode:typeof input.entryCode==='string'?input.entryCode.slice(0,64):null,
    releaseCode:typeof input.releaseCode==='string'?input.releaseCode.slice(0,64):null,
    allowEstimated:input.allowEstimated===true,
    costs:{overheadPerDay:num(cost.overheadPerDay,'项目日管理费',{nullable:true}),faceSetup:num(cost.faceSetup,'单工作面开办费',{nullable:true}),facePerDay:num(cost.facePerDay,'单工作面日费用',{nullable:true})},
    resources,materials,profiles};
}
function normalizePlanning(p){if(!object(p)||p.version!==1)fail('计划约束格式无效。');return {version:1,config:normalizeConfig(p.config)};}
function mergeConfig(base,patch){
  if(!base)return normalizeConfig(patch);
  if(!object(patch))fail('约束更新须为对象。');
  return normalizeConfig({...base,...patch,costs:{...base.costs,...patch.costs},profiles:{...base.profiles,...patch.profiles}});
}
function demandFor(node,config){
  const key=node.unit&&node.unitType?node.unitType+'.'+node.id.slice(node.unit.length+1):null;
  return config.profiles[node.id]||(key?config.profiles[key]:null)||config.profiles['*'];
}
function topology(graph){
  const byId=new Map(graph.nodes.map(n=>[n.id,n])),before=new Map(graph.nodes.map(n=>[n.id,[]])),after=new Map(graph.nodes.map(n=>[n.id,[]]));
  const pending=new Map(graph.nodes.map(n=>[n.id,0])),order=[];
  for(const e of graph.edges){before.get(e.to).push(e);after.get(e.from).push(e);pending.set(e.to,pending.get(e.to)+1);}
  for(const n of graph.nodes)if(!pending.get(n.id))order.push(n.id);
  for(let i=0;i<order.length;i++)for(const e of after.get(order[i])){pending.set(e.to,pending.get(e.to)-1);if(!pending.get(e.to))order.push(e.to);}
  if(order.length!==graph.nodes.length)fail('工作面衔接与源计划存在循环。请把工作面释放点设在全场受电/并网汇合之前。');
  const remaining=new Map();for(const key of order.slice().reverse())remaining.set(key,byId.get(key).duration+Math.max(0,...after.get(key).map(e=>(remaining.get(e.to)??0)+e.lag)));
  return {byId,before,after,order,remaining};
}
function windUnits(graph,config){
  const units=[...new Set(graph.nodes.filter(n=>n.unitType==='wind').map(n=>n.unit))].sort(natural);
  if(!units.length)fail('当前网络没有带unit/unitType的风机工程，请先从项目信息建立单位工程网络。');
  return units.map(unit=>{
    const nodes=graph.nodes.filter(n=>n.unit===unit),ids=new Set(nodes.map(n=>n.id));
    const entryCode=config.entryCode??graph.project?.templates.wind.entry,releaseCode=config.releaseCode??graph.project?.templates.wind.ready;
    const entry=entryCode?nodes.find(n=>n.id===unit+'.'+entryCode):nodes.find(n=>!graph.edges.some(e=>ids.has(e.from)&&e.to===n.id));
    const release=releaseCode?nodes.find(n=>n.id===unit+'.'+releaseCode):nodes.find(n=>!graph.edges.some(e=>ids.has(e.to)&&e.from===n.id));
    if(!entry||!release)fail(unit+'的工作面入口/释放工序不存在，请填写工序代码。');
    if(!entryCode&&nodes.filter(n=>!graph.edges.some(e=>ids.has(e.from)&&e.to===n.id)).length!==1||!releaseCode&&nodes.filter(n=>!graph.edges.some(e=>ids.has(e.to)&&e.from===n.id)).length!==1)fail(unit+'有多个入口/出口，请明确工作面入口和释放工序。');
    return {unit,entry:entry.id,release:release.id,load:nodes.reduce((s,n)=>s+n.duration,0)};
  });
}
function partition(units,count,method){
  const groups=Array.from({length:count},()=>[]),loads=groups.map(()=>0);
  if(method==='balanced')for(const unit of units.slice().sort((a,b)=>b.load-a.load||a.unit.localeCompare(b.unit))){const f=loads.indexOf(Math.min(...loads));groups[f].push(unit);loads[f]+=unit.load;}
  else units.forEach((unit,index)=>groups[method==='contiguous'?Math.min(count-1,Math.floor(index*count/units.length)):index%count].push(unit));
  return groups;
}
function materialDay(material,used,quantity,from){
  if(!quantity)return from;
  const events=new Map([[0,material.initial]]);
  for(const d of material.deliveries)events.set(d.day,(events.get(d.day)||0)+d.quantity);
  for(const c of used)events.set(c.time,(events.get(c.time)||0)-c.quantity);
  const rows=[...events].sort((a,b)=>a[0]-b[0]);let stock=0;const values=rows.map(([day,delta])=>({day,stock:stock+=delta}));
  const suffix=[];for(let i=values.length-1;i>=0;i--)suffix[i]=Math.min(values[i].stock,suffix[i+1]??Infinity);
  for(const day of [from,...material.deliveries.filter(d=>d.day>from).map(d=>d.day)]){
    let index=0;while(index+1<values.length&&values[index+1].day<=day)index++;
    if(Math.min(values[index].stock,suffix[index+1]??Infinity)+EPS>=quantity)return day;
  }
  return Infinity;
}
function resourceConflict(intervals,from,duration,quantity,capacity){
  if(!quantity||!duration)return null;
  const intersect=intervals.filter(i=>i.start<from+duration&&i.end>from);
  const times=[from,...new Set(intersect.flatMap(i=>[i.start,i.end]).filter(t=>t>from&&t<from+duration))].sort((a,b)=>a-b);
  for(const time of times){const active=intersect.filter(i=>i.start<=time&&i.end>time);if(active.reduce((s,i)=>s+i.quantity,quantity)>capacity+EPS)return Math.min(...active.map(i=>i.end));}
  return null;
}
function schedule(graph,config,groups,priority,demands){
  const edges=graph.edges.slice();let added=0;
  groups.forEach((group,f)=>{for(let i=1;i<group.length;i++)edges.push({id:'FACE'+(++added),from:group[i-1].release,to:group[i].entry,lag:config.transferDays,label:'工作面'+(f+1)+'转场'});});
  const {byId,before,after,remaining}=topology({...graph,edges});
  const unitFace=new Map(groups.flatMap((group,f)=>group.map(u=>[u.unit,f+1]))),pending=new Map(graph.nodes.map(n=>[n.id,before.get(n.id).length]));
  const ready=graph.nodes.filter(n=>!pending.get(n.id)).map(n=>n.id),done=new Map();
  const resources=new Map(config.resources.map(r=>[r.id,[]])),materials=new Map(config.materials.map(m=>[m.id,[]]));
  while(ready.length){
    ready.sort((a,b)=>(priority==='shortest'?byId.get(a).duration-byId.get(b).duration:remaining.get(b)-remaining.get(a))||natural(a,b));
    const key=ready.shift(),node=byId.get(key),demand=demands.get(key),duration=node.duration;
    const logic=Math.max(0,...before.get(key).map(e=>done.get(e.from).end+e.lag));let start=logic;const reasons=new Set();
    if(demand){
      for(const resource of config.resources)if(demand.resources[resource.id]>0&&start<resource.availableFrom){start=resource.availableFrom;reasons.add(resource.label+'可用日');}
      let stable=false;
      for(let guard=0;guard<graph.nodes.length*config.resources.length+config.materials.length*100+20;guard++){
        const previous=start;
        for(const material of config.materials){const day=materialDay(material,materials.get(material.id),demand.materials[material.id]||0,start);if(day>start){start=day;reasons.add(material.label+'供应');}}
        if(!Number.isFinite(start))return {feasible:false,error:node.label+'材料供应总量不足。'};
        for(const resource of config.resources){const end=resourceConflict(resources.get(resource.id),start,duration,demand.resources[resource.id]||0,resource.capacity);if(end!==null){start=end;reasons.add(resource.label+'占用');}}
        if(previous===start){stable=true;break;}
      }
      if(!stable)fail('资源排程搜索达到上限，请简化资源需求。');
    }
    const end=start+duration;
    if(demand){
      for(const [id,quantity] of Object.entries(demand.resources))if(quantity&&duration)resources.get(id).push({start,end,quantity,nodeId:key});
      for(const [id,quantity] of Object.entries(demand.materials))if(quantity)materials.get(id).push({time:start,quantity,nodeId:key});
    }
    done.set(key,{id:key,label:node.label,unit:node.unit??null,start,end,duration,face:unitFace.get(node.unit)??null,waitDays:start-logic,reasons:[...reasons]});
    for(const e of after.get(key)){pending.set(e.to,pending.get(e.to)-1);if(!pending.get(e.to))ready.push(e.to);}
  }
  const tasks=graph.nodes.map(n=>done.get(n.id)),duration=Math.max(...tasks.map(t=>t.end));
  const faces=groups.map((group,i)=>({face:i+1,units:group.map(u=>u.unit),start:Math.min(...group.map(u=>done.get(u.entry).start)),finish:Math.max(...group.map(u=>done.get(u.release).end))}));
  const utilization=config.resources.map(r=>{
    const intervals=resources.get(r.id),events=new Map();let busy=0;
    for(const item of intervals){busy+=item.quantity*(item.end-item.start);events.set(item.start,(events.get(item.start)||0)+item.quantity);events.set(item.end,(events.get(item.end)||0)-item.quantity);}
    let current=0,peak=0;for(const [,delta] of [...events].sort((a,b)=>a[0]-b[0])){current+=delta;peak=Math.max(peak,current);}
    const available=Math.max(0,duration-r.availableFrom)*r.capacity;
    return {id:r.id,label:r.label,unit:r.unit,capacity:r.capacity,peak,busy,utilization:available?busy/available:null,cost:r.rate===null?null:r.rate*(r.billing==='busy'?busy:available),billing:r.billing};
  });
  const materialUse=config.materials.map(m=>({id:m.id,label:m.label,unit:m.unit,quantity:materials.get(m.id).reduce((s,c)=>s+c.quantity,0),price:m.price,
    cost:m.price===null?null:m.price*materials.get(m.id).reduce((s,c)=>s+c.quantity,0)}));
  const c=config.costs,overhead=c.overheadPerDay===null?null:duration*c.overheadPerDay;
  const faceCost=c.faceSetup===null||c.facePerDay===null?null:faces.length*c.faceSetup+faces.reduce((s,f)=>s+f.finish-f.start,0)*c.facePerDay;
  const parts=[...utilization.map(r=>r.cost),...materialUse.map(m=>m.cost),overhead,faceCost];
  const total=parts.some(v=>v===null)?null:parts.reduce((s,v)=>s+v,0);
  return {feasible:true,duration,tasks,faces,utilization,materials:materialUse,cost:{total,overhead,faces:faceCost,resources:utilization.map(r=>({id:r.id,cost:r.cost})),materials:materialUse.map(m=>({id:m.id,cost:m.cost}))},
    withinBounds:(config.dueDay===null||duration<=config.dueDay)&&(config.budget===null||total!==null&&total<=config.budget),
    overrunDays:config.dueDay===null?0:Math.max(0,duration-config.dueDay),costComplete:total!==null};
}
function comparePlans(input,raw){
  const engine=require('./engine.cjs'),graph=engine.normalize(input),config=normalizeConfig(raw??graph.planning?.config);
  engine.cpm(graph);for(const node of graph.nodes)if(node.kind==='milestone')node.duration??=0;
  if(!graph.nodes.length)fail('请先建立工程网络。');
  const estimated=graph.nodes.filter(n=>n.estimated);
  if(estimated.length&&!config.allowEstimated)fail('还有'+estimated.length+'道占位工期，请填写工期TXT并应用到网络；演示模式须明确启用。');
  const units=windUnits(graph,config),demands=new Map();
  if(config.faces.some(n=>n>units.length))fail('工作面数量不能超过风机工程数量（'+units.length+'）。');
  for(const node of graph.nodes)if(node.kind!=='milestone'){
    const demand=demandFor(node,config);if(!demand)fail('未配置 '+node.id+' 的人员、机械和材料需求。可使用明确的通用 * 需求再细化。');
    for(const resource of config.resources)if((demand.resources[resource.id]||0)>resource.capacity)fail(node.id+' 单项需求超过 '+resource.label+' 总上限。');
    demands.set(node.id,demand);
  }
  const missingRates=[...config.resources.filter(r=>r.rate===null).map(r=>r.label+'日单价'),...config.materials.filter(m=>m.price===null).map(m=>m.label+'单价'),...Object.entries(config.costs).filter(([,v])=>v===null).map(([k])=>k)];
  const better=(a,b)=>{if(!b)return true;const ac=a.cost.total,bc=b.cost.total;
    if(a.withinBounds!==b.withinBounds)return a.withinBounds;
    return config.objective==='cost'&&ac!==null&&bc!==null?(ac<bc-EPS||Math.abs(ac-bc)<EPS&&a.duration<b.duration):a.duration<b.duration||a.duration===b.duration&&ac!==null&&bc!==null&&ac<bc;
  };
  const scenarios=[];
  const {groups,duration}=require('./summary.cjs').buildSummary(graph);
  for(const count of config.faces){
    let best=null;const attempts=[];
    for(const [method,priority] of [['balanced','critical'],['round-robin','critical'],['contiguous','shortest']]){
      try{
        const result=schedule(graph,config,partition(units,count,method),priority,demands);attempts.push({method,priority,feasible:result.feasible,duration:result.duration??null,cost:result.cost?.total??null,error:result.error??null});
        if(result.feasible&&better(result,best))best={...result,method,priority};
      }catch(error){if(error.code!=='RESOURCE_PLANNING')throw error;attempts.push({method,priority,feasible:false,error:error.message});}
    }
    if(best)best.displayGroups=require('./face-view.cjs').scenarioRows(graph,groups,best.faces);
    scenarios.push(best?{...best,id:'faces-'+count,faceCount:count,attempts}:{id:'faces-'+count,faceCount:count,feasible:false,attempts,error:attempts[0]?.error});
  }
  for(const a of scenarios)a.pareto=a.feasible&&a.costComplete&&!scenarios.some(b=>b!==a&&b.feasible&&b.costComplete&&b.duration<=a.duration&&b.cost.total<=a.cost.total&&(b.duration<a.duration||b.cost.total<a.cost.total));
  let recommendation=null;
  if(config.objective!=='cost'||!missingRates.length)for(const scenario of scenarios.filter(s=>s.feasible&&s.withinBounds))if(better(scenario,recommendation))recommendation=scenario;
  return {version:1,kind:'resource-plan-comparison',title:graph.title,sourceGraph:graph,logicalDuration:duration,windUnits:units.length,config,
    scenarios,recommended:recommendation?.id??null,optimality:'best-found',estimated:estimated.length,
    notes:['推荐仅针对所列工作面数量及3种分组/排序策略的已搜索方案，不是全局最优证明。','工作面从入口占用至释放工序；各面内机组串行，人员和机械在全项目共享，材料在任务开始时扣减。','按连续逻辑日、固定工期、不可中断工序计算；不据人手数量自动压缩养护等技术持续时间。',
      ...(estimated.length?['演示模式包含占位或示例工期，结果不能作为项目正式推荐。']:[]),
      ...(missingRates.length?['成本未齐：'+missingRates.join('、')+'；费用不计项请明确填0。']:[])]};
}
module.exports={normalizeConfig,normalizePlanning,mergeConfig,demandFor,comparePlans,materialDay,resourceConflict};
