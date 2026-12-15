'use strict';

const form = $('modelForm');
const modelFields = form.elements;
const modelOptions = {
  deepseek:{endpoint:'https://api.deepseek.com/anthropic',model:'deepseek-flash'},
  compatible:{endpoint:'https://api.siliconflow.cn/v1',model:''}
};
let modelBusy = false, updatesBusy = false, settingsRequest = 0;

function statusLine(id, message, error=false) {
  $(id).textContent = message;
  $(id).classList.toggle('error',error);
}

function settingsTab(tab) {
  for (const button of document.querySelectorAll('[data-settings]')) {
    button.setAttribute('aria-pressed',String(button.dataset.settings===tab));
  }
  for (const panel of document.querySelectorAll('[data-setting-panel]')) {
    panel.hidden=panel.dataset.settingPanel!==tab;
  }
}

function readModelForm() {
  const {provider,endpoint,model,key} = Object.fromEntries(new FormData(form));
  return {provider,endpoint,model,key,removeKey:modelFields.removeKey.checked};
}

function populateModel(saved) {
  for (const name of ['provider','endpoint','model']) modelFields[name].value=saved[name];
  modelFields.key.value='';
  modelFields.key.placeholder=saved.hasKey?'已保存，留空保留当前服务的密钥':'输入 API 密钥';
  modelFields.removeKey.checked=false;
  if(saved.version)$('settingsVersion').textContent='V'+saved.version;
}

async function modelAction(action) {
  if(modelBusy)return;
  modelBusy=true;
  $('modelSave').disabled=$('modelTest').disabled=true;
  try { await action(); }
  catch(error) { statusLine('modelStatus',error.message,true); }
  finally {
    modelBusy=false;
    $('modelSave').disabled=$('modelTest').disabled=false;
  }
}

async function openSettings(section='model') {
  if(typeof section!=='string')section='model';
  const dialog=$('settingsDialog');
  if(!dialog.open)dialog.showModal();
  settingsTab(section);
  const request=++settingsRequest;
  if(!modelBusy)await modelAction(async()=>{
    statusLine('modelStatus','正在读取设置…');
    const saved=await api.modelSettings();
    if(request!==settingsRequest||!dialog.open)return;
    populateModel(saved);
    statusLine('modelStatus',saved.hasKey?'已保存 API 密钥':'尚未配置 API 密钥');
  });
}

$('settingsOpen').onclick=openSettings;
$('agentSettings').onclick=openSettings;
$('settingsClose').onclick=()=>$('settingsDialog').close();
$('settingsDialog').addEventListener('close',()=>{modelFields.key.value='';});
for(const button of document.querySelectorAll('[data-settings]'))button.onclick=()=>settingsTab(button.dataset.settings);
modelFields.provider.onchange=()=>{
  const selected=modelOptions[modelFields.provider.value];
  modelFields.endpoint.value=selected.endpoint;
  modelFields.model.value=selected.model;
  modelFields.key.value='';
  modelFields.key.placeholder='输入该服务商的 API 密钥';
  statusLine('modelStatus','更换服务商或 API 地址后，请填写对应的密钥。');
};
$('modelTest').onclick=()=>{
  if(!form.reportValidity())return;
  return modelAction(async()=>{
    statusLine('modelStatus','正在通过 Harness 测试模型…');
    await api.modelTest(readModelForm());
    statusLine('modelStatus','连接成功，可以保存配置。');
  });
};
form.onsubmit=event=>{
  event.preventDefault();
  modelAction(async()=>{
    const saved=await api.modelSave(readModelForm());
    populateModel(saved);
    statusLine('modelStatus',saved.hasKey?'模型配置与密钥已保存。':'模型配置已保存，尚未设置密钥。');
  });
};

async function updateAction(action) {
  if(updatesBusy)return;
  updatesBusy=true;
  $('updateCheck').disabled=$('updateDownload').disabled=$('updateInstall').disabled=true;
  try { await action(); }
  catch(error) { statusLine('updateStatus',error.message,true); }
  finally {
    updatesBusy=false;
    $('updateCheck').disabled=$('updateDownload').disabled=$('updateInstall').disabled=false;
  }
}

