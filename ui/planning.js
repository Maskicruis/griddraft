'use strict';
const planning={config:null,result:null,selected:null,graph:null,demo:false,busy:false,catalog:null};
const numberOrNull=value=>value===''?null:Number(value);
const money=value=>value===null||value===undefined?'待填':Math.round(value).toLocaleString('zh-CN')+' 元';
const scopeKey=n=>n.unit&&n.unitType?n.unitType+'.'+n.id.slice(n.unit.length+1):n.id;
function planningInput(name,value,type='text'){
  const input=el('input');input.name=name;input.type=type;input.value=value??'';
  if(type==='number'){input.min='0';input.step='any';}input.setAttribute('aria-label',name);return input;
}
function blankConstraints(){return {version:1,faces:[2,3],objective:'duration',dueDay:null,budget:null,transferDays:0,entryCode:null,releaseCode:null,allowEstimated:false,
  resources:[{id:'people',label:'人员',unit:'人',capacity:null,availableFrom:0,rate:null,billing:'project'}],materials:[],
  profiles:{'*':{resources:{people:null},materials:{}}},costs:{overheadPerDay:null,faceSetup:null,facePerDay:null}};}
function invalidatePlanning(){planning.result=null;$('planningExport').disabled=true;$('planningResults').replaceChildren(el('p','修改边界后请重新计算。结果不会改动当前网络。','aside-note'));$('planningDetails').replaceChildren();}
function rowsToConfig(){
  const c=structuredClone(planning.config);
  c.faces=$('planFaces').value.split(/[,，\s]+/).filter(Boolean).map(Number);c.objective=$('planObjective').value;
  c.dueDay=numberOrNull($('planDue').value);c.budget=numberOrNull($('planBudget').value);c.transferDays=Number($('planTransfer').value);
  c.entryCode=$('planEntry').value.trim()||null;c.releaseCode=$('planRelease').value.trim()||null;
  c.allowEstimated=planning.demo||$('planEstimated').checked;
  c.costs={overheadPerDay:numberOrNull($('planOverhead').value),faceSetup:numberOrNull($('planSetup').value),facePerDay:numberOrNull($('planFaceDaily').value)};
  c.resources=[...$('planResources').rows].map(row=>{
    const v=name=>row.querySelector('[name="'+name+'"]').value;
    return {id:v('id').trim(),label:v('label').trim(),unit:v('unit'),capacity:numberOrNull(v('capacity')),availableFrom:Number(v('availableFrom')),rate:numberOrNull(v('rate')),billing:v('billing')};
  });
  c.materials=[...$('planMaterials').rows].map(row=>{
    const v=name=>row.querySelector('[name="'+name+'"]').value;
    const deliveries=v('deliveries').split(/[;；\n]+/).filter(s=>s.trim()).map(token=>{
      const pair=token.trim().match(/^(\d+)\s*[:：]\s*(\d+(?:\.\d+)?)$/);if(!pair)throw Error('到货批次使用“20:100;40:200”，表示D20到100、D40到200。');
      return {day:Number(pair[1]),quantity:Number(pair[2])};
    });
    return {id:v('id').trim(),label:v('label').trim(),unit:v('unit'),initial:numberOrNull(v('initial')),price:numberOrNull(v('price')),deliveries};
  });
  c.profiles=Object.create(null);for(const row of $('planProfiles').rows){
    const key=row.querySelector('[name=selector]').value.trim();if(Object.hasOwn(c.profiles,key))throw Error('需求选择器重复：'+key);
    const p={resources:{},materials:{}};
    for(const input of row.querySelectorAll('[data-demand]'))p[input.dataset.demand][input.dataset.key]=numberOrNull(input.value);
    c.profiles[key]=p;
  }
  return c;
}
function renderConstraintRows(){
  const c=planning.config;
  $('planResources').replaceChildren(...c.resources.map((r,index)=>{
    const row=el('tr');for(const key of ['id','label','unit','capacity','availableFrom','rate']){const input=planningInput(key,r[key],['capacity','availableFrom','rate'].includes(key)?'number':'text');if(key==='id')input.readOnly=true;row.insertCell().append(input);}
    const select=el('select');select.name='billing';select.add(new Option('全项目可用期','project'));select.add(new Option('实际占用','busy'));select.value=r.billing??'project';row.insertCell().append(select);
    row.insertCell().append(button('×',()=>{planning.config=rowsToConfig();planning.config.resources.splice(index,1);for(const p of Object.values(planning.config.profiles))delete p.resources[r.id];renderConstraintRows();invalidatePlanning();}));return row;
  }));
  $('planMaterials').replaceChildren(...c.materials.map((m,index)=>{
    const row=el('tr');for(const key of ['id','label','unit','initial','price']){const input=planningInput(key,m[key],['initial','price'].includes(key)?'number':'text');if(key==='id')input.readOnly=true;row.insertCell().append(input);}
    row.insertCell().append(planningInput('deliveries',m.deliveries.map(d=>d.day+':'+d.quantity).join(';')));
    row.insertCell().append(button('×',()=>{planning.config=rowsToConfig();planning.config.materials.splice(index,1);for(const p of Object.values(planning.config.profiles))delete p.materials[m.id];renderConstraintRows();invalidatePlanning();}));return row;
  }));
  const head=el('tr');for(const name of ['工序选择器',...c.resources.map(r=>r.label+' / '+r.unit),...c.materials.map(m=>m.label+' / '+m.unit),'操作'])head.append(el('th',name));$('planProfileHead').replaceChildren(head);
  $('planProfiles').replaceChildren(...Object.entries(c.profiles).map(([key,p])=>{
    const row=el('tr');row.insertCell().append(planningInput('selector',key));
    for(const [kind,items] of [['resources',c.resources],['materials',c.materials]])for(const item of items){const input=planningInput('demand',p[kind]?.[item.id]??0,'number');input.dataset.demand=kind;input.dataset.key=item.id;row.insertCell().append(input);}
    // Keep genuinely missing personnel demand visibly blank instead of silently 0.
    for(const input of row.querySelectorAll('[data-demand]'))if(p[input.dataset.demand]?.[input.dataset.key]===null)input.value='';
    row.insertCell().append(button('×',()=>{planning.config=rowsToConfig();delete planning.config.profiles[key];renderConstraintRows();invalidatePlanning();}));return row;
  }));
}
function populateConstraints(config){
  planning.config=structuredClone(config);
  for(const [name,value] of Object.entries({planFaces:config.faces.join(','),planObjective:config.objective,planDue:config.dueDay,planBudget:config.budget,planTransfer:config.transferDays??0,
    planEntry:config.entryCode,planRelease:config.releaseCode,planOverhead:config.costs?.overheadPerDay,planSetup:config.costs?.faceSetup,planFaceDaily:config.costs?.facePerDay}))$(name).value=value??'';
  $('planEstimated').checked=config.allowEstimated===true;$('planEstimated').disabled=planning.demo;
  renderConstraintRows();invalidatePlanning();
}
function planningGraph(){return planning.demo?planning.graph:ui.graph;}
async function planningAction(action){
  if(planning.busy)return;planning.busy=true;$('planningInputs').inert=true;$('planningRun').disabled=true;$('planningStatus').className='';$('planningStatus').textContent='处理中…';
  try{await action();}catch(error){$('planningStatus').textContent=error.message;$('planningStatus').className='error';}
  finally{planning.busy=false;$('planningInputs').inert=false;$('planningRun').disabled=false;}
}
async function durationInfo(){
  const info=await api.durationInfo();planning.catalog=info;
  $('durationPath').textContent=info.path;
  $('durationSummary').textContent=info.catalog.records.filter(r=>r.reference).length+' 项参考记录 · '+info.catalog.records.filter(r=>!r.reference&&r.days!==null||r.ref).length+' 项已填模板/绑定。原工作编号与参考条目编号分别保留。';
  renderDurationRecords();
}
function renderDurationRecords(){
  const q=$('durationSearch').value.toLowerCase();
  const records=planning.catalog?.catalog.records.filter(r=>[r.key,r.label,r.source,r.context].some(v=>v.toLowerCase().includes(q)))??[];
  $('durationRows').replaceChildren(...records.map(r=>{
    const row=el('tr');row.insertCell().textContent=r.key;
    const label=row.insertCell();label.append(el('strong',r.label),el('small',r.context.split('；')[0]||({wind:'风机',substation:'升压站',collector:'集电线路',road:'场内道路'}[r.scope]??'具体工作')));
    row.insertCell().textContent=r.days??(r.ref?'引用 '+r.ref:'待填写');row.insertCell().textContent=r.role;
    const source=row.insertCell();source.textContent=r.source.split(' / SHA256 ')[0];source.title=r.source;return row;
  }));
}
function renderPlanningResult(){
  const r=planning.result;if(!r)return;
  const source=planning.demo?'27台演示数据':r.title;
  $('planningResults').replaceChildren(el('h3',source),el('p','风机 '+r.windUnits+' 台 · 无资源约束逻辑工期 '+r.logicalDuration+' 天 · '+(r.estimated?'含演示/占位工期':'已录入工期'),'aside-note'));
  const table=el('table',null,'plan-result-table'),head=table.createTHead().insertRow();
  for(const label of ['工作面','受限工期','估算费用','边界状态','方案'])head.append(el('th',label));
  const body=table.createTBody();
  for(const s of r.scenarios){const row=body.insertRow();if(s.id===r.recommended)row.className='recommended-plan';
    row.insertCell().textContent=s.faceCount+' 个';row.insertCell().textContent=s.feasible?s.duration+' 天':'不可行';row.insertCell().textContent=money(s.cost?.total);
    row.insertCell().textContent=!s.feasible?'供应不足/冲突':s.withinBounds?(s.id===r.recommended?'已搜索推荐':s.pareto?'工期/费用折中':'满足边界'):'超出工期/费用边界';
    if(s.feasible)row.insertCell().append(button('查看排程',()=>{planning.selected=s.id;renderPlanningDetails();}));else row.insertCell().textContent=s.error||'请检查边界';
  }
  $('planningResults').append(table);
  const notes=el('details',null,'plan-method-notes');notes.append(el('summary','计算口径与待填项 · '+r.notes.length+' 项'));
  for(const note of r.notes)notes.append(el('p',note,'aside-note'));$('planningResults').append(notes);
  planning.selected=r.recommended??r.scenarios.find(s=>s.feasible)?.id;renderPlanningDetails();
  $('planningExport').disabled=false;
}
function renderPlanningDetails(){
  const s=planning.result.scenarios.find(s=>s.id===planning.selected);if(!s?.feasible){$('planningDetails').replaceChildren();return;}
  const area=$('planningDetails');area.replaceChildren(el('h3',s.faceCount+' 个工作面 · 工期 '+s.duration+' 天'));
  area.append(el('p','费用：人员机械 '+money(s.cost.resources.some(c=>c.cost===null)?null:s.cost.resources.reduce((n,c)=>n+c.cost,0))+'；材料 '+money(s.cost.materials.some(c=>c.cost===null)?null:s.cost.materials.reduce((n,c)=>n+c.cost,0))+'；项目管理 '+money(s.cost.overhead)+'；工作面 '+money(s.cost.faces),'aside-note'));
  const resource=el('table',null,'plan-result-table');const rh=resource.createTHead().insertRow();for(const label of ['资源','上限','实际峰值','占用率','计费'])rh.append(el('th',label));
  for(const r of s.utilization){const row=resource.createTBody().insertRow();for(const value of [r.label,r.capacity,r.peak,r.utilization===null?'—':Math.round(r.utilization*100)+'%',r.billing==='busy'?'实际占用':'全项目可用期'])row.insertCell().textContent=value;}area.append(resource);
  area.append(el('h3','工作面与工序排程'));
  if(!planning.demo){
    const apply=button('将此分组用于工作面总览',()=>planningAction(async()=>{
      const signature=g=>JSON.stringify([g.nodes.map(n=>[n.id,n.unit,n.unitType,n.label,n.kind,n.duration??0,n.estimated]),g.edges.map(e=>[e.from,e.to,e.lag,e.label])]);
      if(signature(ui.graph)!==signature(planning.result.sourceGraph))throw Error('当前网络已变化，请重新比选。');
      const workFaces={...ui.graph.workFaces,...Object.fromEntries(s.faces.flatMap(f=>f.units.map(id=>[id,f.face])))};
      await display({...ui.graph,workFaces},{change:true,fold:true,view:'summary',unit:null,fitView:true,timeline:false,workTable:false});
      $('planningDialog').close();
      say('已按比选方案划分风机工作面。保存 JSON 可保留分组。');
    }));
    apply.id='applyFaceGroups';area.append(apply,el('p','仅更新风机分组。保留原工期和技术关系，资源排程另行导出。','aside-note'));
  }
  area.append(el('p','每组同工序只列一次。时间范围从最早开始到最晚完成，包含等待。展开工序可核对每台的日期与资源等待原因。','aside-note'));
  const board=el('div',null,'plan-gantt');
  const byUnit=new Map();
  for(const t of s.tasks){
    if(!byUnit.has(t.unit))byUnit.set(t.unit,[]);
    byUnit.get(t.unit).push(t);
  }
  const groups=s.displayGroups.slice();
  if(byUnit.has(null))groups.push({label:'全场控制点与其他工作',units:[null],range:'',quantity:''});
  for(const f of groups){
    const group=el('details',null,'plan-face');group.open=board.childElementCount===0;
    const units=f.units.map(u=>byUnit.get(u)||[]);
    const rows=new Map();
    for(const tasks of units)for(const t of tasks){
      const code=t.unit&&t.id.startsWith(t.unit+'.')?t.id.slice(t.unit.length+1):t.id;
      if(!rows.has(code))rows.set(code,[]);
      rows.get(code).push(t);
    }
    const head=el('summary',f.label);
    head.append(el('span',[f.range,f.quantity,rows.size+' 项'].filter(Boolean).join(' · ')));
    group.append(head);
    for(const tasks of rows.values()){
      const t=tasks[0],name=t.unit&&t.label.startsWith(t.unit+' ')?t.label.slice(t.unit.length+1):t.label;
      const start=Math.min(...tasks.map(t=>t.start)),end=Math.max(...tasks.map(t=>t.end));
      const step=el('details',null,'plan-step'),line=el('summary',name);
      line.append(el('span',t.duration+' 天'+(tasks.length>1?' × '+tasks.length:'')+'　D'+start+'–D'+end));
      step.append(line);
      for(const task of tasks.slice().sort((a,b)=>a.start-b.start)){
        const row=el('div',null,'plan-gantt-row'),track=el('div',null,'plan-gantt-track');
        const bar=el('span',null,'plan-gantt-bar');
        bar.style.left=(s.duration?100*task.start/s.duration:0)+'%';
        bar.style.width=(s.duration?100*task.duration/s.duration:0)+'%';bar.title=task.id;
        track.append(bar);
        row.append(el('span',task.unit||'全场'),track,el('span','D'+task.start+'–D'+task.end+' · 等待 '+task.waitDays+' 天'));
        if(task.reasons.length)row.append(el('small',task.reasons.join('、')));
        step.append(row);
      }
      group.append(step);
    }
    board.append(group);
  }
  area.append(board);
}
$('planningOpen').onclick=()=>planningAction(async()=>{
  if(!ui.graph)throw Error('请等待画布加载。');planning.demo=false;planning.graph=null;populateConstraints(ui.graph.planning?.config??blankConstraints());
  $('planningSource').textContent='当前网络：'+ui.graph.title;if(!$('planningDialog').open)$('planningDialog').show();await durationInfo();$('planningStatus').textContent='先核对工期默认值，再填写资源上限、工序需求与费用口径。';
});
$('planningClose').onclick=()=>{if(planning.busy)return;$('planningDialog').close();};
$('planningDemo').onclick=()=>planningAction(async()=>{const demo=await api.planningDemo();planning.demo=true;planning.graph=demo.graph;populateConstraints(demo.config);$('planningSource').textContent='演示模式：27台风机＋站、线、路（示例工期和价格）';$('planningStatus').textContent='演示数据已载入，当前网络保持原样。';});
$('planningCurrent').onclick=()=>{planning.demo=false;planning.graph=null;populateConstraints(ui.graph.planning?.config??blankConstraints());$('planningSource').textContent='当前网络：'+ui.graph.title;};
$('planningRun').onclick=()=>planningAction(async()=>{const config=rowsToConfig();planning.config=config;invalidatePlanning();planning.result=await api.planningRun(planningGraph(),config);renderPlanningResult();$('planningStatus').textContent='比选完成，源网络未修改。推荐限于已搜索方案。';$('planningStatus').className='';});
$('planningSave').onclick=()=>planningAction(async()=>{if(planning.demo)throw Error('演示边界用于演示，请切换回当前网络后保存项目约束。');const config=rowsToConfig();await display({...ui.graph,planning:{version:1,config}},{change:true});$('planningStatus').textContent='约束已写入当前计划；保存JSON后可随项目再次打开。';});
$('planningExport').onclick=()=>planningAction(async()=>{if(await api.planningExport())$('planningStatus').textContent='完整方案、边界、原图和排程已导出JSON。';});
$('planAddResource').onclick=()=>{try{planning.config=rowsToConfig();let i=1;while(planning.config.resources.some(r=>r.id==='machine'+i))i++;planning.config.resources.push({id:'machine'+i,label:'新增机械',unit:'台',capacity:null,availableFrom:0,rate:null,billing:'project'});renderConstraintRows();invalidatePlanning();}catch(e){$('planningStatus').textContent=e.message;}};
$('planAddMaterial').onclick=()=>{try{planning.config=rowsToConfig();let i=1;while(planning.config.materials.some(m=>m.id==='material'+i))i++;planning.config.materials.push({id:'material'+i,label:'新增材料',unit:'吨',initial:0,price:null,deliveries:[]});renderConstraintRows();invalidatePlanning();}catch(e){$('planningStatus').textContent=e.message;}};
$('planSyncProfiles').onclick=()=>{try{planning.config=rowsToConfig();renderConstraintRows();invalidatePlanning();}catch(e){$('planningStatus').textContent=e.message;}};
$('planAddProfile').onclick=()=>{try{planning.config=rowsToConfig();let key='task1',i=1;while(Object.hasOwn(planning.config.profiles,key))key='task'+(++i);planning.config.profiles[key]={resources:{},materials:{}};renderConstraintRows();invalidatePlanning();}catch(e){$('planningStatus').textContent=e.message;}};
$('planFromTasks').onclick=()=>{try{planning.config=rowsToConfig();for(const node of planningGraph().nodes.filter(n=>n.kind!=='milestone')){const key=scopeKey(node);planning.config.profiles[key]??={resources:Object.fromEntries(planning.config.resources.map(r=>[r.id,r.id==='people'?null:0])),materials:{}};}renderConstraintRows();invalidatePlanning();}catch(e){$('planningStatus').textContent=e.message;}};
$('planAllFaces').onclick=()=>{const count=new Set(planningGraph().nodes.filter(n=>n.unitType==='wind').map(n=>n.unit)).size;if(!count){$('planningStatus').textContent='当前没有风机单位工程。';return;}if(count>27){$('planningStatus').textContent='单次最多比较27种数量，请分批填写候选。';return;}$('planFaces').value=Array.from({length:count},(_,i)=>i+1).join(',');invalidatePlanning();};
$('durationReload').onclick=()=>planningAction(async()=>{await durationInfo();$('planningStatus').textContent='已重新读取工期TXT，点击应用可更新默认工期；手工修改的工序保留。';});
$('durationEdit').onclick=()=>planningAction(()=>api.durationOpen());
$('durationReveal').onclick=()=>planningAction(()=>api.durationReveal());
$('durationChoose').onclick=()=>$('durationFile').click();
$('durationFile').onchange=()=>planningAction(async()=>{const file=$('durationFile').files[0];if(!file)return;await api.durationImport(new Uint8Array(await file.arrayBuffer()));await durationInfo();$('planningStatus').textContent='已导入工期TXT，原文件保留。';$('durationFile').value='';});
$('durationApply').onclick=()=>planningAction(async()=>{if(planning.demo)throw Error('请切换到当前网络后应用工期默认值。');const result=await api.durationApply(ui.graph);if(result.used.length)await display(result.graph,{change:true});invalidatePlanning();$('planningStatus').textContent='已应用 '+result.used.length+' 项；保留手工值 '+result.skipped.length+' 项；仍待填 '+result.unfilled.length+' 项。';});
$('durationSearch').oninput=renderDurationRecords;
for(const button of document.querySelectorAll('[data-planning-tab]'))button.onclick=()=>{for(const b of document.querySelectorAll('[data-planning-tab]'))b.setAttribute('aria-pressed',String(b===button));for(const panel of document.querySelectorAll('[data-planning-panel]'))panel.hidden=panel.dataset.planningPanel!==button.dataset.planningTab;};
$('planningInputs').addEventListener('input',event=>{if(planning.result&&event.target.closest('[data-planning-panel="constraints"]'))invalidatePlanning();});
