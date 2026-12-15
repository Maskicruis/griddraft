'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const h=require('./project-home.cjs');
function createHomeManager({userData,sourceRoot,version,executable,launcher,explicitRoot,isolated=false,development=false}){
  const pointer=path.join(userData,'project-home.json');let home=null,loaded=false;
  async function status(){
    if(!loaded){
      loaded=true;let root=explicitRoot;
      if(!root)try{root=JSON.parse(await fs.readFile(pointer,'utf8')).root;}catch(e){if(e.code!=='ENOENT')throw Error('项目文件夹记录无法读取，请重新选择。');}
      if(root){try{home=await h.readHome(root);}catch(e){if(explicitRoot)throw e;return {ready:false,missingRoot:root,skipSetup:isolated||development};}}
    }
    return {ready:Boolean(home),root:home?.root??null,version:home?.boot.appVersion??version,skipSetup:isolated||development,
      suggestedRoot:path.join(path.dirname(executable),'GridDraft项目')};
  }
  async function requireHome(){await status();if(!home)throw Error('请先创建或选择完整项目文件夹。');return home.root;}
  async function use(root){home=await h.readHome(root);loaded=true;await h.atomic(pointer,JSON.stringify({root:home.root},null,2)+'\n');return status();}
  async function create(root,seedText){
    if(development)throw Error('请使用打包版创建完整项目文件夹。');
    const dist=await h.distribution({version,sourceRoot,executable,launcher});
    await h.installDistribution(root,dist,{seedText});return use(root);
  }
  async function adoptExisting(root){return use(root);}
  async function writeFile(kind,name,contents){
    const root=await requireHome(),ext=kind==='svg'?'.svg':kind==='html'?'.html':kind==='xlsx'?'.xlsx':'.json',relative=(kind==='graph'?'项目/':'导出/')+h.projectFileName(name,ext);
    const file=await h.protectedPath(root,relative),old=await h.bytesOrNull(file);
    if(old)await h.atomic(await h.protectedPath(root,'配置/文件历史/'+Date.now()+'-'+randomUUID()+ext),old);
    await h.atomic(file,contents);return {path:file,relative};
  }
  async function listFiles(){
    const root=await requireHome(),result=[];
    for(const directory of ['项目','示例','导入']){
      const dir=await h.protectedPath(root,directory);let entries=[];try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(e){if(e.code!=='ENOENT')throw e;}
      for(const entry of entries)if(entry.isFile()&&/\.(json|xlsx|txt|csv|tsv)$/i.test(entry.name)){
        const relative=directory+'/'+entry.name,file=await h.protectedPath(root,relative),st=await fs.stat(file);
        result.push({id:relative,name:entry.name,size:st.size});if(result.length>=200)return result;
      }
    }
    const config=await h.protectedPath(root,'配置/资源边界示例.json');try{const st=await fs.stat(config);if(st.isFile())result.push({id:'配置/资源边界示例.json',name:'资源边界示例.json',size:st.size});}catch(e){if(e.code!=='ENOENT')throw e;}
    return result;
  }
  async function readFile(id,max=32*1024*1024){
    const listed=await listFiles();if(!listed.some(f=>f.id===id))throw Error('只能读取项目文件夹内已列出的资料。');
    const file=await h.protectedPath(await requireHome(),id);if((await fs.stat(file)).size>max)throw Error('项目资料文件过大。');return {bytes:await fs.readFile(file),path:file,name:path.basename(file)};
  }
  async function install(bytes,onReady){const root=await requireHome(),dist=await h.readArchive(bytes);const result=await h.installDistribution(root,dist,{onReady});home=await h.readHome(root);return result;}
  return {status,requireHome,create,adoptExisting,writeFile,listFiles,readFile,install};
}
module.exports={createHomeManager};