$('showRelease').onclick=()=>api.releasePage().catch(error=>statusLine('updateStatus',error.message,true));
let offeredUpdate=null;
$('updateCheck').onclick=()=>updateAction(async()=>{
  statusLine('updateStatus','正在检查 GitHub 正式发布…');
  $('updateDownload').hidden=$('updateNotes').hidden=$('updateReveal').hidden=$('updateInstall').hidden=true;
  const update=await api.updateCheck();
  offeredUpdate=update;
  statusLine('updateStatus',update.available?'可用新版 V'+update.version:'当前 V'+update.current+' 已是最新版本');
  $('updateDownload').hidden=!update.available;
  $('updateNotes').hidden=!update.notes;
  $('updateNotes').textContent=update.notes;
});
$('updateDownload').onclick=()=>updateAction(async()=>{
  const home=await ensureProjectHome();if(!home.ready)throw Error('请先创建项目文件夹。');
  statusLine('updateStatus','下载完整项目更新包…');
  const progress=$('updateProgress');
  progress.value=0;
  try{
    const completed=await api.updateDownload();
    statusLine('updateStatus',completed?'下载和 SHA‑256 校验完成。':'已取消下载。');
    $('updateReveal').hidden=!completed;
    $('updateInstall').hidden=!completed||offeredUpdate?.kind!=='project';
  }finally{progress.hidden=true;}
});
$('updateInstall').onclick=()=>updateAction(async()=>{
  if(ui.dirty){await save(false);if(ui.dirty)throw Error('请保存当前计划后再安装。');}
  statusLine('updateStatus','正在安装附件并等待新版窗口就绪…');
  await api.updateInstall(ui.file);statusLine('updateStatus','新版已启动，正在关闭旧窗口。');
});
$('updateReveal').onclick=()=>api.updateReveal().catch(error=>statusLine('updateStatus',error.message,true));
api.updateProgress(percent=>{
  $('updateProgress').hidden=false;
  $('updateProgress').value=percent;
  statusLine('updateStatus','下载新版 · '+percent+'%');
});

const conversation = {running:false,output:null,draft:null,actions:[],planStamp:null,generation:0,activeGeneration:null,started:false};
const toolNames={inspect_schedule:'检查当前网络',list_tasks:'查找工序',list_links:'查找连线',
  simulate_durations:'试算工期变更',edit_network:'修改网络图草稿',replace_network:'创建完整网络图',
  undo_draft:'撤销草稿修改',discard_draft:'放弃草稿',interface_action:'准备界面操作',list_duration_defaults:'查询本地工期TXT',inspect_planning_constraints:'检查资源边界',set_planning_constraints:'设置资源边界草稿',compare_workfaces:'比较工作面方案',
  software_status:'读取软件状态',list_project_files:'查找项目资料',load_material:'导入项目资料',inspect_excel_import:'检查Excel资料',configure_excel_import:'配置Excel字段',generate_from_excel:'生成Excel网络',
  update_duration_defaults:'更新默认工期并备份',apply_duration_defaults:'应用默认工期',duration_history:'查询工期备份',restore_duration_defaults:'恢复工期默认值',check_diagram_rules:'校核绘图规则'};
try{$('agentAutoApply').checked=localStorage.getItem('griddraft-auto-apply')!=='off';}catch{}
$('agentAutoApply').onchange=()=>{try{localStorage.setItem('griddraft-auto-apply',$('agentAutoApply').checked?'on':'off');}catch{}};

function appendMessage(text,role) {
  const message=el('p',text,'agent-message '+role);
  $('agentMessages').append(message);
  scrollMessages();
  return message;
}

function scrollMessages() {
  const messages=$('agentMessages');
  messages.scrollTop=messages.scrollHeight;
}

function showDraft(draft, stamp) {
  conversation.draft=draft;
  conversation.planStamp=stamp;
  $('agentDraft').hidden=!draft;
  if(!draft)return;
  $('draftTitle').textContent='网络图草稿 · '+draft.changes.length+' 项变更 · 工期 '+(draft.before??'待计算')+' → '+(draft.after??'待计算')+' 天';
  $('draftChanges').replaceChildren(...draft.changes.map(change=>el('li',change.description)));
  $('draftIssues').textContent=draft.issues.map(issue=>issue.message).join('；');
}

function resetConversation() {
  api.agentReset().catch(error=>appendMessage(error.message,'assistant'));
  conversation.actions=[];
  conversation.started=false;
  conversation.generation++;
  conversation.output=null;
  showDraft(null,null);
  $('agentMessages').replaceChildren();
  appendMessage('可以直接说：创建27台风机的项目；把风机垫层默认改为3天并应用；按2、3个工作面比较；保存项目并导出SVG。也可通过对话导入资料、配置资源、打开设置和更新。密钥请在本地模型设置输入。','assistant');
}

