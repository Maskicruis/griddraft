'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {blankDurationText,parseDurations}=require('./durations.cjs');
const VERSION=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const MARKER='griddraft-project.json',BOOT='配置/启动.json',BUNDLE='分发清单.json',PREFIX='GridDraft项目/';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function safe(root,relative){
  if(typeof relative!=='string'||relative.length>200||relative.includes('\\')||relative.split('/').some(p=>!p||p==='.'||p==='..'||/[<>:"|?*\x00-\x1f]/.test(p)||/[ .]$/.test(p)||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(p)))throw Error('项目包包含无效路径。');
  const resolved=path.resolve(root,relative);if(!resolved.startsWith(path.resolve(root)+path.sep))throw Error('路径超出项目文件夹。');return resolved;
}
async function protectedPath(root,relative){
  const file=safe(root,relative);let current=path.resolve(root);
  for(const part of ['',...relative.split('/')]){
    if(part)current=path.join(current,part);
    try{if((await fs.lstat(current)).isSymbolicLink())throw Error('项目路径包含符号链接或重定向：'+relative);}catch(error){if(error.code!=='ENOENT')throw error;}
  }return file;
}
async function atomic(file,bytes){await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,bytes,{flag:'wx'});try{await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}}
async function bytesOrNull(file){try{return await fs.readFile(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
function validateManifest(m){
  if(m?.kind!=='griddraft-project-bundle'||m.version!==1||!VERSION.test(m.appVersion)||!Array.isArray(m.files)||m.files.length<3||m.files.length>100)throw Error('项目包清单无效。');
  const program='程序/GridDraft-Desktop-'+m.appVersion+'-x64.exe',paths=new Set();let total=0;
  for(const entry of m.files){safe(path.resolve('.'),entry.path);const key=entry.path.toLowerCase();if(paths.has(key)||[MARKER,BOOT,BUNDLE].includes(entry.path)||!/^[a-f0-9]{64}$/.test(entry.sha256)||!Number.isSafeInteger(entry.size)||entry.size<0||!['program','preserve','managed'].includes(entry.policy))throw Error('项目包文件清单无效。');paths.add(key);total+=entry.size;}
  if(total>800*1024*1024||!m.files.some(e=>e.path===program&&e.policy==='program')||!m.files.some(e=>e.path==='GridDraft.exe'&&['preserve','managed'].includes(e.policy))||!m.files.some(e=>e.path==='工期默认值.txt'&&e.policy==='preserve'))throw Error('项目包缺少程序、启动入口或工期附件。');
  return m;
}
function metadata(manifest,files){
  const program=manifest.files.find(e=>e.policy==='program');
  return {[BOOT]:Buffer.from(JSON.stringify({version:1,appVersion:manifest.appVersion,program:program.path,sha256:program.sha256},null,2)+'\n'),
    [MARKER]:Buffer.from(JSON.stringify({version:1,kind:'griddraft-project',appVersion:manifest.appVersion,files:files??Object.fromEntries(manifest.files.map(e=>[e.path,e.sha256]))},null,2)+'\n')};
}
async function distribution({version,executable,launcher,sourceRoot}){
  if(!VERSION.test(version))throw Error('项目版本无效。');
  const definitions=[['GridDraft.exe',launcher,'managed'],['程序/GridDraft-Desktop-'+version+'-x64.exe',executable,'program'],
    ['工期默认值.txt',null,'preserve'],['配置/资源边界示例.json',path.join(sourceRoot,'examples/workfaces-constraints.json'),'preserve'],
    ['示例/27台工作面演示.json',path.join(sourceRoot,'examples/workfaces-demo.json'),'managed'],['示例/Excel导入示例.xlsx',path.join(sourceRoot,'examples/excel-plan.xlsx'),'managed'],
    ['示例/工程校核算例.json',path.join(sourceRoot,'examples/engineering-reference.json'),'managed'],
    ['说明/使用说明.md',path.join(sourceRoot,'docs/project-installation.md'),'managed'],['说明/资源与工期说明.md',path.join(sourceRoot,'docs/resource-planning.md'),'managed'],
    ['说明/Excel导出与默认工期.md',path.join(sourceRoot,'docs/excel-schedule-export.md'),'managed'],
    ['说明/网络图阅读与演示.md',path.join(sourceRoot,'docs/reading.md'),'managed'],
    ['说明/制图与校核.md',path.join(sourceRoot,'docs/engineering-network-rules.md'),'managed'],
    ['说明/LICENSE.txt',path.join(sourceRoot,'LICENSE'),'managed']];
  const entries=new Map(),files=[];
  for(const [relative,file,policy] of definitions){const bytes=file?await fs.readFile(file):Buffer.from(blankDurationText());entries.set(relative,bytes);files.push({path:relative,policy,size:bytes.length,sha256:sha(bytes)});}
  const {createPresentation,presentationHtml}=require('./presentation.cjs');
  const project=require('./project.cjs').generateProject(require('../examples/project-brief.json')).graph;
  const plan='示例/01-风场模块与工序.json',source=Buffer.from(JSON.stringify(project,null,2)+'\n');
  entries.set(plan,source);files.push({path:plan,policy:'managed',size:source.length,sha256:sha(source)});
  for(const [relative,graph,networkView] of [['示例/01-风场模块与工序.html',project,'summary'],['示例/02-关键工作与时标.html',require('../examples/fuyu-demo.json'),'time'],
    ['示例/03-14天工程校核.html',require('../examples/engineering-reference.json'),'time']]){
    const bytes=Buffer.from(presentationHtml(await createPresentation(graph,{networkView})));
    entries.set(relative,bytes);files.push({path:relative,policy:'managed',size:bytes.length,sha256:sha(bytes)});
  }
  return {manifest:validateManifest({version:1,kind:'griddraft-project-bundle',appVersion:version,files}),entries};
}
async function archiveProject(distribution){
  const zip=new (require('jszip'))();const {manifest,entries}=distribution;
  for(const [relative,bytes] of entries)zip.file(PREFIX+relative,bytes);
  for(const [relative,bytes] of Object.entries(metadata(manifest)))zip.file(PREFIX+relative,bytes);
  zip.file(PREFIX+BUNDLE,JSON.stringify(manifest,null,2)+'\n');
  for(const directory of ['项目','导出','导入','更新','配置/工期历史'])zip.folder(PREFIX+directory);
  return zip.generateAsync({type:'nodebuffer',compression:'STORE'});
}
async function readArchive(bytes){
  if(bytes.length>800*1024*1024)throw Error('项目更新包超过800 MiB。');const zip=await require('jszip').loadAsync(bytes);
  const manifestFile=zip.file(PREFIX+BUNDLE);if(!manifestFile)throw Error('更新包没有项目清单。');
  if(manifestFile._data?.uncompressedSize>128*1024)throw Error('项目清单过大。');
  const manifest=validateManifest(JSON.parse(await manifestFile.async('string'))),allowed=new Set([...manifest.files.map(e=>PREFIX+e.path),PREFIX+MARKER,PREFIX+BOOT,PREFIX+BUNDLE]);
  let total=0;
  for(const [name,entry] of Object.entries(zip.files)){
    if(entry.dir){if(!name.startsWith(PREFIX))throw Error('项目包目录无效。');continue;}
    if(!allowed.has(name)||entry.unsafeOriginalName&&entry.unsafeOriginalName!==name||(Number(entry.unixPermissions)&0o170000)===0o120000)throw Error('项目包包含未声明或重定向的文件。');
    total+=entry._data?.uncompressedSize??0;if(total>800*1024*1024)throw Error('项目包展开内容过大。');
  }
  const entries=new Map();for(const file of manifest.files){const item=zip.file(PREFIX+file.path);if(!item||item._data?.uncompressedSize!==file.size)throw Error('项目附件缺失或大小不符：'+file.path);const bytes=await item.async('nodebuffer');if(sha(bytes)!==file.sha256)throw Error('项目附件校验失败：'+file.path);entries.set(file.path,bytes);}
  for(const [relative,expected] of Object.entries(metadata(manifest))){const item=zip.file(PREFIX+relative);if(!item||!(await item.async('nodebuffer')).equals(expected))throw Error('项目启动元数据不匹配。');}
  return {manifest,entries};
}
async function readHome(root){
  const marker=JSON.parse(await fs.readFile(await protectedPath(root,MARKER),'utf8'));
  const boot=JSON.parse(await fs.readFile(await protectedPath(root,BOOT),'utf8'));
  if(marker.kind!=='griddraft-project'||marker.version!==1||!VERSION.test(marker.appVersion)||boot.version!==1||boot.appVersion!==marker.appVersion||boot.program!=='程序/GridDraft-Desktop-'+boot.appVersion+'-x64.exe'||!/^[a-f0-9]{64}$/.test(boot.sha256))throw Error('项目文件夹的启动配置无效。');
  return {root:path.resolve(root),marker,boot};
}
async function installDistribution(root,distribution,{onReady,seedText}={}){
  root=path.resolve(root);validateManifest(distribution.manifest);await fs.mkdir(root,{recursive:true});
  const {manifest,entries}=distribution,previous=await readHome(root).catch(async error=>{if(await bytesOrNull(safe(root,MARKER)))throw error;return null;});
  if(previous){const old=previous.boot.appVersion.split('.').map(Number),next=manifest.appVersion.split('.').map(Number);let comparison=0;for(let i=0;i<3&&!comparison;i++)comparison=Math.sign(next[i]-old[i]);if(comparison<0)throw Error('项目文件夹版本较新，请使用相同或更新版本，避免覆盖。');}
  const changes=[],preserved=[],references=[],oldMeta={};let committed=false;
  const installId=randomUUID(),backupRoot='更新/事务-'+installId;
  async function change(relative,bytes){
    const file=await protectedPath(root,relative),before=await bytesOrNull(file);if(before?.equals(bytes))return;
    if(before)await atomic(await protectedPath(root,backupRoot+'/'+relative),before);
    await atomic(file,bytes);changes.push({relative,before,afterHash:sha(bytes)});
  }
  try{
    const bases={...previous?.marker.files};
    for(const entry of manifest.files){
      let next=entries.get(entry.path);if(!next||sha(next)!==entry.sha256)throw Error('安装数据损坏。');
      const existing=await bytesOrNull(await protectedPath(root,entry.path));
      if(existing&&(entry.policy==='preserve'||entry.policy==='managed'&&sha(existing)!==bases[entry.path])){
        preserved.push(entry.path);
        if(sha(existing)!==entry.sha256&&entry.path!=='GridDraft.exe'){const reference='说明/更新参考/'+manifest.appVersion+'/'+entry.path;await change(reference,next);references.push(reference);}
      }else{
        if(!existing&&entry.path==='工期默认值.txt'&&seedText){parseDurations(seedText);next=Buffer.from(seedText);}
        await change(entry.path,next);
      }
      bases[entry.path]=entry.policy==='managed'&&existing&&sha(existing)!==bases[entry.path]?(bases[entry.path]??entry.sha256):entry.sha256;
    }
    for(const directory of ['项目','导出','导入','更新','配置/工期历史'])await fs.mkdir(await protectedPath(root,directory),{recursive:true});
    for(const [relative,bytes] of Object.entries(metadata(manifest,bases))){oldMeta[relative]=await bytesOrNull(await protectedPath(root,relative));await change(relative,bytes);}
    committed=true;
    if(onReady)await onReady({root,version:manifest.appVersion,program:safe(root,'程序/GridDraft-Desktop-'+manifest.appVersion+'-x64.exe')});
    return {root,version:manifest.appVersion,preserved,references};
  }catch(error){
    const errors=[];
    for(const item of changes.reverse())try{const file=await protectedPath(root,item.relative),current=await bytesOrNull(file);if(current&&sha(current)===item.afterHash){if(item.before)await atomic(file,item.before);else await fs.rm(file,{force:true});}}catch(e){errors.push(e.message);}
    throw Error((committed?'新版启动未确认，已尝试恢复旧版。':'项目安装失败，已尝试恢复原文件。')+error.message+(errors.length?' 恢复详情：'+errors.join('；'):''));
  }
}
function projectFileName(value,extension){
  if(typeof value!=='string'||value.length>100||/[\\/<>:"|?*\x00-\x1f]/.test(value)||/[ .]$/.test(value)||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(value)||!value.trim()||value==='.'||value==='..')throw Error('请使用不含路径的有效文件名。');
  return value.toLowerCase().endsWith(extension.toLowerCase())?value:value+extension;
}
module.exports={MARKER,BOOT,BUNDLE,PREFIX,sha,safe,protectedPath,atomic,bytesOrNull,metadata,validateManifest,distribution,archiveProject,readArchive,readHome,installDistribution,projectFileName};
