'use strict';
const installation={pending:null,resolve:null,busy:false};
async function ensureProjectHome(force=false){
  const info=await api.homeStatus();
  if(!force&&(info.ready||info.skipSetup))return info;
  if(installation.pending)return installation.pending;
  $('homePath').value=info.root||info.missingRoot||info.suggestedRoot;
  $('homeMessage').textContent=info.missingRoot?'原项目文件夹暂时不可用，请重新选择。':'选择项目文件夹。程序、默认值、示例、说明和项目输出将集中保存。';
  $('homeDialog').showModal();
  installation.pending=new Promise(resolve=>{installation.resolve=resolve;});return installation.pending;
}
$('homeBrowse').onclick=async()=>{try{const path=await api.homeChoose();if(path)$('homePath').value=path;}catch(e){$('homeMessage').textContent=e.message;}};
async function createHome(existing){
  if(installation.busy)return;installation.busy=true;$('homeCreate').disabled=$('homeExisting').disabled=true;
  $('homeMessage').textContent='正在准备完整项目文件夹…';
  try{const root=$('homePath').value.trim(),result=existing?await api.homeUse(root):await api.homeCreate(root,$('homePreserve').checked);
    $('homeDialog').close();installation.resolve?.(result);installation.resolve=null;installation.pending=null;
  }catch(e){$('homeMessage').textContent=e.message;}
  finally{installation.busy=false;$('homeCreate').disabled=$('homeExisting').disabled=false;}
}
$('homeCreate').onclick=()=>createHome(false);$('homeExisting').onclick=()=>createHome(true);
$('homeLater').onclick=()=>{if(installation.busy)return;$('homeDialog').close();installation.resolve?.({ready:false,cancelled:true});installation.resolve=null;installation.pending=null;};
$('homeDialog').addEventListener('cancel',event=>{event.preventDefault();$('homeLater').click();});
$('projectFolder').onclick=async()=>{try{const info=await ensureProjectHome();if(info.ready)await api.homeReveal();}catch(e){say(e.message,true);}};