function updateAgentContext(){
  if(!ui.graph)return;
  const names={time:'双代号时标',logic:'双代号结构',flow:'流程编辑',summary:'重复模块总览'};
  const selected=dataForSelection();
  $('agentContext').textContent=ui.graph.title+' · '+(ui.timeline?'时间轴':ui.workTable?'工作表':names[ui.view])+
    (selected?' · 选中 '+(selected.label||selected.id):'');
}
document.addEventListener('griddraft:context-changed',updateAgentContext);
$('agentOpen').onclick=()=>{
  if(!ui.graph)return;
  updateAgentContext();
  if(!$('agentDialog').open)$('agentDialog').show();
  $('agentQuestion').focus();
};
$('agentClose').onclick=()=>$('agentDialog').close();
$('agentReset').onclick=resetConversation;
document.addEventListener('griddraft:plan-opened',()=>{
  if(conversation.running)api.agentStop().catch(()=>{});
  conversation.generation++;
  conversation.output=null;conversation.actions=[];
  showDraft(null,null);
  if(conversation.started)appendMessage('已切换当前网络图。后续操作以新打开的图为准。','tool');
  updateAgentContext();
});
resetConversation();

api.agentEvent(event=>{
  if(!conversation.running||conversation.activeGeneration!==conversation.generation)return;
  if(event.kind==='notice')appendMessage(event.text,'tool');
  else if(event.kind==='planning-result'){
    planning.result=event.result;planning.demo=false;planning.graph=null;planning.config=event.result.config;renderPlanningResult();
    const b=el('button','查看工作面比选结果');b.type='button';b.onclick=()=>{if(!$('planningDialog').open)$('planningDialog').show();populateConstraints(event.result.config);planning.result=event.result;renderPlanningResult();$('planningSource').textContent='智能体本地计算结果';};
    $('agentMessages').append(b);
  }else if(event.kind==='tool'){
    if(conversation.output&&!conversation.output.textContent)conversation.output.remove();
    appendMessage(toolNames[event.name]??'处理计划数据','tool');
    conversation.output=null;
  }else if(event.kind==='text'){
    if(!conversation.output)conversation.output=appendMessage('','assistant');
    conversation.output.textContent+=event.text;
    scrollMessages();
  }
});

$('agentStop').onclick=()=>api.agentStop().catch(error=>appendMessage(error.message,'assistant'));
$('agentForm').onsubmit=async event=>{
  event.preventDefault();
  const question=$('agentQuestion').value.trim();
  if(!question||!ui.graph||conversation.running)return;
  const local=localAgentCommand(question);
  if(local){$('agentQuestion').value='';appendMessage(question,'user');try{await run(()=>executeInterfaceActions([local]));}catch(e){appendMessage(e.message,'assistant');}return;}
  const generation=conversation.generation;
  const stamp=JSON.stringify(ui.graph);
  const plan=ui.graph;
  conversation.running=true;
  conversation.started=true;
  conversation.activeGeneration=generation;
  $('agentSend').disabled=$('agentReset').disabled=true;
  $('draftApply').disabled=$('draftPreview').disabled=true;
  $('agentStop').hidden=false;
  $('agentQuestion').value='';
  appendMessage(question,'user');
  const working=appendMessage('正在读取当前计划…','tool');
  conversation.output=appendMessage('','assistant');
  try{
    const selected=dataForSelection();
    const selection=ui.selected?{...ui.selected,details:selected}:null;
    if(selection?.kind==='event'){
      const arrows=ui.network.arrows.filter(arrow=>arrow.from===selection.id||arrow.to===selection.id);
      selection.relatedArrows=arrows.slice(0,100);
      selection.relatedCount=arrows.length;
    }
    const context={view:ui.timeline?'timeline':ui.workTable?'table':ui.view,unit:ui.unit,selection,
      canUndo:ui.previous.length>0,canRedo:ui.next.length>0};
    const result=await api.agentRun(plan,question,context);
    if(generation!==conversation.generation)return;
    if(!conversation.output?.textContent)appendMessage(result.answer,'assistant');
    showDraft(result.draft,stamp);
    conversation.actions=result.actions;
    if(result.draft&&$('agentAutoApply').checked&&result.draft.issues.every(i=>i.code==='MISSING_DURATION')&&JSON.stringify(ui.graph)===stamp){
      await run(async()=>{
        await backupBeforeImport(result.actions);
        const graph=await api.agentApply(ui.graph,result.draft.id);await displayAgentChange(graph,result.actions);showDraft(null,null);
        appendMessage('已自动应用 '+result.draft.changes.length+' 项可撤销修改。','tool');
        if(result.draft.issues.length)appendMessage('工序清单已生成，未填工期保留为空；补齐前不计算完整计划。','tool');
        await executeInterfaceActions(result.actions);
      });
    }else if(!result.draft){
      if(JSON.stringify(ui.graph)===stamp)await run(()=>executeInterfaceActions(result.actions));
      else if(result.actions.length)appendMessage('当前图已变化，请重新请求界面操作。','assistant');
    }
  }catch(error){
    if(generation===conversation.generation){
      appendMessage(error.message,'assistant');
      $('agentQuestion').value=question;
    }
  }finally{
    working.remove();
    $('agentMessages').querySelectorAll('.agent-message:empty').forEach(node=>node.remove());
    conversation.output=null;
    conversation.running=false;
    conversation.activeGeneration=null;
    $('agentSend').disabled=$('agentReset').disabled=false;
    $('draftApply').disabled=$('draftPreview').disabled=false;
    $('agentStop').hidden=true;
  }
};

