'use strict';
let xlsxBusy=false;
async function openScheduleExport(overrides={}){
  const saved=await api.xlsxSettings(),options={...saved,...overrides};
  const title=overrides.title||ui.graph.project?.name||ui.graph.title.replace(/ · 模板网络初稿$/,'');
  const cleanTitle=title.replace(/[\\/<>:"|?*]/g,'_').slice(0,75);$('xlsxPlanTitle').value=title;$('xlsxFilename').value=options.filename||(cleanTitle.endsWith('进度计划')?cleanTitle:cleanTitle+'进度计划')+'.xlsx';
  $('xlsxMode').value=options.mode||'plan';$('xlsxStart').value=options.startDate||'';$('xlsxCalendar').value=options.calendar||'continuous';$('xlsxSummary').checked=options.includeSummary!==false;updateXlsxMode();
  $('xlsxStatus').textContent='';if(!$('xlsxDialog').open)$('xlsxDialog').showModal();
}
async function exportScheduleDirect(options){
  const home=await ensureProjectHome();
  const result=home.ready?await api.homeExport(ui.graph,{...options,kind:'xlsx'}):await api.xlsx(ui.graph,options);
  if(result)say('Excel进度计划已导出：'+(result.relative||result.path));return result;
}
$('xlsxExport').onclick=()=>openScheduleExport().catch(e=>say(e.message,true));
$('xlsxClose').onclick=()=>{if(!xlsxBusy)$('xlsxDialog').close();};
function updateXlsxMode(){const draft=$('xlsxMode').value==='checklist';$('xlsxStart').required=!draft;$('xlsxStart').disabled=$('xlsxCalendar').disabled=draft;}
$('xlsxMode').onchange=updateXlsxMode;
$('xlsxForm').onsubmit=async event=>{
  event.preventDefault();if(xlsxBusy||!$('xlsxForm').reportValidity())return;xlsxBusy=true;$('xlsxSubmit').disabled=true;
  try{const result=await exportScheduleDirect({mode:$('xlsxMode').value,title:$('xlsxPlanTitle').value.trim(),filename:$('xlsxFilename').value.trim(),startDate:$('xlsxStart').value,calendar:$('xlsxCalendar').value,includeSummary:$('xlsxSummary').checked});if(result)$('xlsxDialog').close();else $('xlsxStatus').textContent='已取消导出。';}
  catch(e){$('xlsxStatus').textContent=e.message;}
  finally{xlsxBusy=false;$('xlsxSubmit').disabled=false;}
};
