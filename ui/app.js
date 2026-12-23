'use strict';
const $=id=>document.getElementById(id);
const ui={graph:null,file:null,previous:[],next:[],selected:null,list:'node',link:null,critical:false,
  timeline:false,analysis:null,network:null,audit:null,summary:null,view:'time',workTable:false,zoom:1,busy:false,dirty:false,pointer:null,unit:null,drill:null,motion:true,viewport:null,startup:{ready:false,error:null}};
try{ui.motion=localStorage.getItem('griddraft-motion')!=='off';}catch{}
const names={task:'工序',decision:'判断',milestone:'里程碑'};
const api=window.grid;
const workspace=document.querySelector('main');
let syncHeads=()=>{},drawingRevision=0;
function showPanels(){
  const board=!!(ui.network||ui.summary);
  workspace.classList.toggle('network-board',board);
  workspace.classList.toggle('wide-sheet',board&&!!ui.wide);
  workspace.classList.toggle('no-props',board&&!ui.props);
  $('closeProps').hidden=!board;
  $('showProps').hidden=!board;
  $('showProps').setAttribute('aria-pressed',String(!!ui.props&&!ui.wide));
  $('focusSheet').hidden=!board||ui.timeline||ui.workTable;
  $('focusSheet').setAttribute('aria-pressed',String(!!ui.wide));
  $('focusSheet').textContent=ui.wide?'恢复侧栏':'展开画布';
  $('largeType').hidden=!board||ui.timeline||ui.workTable;
  $('objectsTitle').textContent=ui.network?'工序与工期':ui.summary?'工程分区':'节点与连线';
}
const blank=()=>({version:1,title:'未命名网络图',direction:'RIGHT',nodes:[],edges:[]});
function el(tag,description,css){
  const value=document.createElement(tag);
  if(description!=null)value.textContent=description;
  if(css)value.className=css;
  return value;
}
function button(text,action,css){const b=el('button',text,css);b.type='button';b.onclick=action;return b;}
function say(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error);}
async function run(action){
  if(ui.busy)return;
  ++drawingRevision;
  ui.busy=true;
  $('canvas').setAttribute('aria-busy','true');
  try{await action();}
  catch(error){say(error.message,true);}
  finally{ui.busy=false;$('canvas').setAttribute('aria-busy','false');}
}
function changeDirty(dirty){
  ui.dirty=dirty;
  $('dirty').textContent=dirty?'有未保存更改':ui.file?'已保存':'本地画布';
  api.dirty(dirty).catch(error=>say(error.message,true));
}
function frameZoom(){
  const svg=$('stage').firstElementChild;
  if(!svg)return;
  const vb=svg.viewBox.baseVal;
  const width=vb.width*ui.zoom,height=vb.height*ui.zoom;
  svg.style.width=width+'px';svg.style.height=height+'px';
  $('stage').style.width=Math.ceil(width)+'px';$('stage').style.height=Math.ceil(height)+'px';
  $('zoom').textContent=(ui.zoom<.8?'缩略 · ':'')+(ui.zoom<.01?(ui.zoom*100).toFixed(2):Math.round(ui.zoom*100))+'%';
  $('largeType').setAttribute('aria-pressed',String(!!ui.big));
  syncHeads();
}
function zoomAt(value,x,y){
  ui.big=false;
  const pane=$('canvas'),stage=$('stage');
  if(pane.hidden||!stage.firstElementChild)return;
  const bounds=pane.getBoundingClientRect(),before=stage.getBoundingClientRect();
  const anchorX=x??bounds.left+pane.clientWidth/2,anchorY=y??bounds.top+pane.clientHeight/2;
  const previous=ui.zoom;
  ui.zoom=Math.min(4,Math.max(.0001,value));frameZoom();
  const after=stage.getBoundingClientRect();
  pane.scrollBy(after.left+(anchorX-before.left)*ui.zoom/previous-anchorX,after.top+(anchorY-before.top)*ui.zoom/previous-anchorY);
}
function readingScale(){return ui.view==='flow'?1.24:ui.big?1.45:1;}
function locateSelection(){
  if(!ui.selected||$('canvas').hidden)return;
  const {kind,id}=ui.selected,key=CSS.escape(String(id));
  const marker=$('stage').querySelector(kind==='node'?`[data-label-for][data-activity="${key}"],[data-node="${key}"]`:
    kind==='edge'?`[data-edge="${key}"]`:`[data-event="${key}"]`);
  const milestone=kind==='node'&&ui.network?.events.find(e=>e.milestones.some(m=>m.id===id));
  const target=marker||(milestone&&$('stage').querySelector('[data-event="'+milestone.id+'"]'));
  if(!target)return;
  if(ui.zoom<readingScale()){ui.zoom=readingScale();frameZoom();}
  target.scrollIntoView({block:'center',inline:'center'});
  const gutter=Number($('stage').firstElementChild.dataset.gutter)||0;
  if(gutter)$('canvas').scrollBy(-gutter*ui.zoom/2,0);
  syncHeads();
}
function fit({readable=false}={}){
  const svg=$('stage').firstElementChild;
  if(!svg||ui.timeline||ui.workTable)return;
  const {width,height}=svg.viewBox.baseVal,view=$('canvas');
  ui.zoom=Math.min(1.35,(view.clientWidth-28)/width,(view.clientHeight-36)/height);
  ui.zoom=Math.max(readable?readingScale():.0001,ui.zoom);
  frameZoom();
  view.scrollTo(0,0);
  if(readable)locateSelection();
  syncHeads();
}
function dataForSelection(){
  if(!ui.selected)return null;
  const {kind,id}=ui.selected;
  const items=kind==='event'?ui.network?.events:kind==='node'?ui.graph.nodes:ui.graph.edges;
  return items?.find(item=>item.id===id) || null;
}
function select(kind,id){
  ui.selected=id?{kind,id}:null;
  if(ui.network&&id&&!ui.wide){ui.props=true;showPanels();}
  if(id&&kind!=='event'&&ui.list!==kind){ui.list=kind;$('find').value='';}
  paintSelection();
  renderList();
  inspector();
  document.dispatchEvent(new Event('griddraft:context-changed'));
}
function paintSelection(){
  $('stage').querySelectorAll('[data-node],[data-edge]').forEach(n=>{
    n.classList.toggle('selected',n.dataset.node===ui.selected?.id&&ui.selected?.kind==='node'||
      n.dataset.edge===ui.selected?.id&&ui.selected?.kind==='edge');
  });
  $('stage').querySelectorAll('[data-activity],[data-event]').forEach(n=>{
    n.classList.toggle('selected',n.dataset.activity===ui.selected?.id&&ui.selected?.kind==='node'||
      Number(n.dataset.event)===ui.selected?.id&&ui.selected?.kind==='event');
  });
  $('timeline').querySelectorAll('.time-row[data-id]').forEach(row=>row.classList.toggle('selected',ui.selected?.kind==='node'&&row.dataset.id===ui.selected.id));
}
function refresh(keepInspector=false){
  showPanels();
  $('title').textContent=ui.graph.title;
  $('direction').value=ui.graph.direction;
  $('undo').disabled=!ui.previous.length;$('redo').disabled=!ui.next.length;
  $('cpm').setAttribute('aria-pressed',String(ui.critical));
  $('link').setAttribute('aria-pressed',String(ui.link!==null));
  $('timelineView').setAttribute('aria-pressed',String(ui.timeline));
  $('workList').setAttribute('aria-pressed',String(ui.workTable));
  for(const [id,view] of [['networkTime','time'],['networkLogic','logic'],['flowView','flow']])
    $(id).setAttribute('aria-pressed',String(ui.view===view&&!ui.timeline&&!ui.workTable));
  $('summaryView').hidden=!ui.graph.nodes.some(node=>node.unit);
  $('summaryView').setAttribute('aria-pressed',String(!!ui.summary&&!ui.relations));
  $('summaryBack').hidden=!ui.unit;
  $('relations').hidden=!ui.summary?.faces?.length;
  $('relations').setAttribute('aria-pressed',String(!!ui.relations));
  $('foldUnits').hidden=!ui.faces||ui.workTable||ui.timeline;
  $('foldUnits').textContent=ui.network?.faces?'逐台展开':'合并同工序';
  $('foldUnits').setAttribute('aria-pressed',String(!!ui.network?.faces));
  $('foldUnits').title='切换工作面合并读图与全部原始工序，计划数据保持不变';
  $('networkAuto').hidden=ui.timeline||ui.workTable;
  $('actualSize').hidden=ui.timeline||ui.workTable;
  $('present').hidden=!(ui.network||ui.summary)||ui.timeline||ui.workTable;
  $('flowMotion').hidden=!(ui.network||ui.summary)||ui.timeline||ui.workTable;
  $('flowMotion').setAttribute('aria-pressed',String(ui.motion));
  $('stage').classList.toggle('motion-paused',!ui.motion);
  for(const id of ['add','link','edgeList'])$(id).disabled=Boolean(ui.summary||ui.network?.faces);
  for(const id of ['timelineView','workList'])$(id).disabled=Boolean(ui.summary);
  $('canvas').hidden=ui.timeline||ui.workTable;$('timeline').hidden=!ui.timeline;$('workTable').hidden=!ui.workTable;
  for(const id of ['minus','plus','fit','zoom'])$(id).hidden=ui.timeline||ui.workTable;
  $('exportNetworkData').hidden=!ui.network||ui.network.draft===true||!!ui.network.faces;
  $('networkAudit').hidden=!ui.audit;
  if(ui.audit){
    const warn=ui.audit.status==='issues-found'||ui.audit.drawing?.ok===false||ui.audit.disconnected?.length>0;
    $('networkAudit').textContent=warn?'校核 · 待复查':ui.audit.draft?'结构校核':'网络校核';
    $('networkAudit').classList.toggle('audit-warn',!!warn);
  }
  for(const id of ['direction','layout','cpm'])$(id).hidden=ui.view!=='flow'||ui.timeline||ui.workTable;
  if(!dataForSelection())ui.selected=null;
  if(ui.timeline)drawTimeline();
  if(ui.workTable)drawWorkTable();
  renderList();if(!keepInspector)inspector();paintSelection();
}
async function display(graph,{fresh=false,change=false,forceLayout=false,fitView=false,resizeOnly=false,critical=ui.critical,timeline=ui.timeline,view=ui.view,workTable=ui.workTable,unit=fresh?null:ui.unit,relations=false,fold=fresh?true:ui.fold!==false}={}){
  const revision=++drawingRevision;
  if(unit&&!graph.nodes.some(node=>node.unit===unit))unit=null;
  let result, analysisError;
  if(fresh){ui.props=false;ui.big=false;ui.wide=false;}
  const board=view!=='flow'&&!timeline;
  workspace.classList.toggle('network-board',board);
  workspace.classList.toggle('no-props',board&&!ui.props);
  workspace.classList.toggle('wide-sheet',board&&!!ui.wide);
  const viewport={width:$('canvas').clientWidth||1000,height:$('canvas').clientHeight||650};
  try{result=await api.draw(graph,{critical:critical||timeline,forceLayout,networkView:!timeline&&view!=='flow'?view:null,unit,viewport,animated:true,relations,fold:fold&&!workTable});}
  catch(error){
    if(resizeOnly){
      if(revision===drawingRevision)say(error.message,true);
      return;
    }
    if(!['CYCLE','MISSING_DURATION','EMPTY_NETWORK'].includes(error.code)){showPanels();throw error;}
    analysisError=error.message;
    critical=false;timeline=false;workTable=false;
    view=error.code==='MISSING_DURATION'?'logic':'flow';
    result=await api.draw(graph,{forceLayout,unit,viewport,networkView:view==='logic'?'logic':null,animated:true,fold});
  }
  // A delayed resize result must never overwrite a newer view or interrupt a drag.
  if(resizeOnly&&(drawingRevision!==revision||ui.pointer||ui.busy||ui.graph!==graph))return;
  if(fresh){ui.previous=[];ui.next=[];ui.selected=null;ui.file=null;ui.link=null;changeDirty(false);}
  if(change){
    ui.previous.push(ui.graph);
    if(ui.previous.length>120)ui.previous.shift();
    ui.next=[];
    changeDirty(true);
  }
  ui.graph=result.graph;ui.analysis=result.analysis;ui.critical=critical;ui.timeline=timeline;ui.view=result.summary?'summary':view==='auto'?'logic':view;ui.unit=unit;
  ui.summary=result.summary||null;
  ui.faces=result.faces||null;ui.fold=fold;ui.relations=!!ui.summary&&relations;
  if(ui.summary||result.network?.faces){ui.list='node';ui.link=null;}
  ui.viewport=viewport;
  if(fresh)ui.drill=null;
  if(fresh)document.dispatchEvent(new Event('griddraft:plan-opened'));
  ui.network=result.network||null;
  ui.audit=result.audit||null;
  ui.workTable=workTable&&Boolean(ui.network);
  const parsed=new DOMParser().parseFromString(result.svg,'image/svg+xml');
  if(parsed.documentElement.localName!=='svg')throw Error('绘图引擎返回了无效的 SVG。');
  const svg=document.importNode(parsed.documentElement,true);
  $('stage').replaceChildren(svg);
  syncHeads=GridReader.freeze(svg,canvas);
  GridReader.sections(svg,$('sectionScope'),id=>{
    select('node',id);locateSelection();canvas.focus({preventScroll:true});
  });
  if(ui.workTable||ui.timeline)$('sectionScope').hidden=true;
  refresh(resizeOnly);
  document.dispatchEvent(new Event('griddraft:context-changed'));
  if(fresh||fitView)fit({readable:true});else frameZoom();
  const count=ui.summary?ui.summary.sourceNodeCount+' 个源节点 · '+ui.summary.faces.length+' 组工作面与专业 · 点击查看工序':ui.network?.faces?
    '全场 '+ui.network.sourceActivities+' 道工作 · 合并显示 '+ui.network.arrows.filter(a=>a.kind==='activity').length+' 道 · 双代号按当前图编号':ui.network?ui.network.events.length+' 个事件 · '+ui.network.arrows.filter(a=>a.kind==='activity').length+
    ' 道工作 · '+ui.network.arrows.filter(a=>a.kind==='dummy').length+' 条虚工作':ui.graph.nodes.length+' 个节点 · '+ui.graph.edges.length+' 条连线';
  say(analysisError || count+(ui.analysis?' · 逻辑工期 '+ui.analysis.duration+' 天':ui.network?.draft?' · '+(ui.network.originalMissing??ui.network.missing)+' 道工期待填':''),Boolean(analysisError));
}
async function edit(operations){await display(await api.edit(ui.graph,operations),{change:true});}
function renderList(){
  if(!ui.graph)return;
  $('nodeList').setAttribute('aria-pressed',String(ui.list==='node'));
  $('edgeList').setAttribute('aria-pressed',String(ui.list==='edge'));
  const find=$('find').value.trim().toLowerCase();
  if(ui.summary){
    const modules=(ui.relations?ui.summary.nodes.filter(n=>n.kind==='module'):ui.summary.faces).filter(node=>[node.label,...node.units].some(value=>value.toLowerCase().includes(find)));
    $('objects').replaceChildren(...modules.map(node=>{
      const b=button(node.label,()=>run(()=>enterModule(node.id,find&&node.units.find(id=>id.toLowerCase()===find))),'object');
      b.title=node.units.join('、');
      b.append(el('small',(node.range??node.units.join('、'))+' · '+node.stepCount+' 道工序'));
      return b;
    }));
    return;
  }
  const folded=ui.network?.faces;
  const reps=new Map(folded?.map(f=>[f.units[0],f]));
  const visible=new Set(ui.graph.nodes.filter(node=>(!ui.unit||node.unit===ui.unit)&&
    (!folded||!node.unit||reps.has(node.unit))).map(node=>node.id));
  if(folded&&find){
    const targets=ui.graph.nodes.filter(n=>n.unit&&!visible.has(n.id)&&
      (n.id.toLowerCase().includes(find)||n.label.toLowerCase().includes(find))&&find.includes(n.unit.toLowerCase()));
    if(targets.length){
      $('objects').replaceChildren(...targets.map(n=>button(n.label,()=>run(()=>openInstance(n.unit,n.id)),'object')));
      return;
    }
  }
  const items=(ui.list==='node'?ui.graph.nodes.filter(node=>visible.has(node.id)):
    ui.graph.edges.filter(edge=>visible.has(edge.from)&&visible.has(edge.to))).filter(n=>[n.id,n.label,n.from,n.to].some(v=>v?.toLowerCase().includes(find)));
  const scroll=$('objects').scrollTop;
  const byTask=new Map(ui.network?.arrows.filter(a=>a.activityId).map(a=>[a.activityId,a]));
  $('objects').replaceChildren(...items.map(item=>{
    const kind=ui.list;
    const face=reps.get(item.unit);
    const content=face&&item.label.startsWith(item.unit+' ')?item.label.slice(item.unit.length+1):item.label;
    const b=button(content||(item.from+' → '+item.to),()=>{select(kind,item.id);locateSelection();},'object'+
      (ui.selected?.id===item.id&&ui.selected.kind===kind?' active':''));
    b.dataset.id=item.id;
    const a=kind==='node'&&byTask.get(item.id);
    if(a){
      b.classList.add('work-item');
      if(a.critical)b.classList.add('critical-item');
      b.append(el('b',a.duration===undefined?'待填':a.duration+'天',a.duration===undefined?'unfilled':''));
      b.append(el('small',(face?'工作面'+face.face+' · '+face.range:item.id)+'　'+a.from+'–'+a.to+(a.critical?' · 关键':'')));
    }else b.append(el('small',item.id+(kind==='node'?' · '+names[item.kind]:'')));
    return b;
  }));
  $('objects').scrollTop=scroll;
}
function field(form,key,label,value,type='text',choices){
  const wrapper=el('label',label),input=el(choices?'select':'input');
  input.name=key;
  if(choices)for(const [code,display] of choices)input.add(new Option(display,code));
  else input.type=type;
  input.value=value??'';
  wrapper.append(input);form.append(wrapper);return input;
}
function inspector(){
  if(!ui.graph)return;
  const selected=dataForSelection(),area=$('properties');
  if(ui.summary){
    area.replaceChildren(el('h2','工作面总览'),el('p','每个专业独立编号。点选一行查看共用工序，具体机位可在单位工程中切换。','aside-note'),
      el('p','分组仅用于阅读。逐台工期、前置关系、资源和费用仍按原计划计算。','aside-note'));
    return;
  }
  const form=el('form');
  if(!selected){
    const title=field(form,'title','图名称',ui.graph.title);
    title.required=true;title.maxLength=120;
    const save=el('button','修改名称','primary');form.append(save);
    form.onsubmit=event=>{event.preventDefault();run(()=>edit([{op:'set-title',value:title.value}]));};
    area.replaceChildren(form,el('p','点击节点或连线查看属性。拖动空白处平移画布。双击空白处可新增节点。','aside-note'));
    return;
  }
  const kind=ui.selected.kind;
  if(ui.network?.faces&&kind==='node'){
    const face=ui.network.faces.find(f=>f.units.includes(selected.unit));
    const shared=face?.units.length>1;
    const title=shared&&selected.label.startsWith(selected.unit+' ')?selected.label.slice(selected.unit.length+1):selected.label;
    area.replaceChildren(el('h2',face?.label||'全场控制点'),el('p',title));
    if(face){
      if(shared)area.append(el('p','单'+face.measure+'工期　'+(selected.duration===undefined?'待填':selected.duration+' 天'),'aside-note'));
      const chooser=el('select');chooser.id='faceMember';
      for(const id of face.units)chooser.add(new Option(id,id));
      chooser.value=selected.unit;
      area.append(el('p',face.range+' · '+face.quantity+'，选择具体对象后再编辑。','aside-note'),chooser,
        button('定位并编辑',()=>run(()=>openInstance(chooser.value,chooser.value===selected.unit?selected.id:chooser.value+selected.id.slice(selected.unit.length))),'primary'));
    }
    const links=GridReader.connections($('stage').firstElementChild,selected.id,id=>{select('node',id);locateSelection();});
    if(links)area.append(el('p','沿网络箭线定位','aside-note'),links);
    area.append(el('p','当前为工作面合并读图。展开可查看全场原始编号。','aside-note'),button('逐台展开',()=>$('foldUnits').click()));
    return;
  }
  if(kind==='event'){
    area.replaceChildren(el('h2','事件 '+selected.id),el('p',ui.network?.draft?'工期尚未补齐，事件时间待计算。':'最早发生 D'+selected.early+' · 最迟发生 D'+selected.late,'aside-note'));
    for(const milestone of selected.milestones)area.append(el('p',milestone.label,'aside-note'));
    return;
  }
  field(form,'id','编号',selected.id).readOnly=true;
  const label=field(form,'label',kind==='node'?'节点名称':'连线说明',selected.label);
  label.maxLength=kind==='node'?96:80;label.required=kind==='node';
  if(kind==='node'){
    const kindInput=field(form,'kind','类型',selected.kind,'text',Object.entries(names));
    const duration=field(form,'duration','工期（天）',selected.duration,'number');
    duration.min=0;duration.max=100000;duration.step='0.5';
    if(selected.estimated)form.append(el('p',selected.duration===undefined?'原表工期未填写，补齐后才参与完整工期计算。':'当前工期为模板占位值，请按本项目条件估算。','aside-note'));
    if(selected.unit||selected.estimated!==undefined)field(form,'estimated','工期来源',String(selected.estimated??false),'text',
      [['false','已录入本项目工期'],['true','模板占位，待估算']]);
    kindInput.onchange=()=>{
      if(kindInput.value==='milestone')duration.value='0';
    };
    const analysis=ui.analysis?.nodes.find(row=>row.id===selected.id);
    const work=ui.network?.arrows.find(row=>row.activityId===selected.id);
    if(work)form.append(el('p','双代号 '+work.from+'–'+work.to+(work.critical?' · 关键工作':''),'aside-note'));
    if(analysis)form.append(el('p','最早 D'+analysis.es+' → D'+analysis.ef+' · 总时差 '+analysis.tf+' · 自由时差 '+(work?.freeFloat??analysis.ff)+' 天','aside-note'));
    if(work&&work.sourceFreeFloat!==work.freeFloat)form.append(el('p','源单代号工序 FF '+work.sourceFreeFloat+' 天；双代号图 FF '+work.freeFloat+' 天。其余间隔保留在后续虚工作上。','aside-note'));
  }else{
    const choices=ui.graph.nodes.map(n=>[n.id,n.id+' · '+n.label]);
    field(form,'from','起点',selected.from,'text',choices);
    field(form,'to','终点',selected.to,'text',choices);
    const lag=field(form,'lag','完成到开始时滞（天）',selected.lag,'number');
    lag.min=0;lag.max=100000;lag.required=true;lag.step='0.5';
  }
  const actions=el('div',null,'actions');
  actions.append(el('button','应用修改','primary'),button('删除',()=>{
    if(confirm('删除此'+(kind==='node'?'节点及关联连线':'连线')+'？'))run(()=>edit([{op:'remove-'+kind,id:selected.id}]));
  }));
  form.append(actions);
  form.onsubmit=event=>{
    event.preventDefault();
    const values=Object.fromEntries(new FormData(form));
    if(kind==='node'){
      const duration=values.duration===''?undefined:Number(values.duration);
      run(()=>edit([{op:'put-node',node:{...selected,label:values.label,kind:values.kind,duration,
        ...(values.estimated===undefined?{}:{estimated:values.estimated==='true'})}}]));
    }else run(()=>edit([{op:'put-edge',edge:{...selected,label:values.label,from:values.from,to:values.to,lag:Number(values.lag)}}]));
  };
  area.replaceChildren(form);
  if(kind==='node'&&ui.network){
    const picker=GridReader.connections($('stage').firstElementChild,selected.id,id=>{
      if(ui.workTable)$('workList').click();
      select('node',id);locateSelection();canvas.focus({preventScroll:true});
    });
    if(picker)area.append(el('p','沿网络箭线定位','aside-note'),picker);
  }
}
function drawWorkTable(){
  const region=$('workTable');
  if(!ui.network){region.replaceChildren();return;}
  const table=el('table',null,'work-grid');
  const header=table.createTHead().insertRow();
  for (const text of ['工作代号','工作名称','类型','持续时间','ES','EF','LS','LF','TF','FF']) header.append(el('th',text));
  const body=table.createTBody();
  for(const arc of ui.network.arrows.slice().sort((a,b)=>a.from-b.from||a.to-b.to)){
    const row=body.insertRow();
    if(arc.critical)row.className='critical-work';
    row.insertCell().textContent=arc.from+'–'+arc.to;
    const name=row.insertCell();
    if(arc.activityId)name.append(button(arc.label,()=>select('node',arc.activityId)));
    else name.textContent=arc.label;
    const lf=ui.network.events.find(e=>e.id===arc.to)?.late;
    for(const value of [{activity:'工作',lag:'时滞',dummy:'虚工作'}[arc.kind],arc.duration??'待填写',arc.earlyStart,arc.earlyFinish,lf===undefined?undefined:lf-arc.duration,lf,arc.totalFloat,arc.freeFloat])
      row.insertCell().textContent=value??'—';
  }
  region.replaceChildren(el('p','单位为逻辑日。ES / EF 是最早开始和完成，LS / LF 是最迟开始和完成，TF 为总时差，FF 为双代号自由时差。','aside-note'),table);
}
function drawTimeline(){
  const area=$('timeline'),analysis=ui.analysis;
  const scrolled=area.scrollTop;
  if(!analysis){area.replaceChildren(el('p','请录入工期后重新计算。','aside-note'));return;}
  const board=el('div',null,'time-grid'),head=el('div',null,'time-row time-head');
  const axis=el('div',null,'time-axis time-track');
  const intervals=analysis.duration?Math.min(5,analysis.duration*2):0;
  for(let i=0;i<=intervals;i++){
    const day=intervals?Math.round(analysis.duration*i/intervals*2)/2:0;
    const tick=el('span','D'+day);tick.style.left=(100*day/(analysis.duration||1))+'%';
    tick.style.transform='translateX('+(i===0?0:i===intervals?-100:-50)+'%)';axis.append(tick);
  }
  head.append(el('span','工序 / 逻辑开完工'),axis);board.append(head);
  const nodes=new Map(ui.graph.nodes.map(n=>[n.id,n]));
  const total=analysis.duration||1;
  for(const row of analysis.nodes){
    const task=nodes.get(row.id);
    const line=el('div',null,'time-row');line.dataset.id=row.id;
    const name=button(task.label,()=>select('node',task.id));
    name.title=row.id+' · D'+row.es+' → D'+row.ef;
    const track=el('div',null,'time-track');
    const bar=el('span',null,'time-bar'+(row.tf===0?' hot':'')+(task.kind==='milestone'?' marker':''));
    bar.style.left=100*row.es/total+'%';bar.style.width=100*(row.ef-row.es)/total+'%';bar.title=name.title;
    track.append(bar);
    line.append(name,track);board.append(line);
  }
  area.replaceChildren(board);area.scrollTop=scrolled;
}
function coordinates(event){
  const svg=$('stage').firstElementChild;
  const p=new DOMPoint(event.clientX,event.clientY);
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
function newNode(location){
  if(ui.busy||!ui.graph)return;
  const form=$('nodeForm');form.reset();form.querySelector('.form-error').textContent='';
  if(ui.network)form.elements.duration.value='1';
  form.elements.kind.onchange=()=>{
    if(form.elements.kind.value==='milestone')form.elements.duration.value='0';
  };
  form.elements.id.value='N'+String(ui.graph.nodes.length+1+(ui.graph.nodes.find(n=>n.id==='N'+String(ui.graph.nodes.length+1))?Date.now()%100000:0));
  const position=location?{x:Math.round(location.x-85),y:Math.round(location.y-29)}:
    {x:32+(ui.graph.nodes.length%5)*195,y:28+Math.floor(ui.graph.nodes.length/5)*82};
  form.onsubmit=async event=>{
    event.preventDefault();
    if(ui.busy)return;
    const data=Object.fromEntries(new FormData(form));
    if(ui.graph.nodes.some(n=>n.id===data.id)){form.querySelector('.form-error').textContent='节点编号已存在。';return;}
    await run(async()=>{
      try{
        const unit=ui.unit?ui.graph.nodes.find(node=>node.unit===ui.unit):null;
        await edit([{op:'put-node',node:{...data,position,duration:data.duration===''?undefined:Number(data.duration),
          ...(unit?{unit:unit.unit,unitType:unit.unitType,estimated:false}:{})}}]);
        $('nodeDialog').close();select('node',data.id);
      }catch(error){form.querySelector('.form-error').textContent=error.message;}
    });
  };
  $('nodeDialog').showModal();
}
function pickConnection(id){
  if(!ui.link.from){ui.link.from=id;select('node',id);say('选择连线终点 · '+id);return;}
  const from=ui.link.from;
  ui.link=null;
  const edge={id:'E-'+crypto.randomUUID(),from,to:id,label:'',lag:0};
  run(async()=>{await edit([{op:'put-edge',edge}]);select('edge',edge.id);});
}
const canvas=$('canvas');
canvas.addEventListener('scroll',()=>syncHeads(),{passive:true});
async function openInstance(unit,id){
  ui.selected=null;$('find').value='';
  await display(ui.graph,{unit,view:'logic',timeline:false,workTable:false,fitView:true});
  if(id){select('node',id);locateSelection();}
}
async function enterModule(id,preferred){
  const module=ui.summary?.faces.find(node=>node.id===id)??ui.summary?.nodes.find(node=>node.id===id);
  if(!module?.units.length)return;
  ui.drill={units:module.units.slice(),label:module.label,range:module.range,stage:module.stage,stageCount:module.stageCount};
  ui.selected=null;$('find').value='';
  await display(ui.graph,{unit:preferred||module.units[0],view:'logic',timeline:false,workTable:false,fitView:true});
  const first=module.sourceIds.find(id=>ui.graph.nodes.find(node=>node.id===id)?.unit===ui.unit);
  if(first){ui.selected={kind:'node',id:first};refresh();locateSelection();}
}
canvas.onpointerdown=event=>{
  if(ui.busy||!ui.graph||event.button!==0)return;
  const activity=event.target.closest('[data-activity]'),marker=event.target.closest('[data-event]');
  if(marker){select('event',Number(marker.dataset.event));return;}
  if(activity?.dataset.activity){
    if(ui.link)pickConnection(activity.dataset.activity);
    else select('node',activity.dataset.activity);
    return;
  }
  const module=event.target.closest('[data-module]');
  const node=event.target.closest('[data-node]'),edge=event.target.closest('[data-edge]');
  if(node&&ui.link){pickConnection(node.dataset.node);return;}
  if(edge){select('edge',edge.dataset.edge);return;}
  const task=node?ui.graph.nodes.find(n=>n.id===node.dataset.node):null;
  if(task)select('node',task.id);
  const start=coordinates(event);
  ui.pointer={id:event.pointerId,node,task,module:module?.dataset.module,start,clientX:event.clientX,clientY:event.clientY,
    scrollLeft:canvas.scrollLeft,scrollTop:canvas.scrollTop,moved:false};
  canvas.setPointerCapture(event.pointerId);
};
canvas.onpointermove=event=>{
  const d=ui.pointer;
  if(!d||d.id!==event.pointerId)return;
  if(Math.hypot(event.clientX-d.clientX,event.clientY-d.clientY)>3)d.moved=true;
  if(!d.moved)return;
  canvas.classList.add('dragging');
  if(!d.task){
    canvas.scrollLeft=d.scrollLeft+d.clientX-event.clientX;canvas.scrollTop=d.scrollTop+d.clientY-event.clientY;return;
  }
  const p=coordinates(event);
  d.position={x:Math.round(d.task.position.x+p.x-d.start.x),y:Math.round(d.task.position.y+p.y-d.start.y)};
  d.node.setAttribute('transform','translate('+d.position.x+' '+d.position.y+')');
};
function endPointer(event){
  const d=ui.pointer;
  if(!d||event.pointerId!==d.id)return;
  ui.pointer=null;canvas.classList.remove('dragging');
  if(d.module&&!d.moved&&event.type==='pointerup'){run(()=>enterModule(d.module));return;}
  if(!d.task&&!d.moved)select(null,null);
  if(d.node)d.node.setAttribute('transform','translate('+d.task.position.x+' '+d.task.position.y+')');
  if(d.task&&d.position&&event.type==='pointerup')run(()=>edit([{op:'put-node',node:{...d.task,position:d.position}}]));
}
canvas.onpointerup=endPointer;canvas.onpointercancel=endPointer;
canvas.ondblclick=event=>{
  if(ui.zoom<readingScale()){zoomAt(readingScale(),event.clientX,event.clientY);return;}
  if(!ui.summary&&!ui.network?.faces&&!event.target.closest('[data-node],[data-edge],[data-event],[data-activity]')&&ui.graph)newNode(coordinates(event));
};
canvas.addEventListener('wheel',event=>{
  if(!(event.ctrlKey||event.metaKey))return;
  event.preventDefault();zoomAt(ui.zoom*(event.deltaY<0?1.16:1/1.16),event.clientX,event.clientY);
},{passive:false});
canvas.addEventListener('keydown',event=>{
  const module=event.target.closest('[data-module]');
  if(module&&['Enter',' '].includes(event.key)){event.preventDefault();run(()=>enterModule(module.dataset.module));}
});
$('summaryView').onclick=$('summaryBack').onclick=()=>run(()=>display(ui.graph,{unit:null,view:'summary',timeline:false,workTable:false,fitView:true}));
$('relations').onclick=()=>run(()=>display(ui.graph,{unit:null,view:'summary',relations:!ui.relations,fitView:true}));
$('foldUnits').onclick=()=>run(async()=>{
  ui.selected=null;ui.props=false;$('find').value='';
  await display(ui.graph,{unit:null,fold:!ui.network?.faces,fitView:true});
});
$('find').oninput=renderList;
for(const kind of ['node','edge'])$(kind+'List').onclick=()=>{ui.list=kind;renderList();};
$('add').onclick=()=>newNode();$('cancelAdd').onclick=()=>$('nodeDialog').close();
$('link').onclick=()=>{
  ui.link=ui.link?null:{from:ui.selected?.kind==='node'?ui.selected.id:null};
  $('link').setAttribute('aria-pressed',String(ui.link!==null));
  say(ui.link?(ui.link.from?'选择连线终点 · '+ui.link.from:'选择连线起点'):'已取消连线。');
};
const guard=()=>!ui.dirty||confirm('当前网络图尚未保存，继续将放弃本次更改。');
$('new').onclick=()=>run(async()=>{if(guard())await display(blank(),{fresh:true,critical:false,timeline:false,view:'flow',workTable:false});});
$('demo').onclick=()=>run(async()=>{if(guard())await display(await api.demo(),{fresh:true,critical:false,timeline:false,view:'time',workTable:false});});
$('reference').onclick=()=>run(async()=>{if(guard())await display(await api.reference(),{fresh:true,critical:false,timeline:false,view:'time',workTable:false});});
$('networkAudit').onclick=()=>{
  const report=ui.audit;if(!report)return;
  const body=$('auditResult');
  body.replaceChildren(el('strong',(report.draft?'结构初稿':'计算与逻辑')+'　'+(report.status!=='issues-found'?'已通过 ':'存在问题 · ')+report.checks.filter(c=>c.ok).length+'/'+report.checks.length+' 项检查'),
    el('p',(report.draft?report.missing.length+' 道工期待填':'计算工期 '+report.duration+' 天')+' · '+report.activities+' 道工作 · '+report.dummyWork+' 条虚工作 · 略去 '+report.redundantLinks+' 条重复前置关系'));
  if(ui.network?.faces)body.append(el('p','计算与逻辑核对全场原图。图面检查对应当前工作面合并读图。','aside-note'));
  for(const check of report.checks)body.append(el('p',(check.ok?'✓ ':'✕ ')+check.label,check.ok?'audit-pass':'error'));
  const drawing=report.drawing;
  if(drawing){
    body.append(el('h3',(drawing.view==='time'?'时标图':'结构图')+'图面　'+drawing.checks.filter(c=>c.ok).length+'/'+drawing.checks.length+' 项通过'));
    for(const check of drawing.checks){
      const row=el('p',(check.ok?'✓ ':'需复核 · ')+check.label+(check.ok?'':'（'+check.count+'）'),check.ok?'sheet-pass':'error');
      for(const item of drawing.findings.filter(f=>f.check===check.id)){
        const work=item.work||(ui.network.arrows.find(a=>a.id===item.ref)?.from);
        if(work)row.append(button(item.pair+' '+item.label,()=>{
          $('auditDialog').close();if(ui.workTable)$('workList').click();
          select(item.work?'node':'event',work);locateSelection();
        }));
      }
      body.append(row);
    }
    body.append(el('p',drawing.note,'aside-note'));
  }
  const followUp=[...new Set([...report.missing,...report.disconnected])];
  if(followUp.length){
    body.append(el('h3','待填或未连接的工作 · '+followUp.length));
    const links=el('div',null,'audit-links');
    for(const id of followUp)links.append(button(id,()=>{
      $('auditDialog').close();
      const node=ui.graph.nodes.find(n=>n.id===id);
      if(ui.network?.faces&&node?.unit)return run(()=>openInstance(node.unit,id));
      select('node',id);locateSelection();
    }));
    body.append(links);
  }
  for(const note of report.notes)body.append(el('p',note,'aside-note'));
  $('auditDialog').showModal();
};
$('auditClose').onclick=()=>$('auditDialog').close();
async function openGraph(){
  if(!guard())return;
  const opened=await api.open();
  if(opened){await display(opened.graph,{fresh:true,critical:false,timeline:false,view:'auto',workTable:false});ui.file=opened.file;changeDirty(false);}
}
$('open').onclick=()=>run(openGraph);
async function save(as,filename){
  if(!ui.graph)return;
  const home=await api.homeStatus();
  const safeTitle='计划-'+ui.graph.title.replace(/[\\/<>:"|?*\x00-\x1f]/g,'_').replace(/[ .]+$/g,'').slice(0,70);
  const file=home.ready&&(!ui.file||filename)?(await api.homeExport(ui.graph,{kind:'graph',filename:filename||safeTitle})).path:await api.save(ui.graph,as?null:ui.file);
  if(file){ui.file=file;changeDirty(false);say('图文件已保存。');}return Boolean(file);
}
$('save').onclick=()=>run(()=>save(false));$('saveAs').onclick=()=>run(()=>save(true));
async function present(){
  if(!ui.graph?.nodes.length)throw Error('请先创建或打开网络图。');
  const {graph,view,unit}=ui;
  const deck=await api.draw(graph,{presentation:'reader',networkView:view,unit});
  const dialog=$('reader');
  dialog.showModal();
  try{
    const dispose=GridReader.mount(dialog,deck,{
      selected:ui.selected?.kind==='node'?ui.selected.id:null,
      close:()=>dialog.close(),save:()=>api.presentationSave(graph,view,unit)
    });
    dialog.addEventListener('close',dispose,{once:true});
  }catch(error){dialog.close();throw error;}
}
$('present').onclick=()=>run(present);
$('export').onclick=()=>run(async()=>{if(ui.graph&&await api.svg(ui.graph,ui.view==='flow'?ui.critical:ui.view,ui.unit,!!ui.network?.faces,ui.relations))say('SVG 已导出。');});
$('exportNetworkData').onclick=()=>run(async()=>{if(await api.networkData(ui.graph,ui.unit))say('双代号事件 JSON 已导出。');});
for(const [id,view] of [['networkTime','time'],['networkLogic','logic'],['flowView','flow']])
  $(id).onclick=()=>run(()=>display(ui.graph,{view,fitView:true,timeline:false,workTable:false}));
$('workList').onclick=()=>run(()=>display(ui.graph,{view:ui.view==='flow'?'time':ui.view,timeline:false,workTable:!ui.workTable,fitView:true}));
$('layout').onclick=()=>run(()=>display({...ui.graph,direction:$('direction').value},{forceLayout:true,fitView:true,change:true}));
$('cpm').onclick=()=>run(()=>display(ui.graph,{critical:!ui.critical,timeline:false}));
$('timelineView').onclick=()=>run(()=>display(ui.graph,{timeline:!ui.timeline,workTable:false,fitView:true}));
$('showProps').onclick=()=>{ui.props=ui.wide||!ui.props;ui.wide=false;showPanels();};
$('closeProps').onclick=()=>{ui.props=false;showPanels();};
$('focusSheet').onclick=()=>{ui.wide=!ui.wide;showPanels();fit({readable:true});};
$('fit').onclick=()=>{ui.big=false;fit();};
$('actualSize').onclick=()=>zoomAt(1);
$('networkAuto').onclick=()=>{ui.big=false;fit({readable:true});};
$('largeType').onclick=()=>{ui.big=!ui.big;fit({readable:true});};
$('flowMotion').onclick=()=>{
  ui.motion=!ui.motion;$('stage').classList.toggle('motion-paused',!ui.motion);
  $('flowMotion').setAttribute('aria-pressed',String(ui.motion));
  try{localStorage.setItem('griddraft-motion',ui.motion?'on':'off');}catch{}
};
let resizeTimer;
new ResizeObserver(()=>{
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{
    if(ui.busy||!['time','logic'].includes(ui.view)||ui.timeline||ui.workTable||!ui.graph||!ui.viewport)return;
    const canvas=$('canvas');
    if(Math.abs(canvas.clientWidth-ui.viewport.width)<60&&Math.abs(canvas.clientHeight-ui.viewport.height)<60)return;
    // Keep navigation available while the background worker recalculates spacing.
    display(ui.graph,{fitView:true,resizeOnly:true}).catch(error=>say(error.message,true));
  },450);
}).observe($('canvas'));
for(const [id,gain] of [['plus',1.22],['minus',1/1.22]])$(id).onclick=()=>zoomAt(ui.zoom*gain);
async function restoreHistory(from,to){
    if(!from.length)return;
    const previous=ui.graph;
    await display(from.at(-1));
    from.pop();to.push(previous);
    changeDirty(true);refresh();
}
function history(from,to){
  return run(()=>restoreHistory(from,to));
}
$('undo').onclick=()=>history(ui.previous,ui.next);$('redo').onclick=()=>history(ui.next,ui.previous);
document.addEventListener('keydown',e=>{
  if($('reader').open)return;
  if(e.key==='F8'&&!$('focusSheet').hidden&&!document.querySelector('dialog[open]')){e.preventDefault();$('focusSheet').click();return;}
  if(e.key==='F6'&&!$('present').hidden&&!document.querySelector('dialog[open]')){e.preventDefault();$('present').click();return;}
  if(!(e.ctrlKey||e.metaKey))return;
  const k=e.key.toLowerCase();
  if(k==='s'){e.preventDefault();$('save').click();}
  if(k==='z'&&!e.target.matches('input,textarea,select')){e.preventDefault();$(e.shiftKey?'redo':'undo').click();}
});
run(async()=>{try{const opened=await api.startupDocument();await display(opened?.graph??blank(),{fresh:true,view:opened?'auto':'flow'});if(opened){ui.file=opened.file;changeDirty(false);}await api.rendererReady();ui.startup.ready=true;}catch(error){ui.startup.error=error.message;throw error;}});