$('draftApply').onclick=()=>{
  if(!conversation.draft)return;
  if(JSON.stringify(ui.graph)!==conversation.planStamp){
    appendMessage('当前计划已修改。请基于当前计划重新试算。','assistant');
    showDraft(null,null);
    return;
  }
  run(async()=>{
    await backupBeforeImport(conversation.actions);
    const graph=await api.agentApply(ui.graph,conversation.draft.id);
    await displayAgentChange(graph,conversation.actions);
    showDraft(null,null);
    appendMessage('网络图草稿已应用，可继续对话或使用撤销。','assistant');
    const actions=conversation.actions;
    conversation.actions=[];
    await executeInterfaceActions(actions);
  });
};

async function displayAgentChange(graph,actions){
  const replaced=!ui.graph.nodes.length||actions.some(a=>['adopt_file','clear_file'].includes(a.action))||
    !graph.nodes.some(n=>ui.graph.nodes.some(existing=>n.id===existing.id));
  if(replaced)ui.selected=null;
  await display(graph,{change:true,fitView:true,...(replaced?{view:'auto',unit:null,timeline:false,workTable:false,critical:false}:{})});
}
async function executeInterfaceActions(actions){
  try{
  for(const action of actions){
    switch(action.action){
      case 'view':{
        const extra=action.view==='timeline'?{timeline:true,workTable:false}:
          action.view==='table'?{timeline:false,workTable:true,view:'time'}:
            {timeline:false,workTable:false,view:action.view,...(action.view==='summary'?{unit:null}:{})};
        await display(ui.graph,{...extra,fitView:true});
        break;
      }
      case 'focus':{
        const nodes=action.kind==='node'?ui.graph.nodes:ui.graph.edges;
        if(!nodes.some(item=>item.id===action.id))throw Error('定位对象已变化。');
        let marker=Array.from($('stage').querySelectorAll('[data-node],[data-edge],[data-activity]')).find(item=>
          item.dataset.node===action.id||item.dataset.edge===action.id||item.dataset.activity===action.id);
        if(!marker||$('canvas').hidden){
          await display(ui.graph,{view:'flow',unit:null,timeline:false,workTable:false,fitView:true});
          marker=Array.from($('stage').querySelectorAll('[data-node],[data-edge]')).find(item=>
            item.dataset.node===action.id||item.dataset.edge===action.id);
        }
        select(action.kind,action.id);
        locateSelection();
        break;
      }
      case 'layout':
        await display({...ui.graph,direction:action.direction},{forceLayout:true,view:'flow',timeline:false,workTable:false,fitView:true,change:true});
        break;
      case 'undo':await restoreHistory(ui.previous,ui.next);break;
      case 'redo':await restoreHistory(ui.next,ui.previous);break;
      case 'open':await openGraph();return;
      case 'save':if(await save(false,action.filename))appendMessage('保存操作已完成。','tool');else appendMessage('保存已取消。','tool');break;
      case 'save_as':await save(true,action.filename);break;
      case 'export_xlsx':{const options={...await api.xlsxSettings(),...action,title:action.title||ui.graph.project?.name||ui.graph.title};if(options.startDate||options.mode==='checklist'){const result=await exportScheduleDirect(options);appendMessage(result?'Excel文件已导出。':'已取消导出。','tool');}else{await openScheduleExport(options);appendMessage('请在本地导出窗口填写开工日期后导出。','tool');}break;}
      case 'export_html':case 'export_svg':case 'export_events':case 'export_comparison':case 'export_project_info':{
        const home=await ensureProjectHome();if(!home.ready)throw Error('请先创建项目文件夹。');
        const kind={export_html:'html',export_svg:'svg',export_events:'events',export_comparison:'comparison',export_project_info:'project-info'}[action.action];
        const result=await api.homeExport(ui.graph,{kind,filename:action.filename,view:ui.view==='flow'?'flow':ui.view,critical:ui.critical,unit:ui.unit});
        say('已导出：'+result.relative);appendMessage('已导出到项目文件夹：'+result.relative,'tool');break;
      }
      case 'adopt_file':{
        const loaded=await api.adoptFile(action.token),same=JSON.stringify(ui.graph)===JSON.stringify(loaded.graph);
        ui.file=loaded.file;ui.previous=same?[]:[loaded.graph];ui.next=[];changeDirty(!same);refresh();break;
      }
      case 'clear_file':ui.file=null;changeDirty(true);break;
      case 'new':if(guard())await display(blank(),{fresh:true,critical:false,timeline:false,view:'flow',workTable:false});break;
      case 'project_info':await openProject();break;
      case 'show_planning':await openPlanningForAgent();break;
      case 'show_durations':await openPlanningForAgent();document.querySelector('[data-planning-tab=durations]').click();break;
      case 'show_settings':await openSettings(action.section);break;
      case 'configure_model':await openSettings('model');for(const key of ['provider','endpoint','model'])modelFields[key].value=action[key];statusLine('modelStatus','模型参数已填入，密钥仅在本地输入。');break;
      case 'test_model':await $('modelTest').onclick();break;
      case 'save_model':await modelAction(async()=>{const saved=await api.modelSave(readModelForm());populateModel(saved);statusLine('modelStatus','模型配置已保存。');});break;
      case 'check_updates':await openSettings('updates');await $('updateCheck').onclick();break;
      case 'download_update':await openSettings('updates');await $('updateDownload').onclick();break;
      case 'install_update':await $('updateInstall').onclick();break;
      case 'open_project_folder':{const h=await ensureProjectHome();if(h.ready)await api.homeReveal();break;}
      case 'project_setup':await ensureProjectHome(true);break;
      case 'zoom':zoomAt(action.scale);break;
      case 'fit':fit();break;
      case 'readable':fit({readable:true});break;
      case 'present':await present();break;
      case 'actual_size':zoomAt(1);break;
      case 'motion':if(ui.motion!==action.enabled)$('flowMotion').onclick();break;
      case 'select_unit':ui.selected=null;await display(ui.graph,{unit:action.unit,view:action.unit&&ui.view==='summary'?'logic':ui.view,fitView:true});break;
      case 'show_audit':if(!ui.network)await display(ui.graph,{view:'time',timeline:false,workTable:false});if(!ui.audit)throw Error('请先补齐工期并检查前置关系。');$('networkAudit').onclick();break;
      case 'show_reference':case 'show_demo':if(guard())await display(await api[action.action==='show_reference'?'reference':'demo'](),{fresh:true,critical:false,timeline:false,view:'time',workTable:false});break;
      case 'import_excel':await api.materialLoad('excel');await $('excelOpen').onclick();break;
      case 'import_durations':await api.materialLoad('duration');await $('planningOpen').onclick();document.querySelector('[data-planning-tab=durations]').click();break;
      case 'import_project':{const loaded=await api.materialLoad('project');if(loaded&&guard()){await display(loaded.graph,{fresh:true,view:'auto'});changeDirty(true);}break;}
    }
  }
  }catch(error){appendMessage('操作未完成：'+error.message,'assistant');throw error;}
}

async function backupBeforeImport(actions){if(ui.dirty&&actions.some(a=>a.action==='adopt_file')){const home=await api.homeStatus();if(home.ready)await api.homeExport(ui.graph,{kind:'graph',filename:'导入前自动恢复-'+Date.now()+'.json'});}}
async function openPlanningForAgent(){const result=planning.result;await $('planningOpen').onclick();if(result){populateConstraints(result.config);planning.result=result;renderPlanningResult();}}
function localAgentCommand(text){
  const value=text.trim().replace(/[。！!？?]+$/,'');
  const commands={'打开设置':{action:'show_settings',section:'model'},'打开模型设置':{action:'show_settings',section:'model'},'配置API':{action:'show_settings',section:'model'},'打开项目文件夹':{action:'open_project_folder'},'检查更新':{action:'check_updates'},'下载更新':{action:'download_update'},'安装并重启':{action:'install_update'}};
  return commands[value]??null;
}

$('draftPreview').onclick=()=>run(async()=>{
  if(!conversation.draft)return;
  const result=await api.agentPreview(ui.graph,conversation.draft.id);
  const parsed=new DOMParser().parseFromString(result.svg,'image/svg+xml');
  if(parsed.documentElement.localName!=='svg')throw Error('草稿预览加载失败。');
  $('draftCanvas').replaceChildren(document.importNode(parsed.documentElement,true));
  $('draftDialog').showModal();
});
$('previewClose').onclick=()=>$('draftDialog').close();
