'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const defaults=require('./durations.cjs');
async function atomic(file,content){const temp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,content,'utf8');try{await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}}
function createDurationStore(directory,seedFile,{getProjectRoot}={}){
  const folder=path.join(directory,'planning'),local=path.join(folder,'工期默认值.txt'),pointer=path.join(folder,'duration-location.json');
  let selected;
  async function filename(){
    if(selected)return selected;await fs.mkdir(folder,{recursive:true});
    try{const data=JSON.parse(await fs.readFile(pointer,'utf8'));if(typeof data.path==='string'&&path.isAbsolute(data.path))return selected=data.path;}catch(error){if(error.code!=='ENOENT')throw Error('工期TXT路径记录无法读取。');}
    let target=local;
    if(seedFile)try{const st=await fs.stat(seedFile);if(st.isFile()&&st.size<=2*1024*1024){defaults.parseDurations(await fs.readFile(seedFile,'utf8'));target=seedFile;}}catch(error){if(error.code!=='ENOENT')throw error;}
    if(target===local)try{await fs.writeFile(local,defaults.blankDurationText(),{encoding:'utf8',flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
    await atomic(pointer,JSON.stringify({path:target}));selected=target;return selected;
  }
  async function read(){const file=await filename();let text;try{if((await fs.stat(file)).size>2*1024*1024)throw Error('工期TXT超过2 MiB。');text=await fs.readFile(file,'utf8');}catch(error){throw Error('无法读取工期TXT：'+file+'；请检查盘符或重新导入。'+error.message);}return {path:file,text,catalog:defaults.parseDurations(text)};}
  async function useFile(file){const text=await fs.readFile(file,'utf8');defaults.parseDurations(text);await fs.mkdir(folder,{recursive:true});await atomic(pointer,JSON.stringify({path:path.resolve(file)}));selected=path.resolve(file);return read();}
  async function historyFolder(){const root=await getProjectRoot?.();const dir=root?await require('./project-home.cjs').protectedPath(root,'配置/工期历史'):path.join(folder,'history');await fs.mkdir(dir,{recursive:true});return dir;}
  async function backup(text){const id=Date.now()+'-'+randomUUID()+'.txt';await fs.writeFile(path.join(await historyFolder(),id),text,{encoding:'utf8',flag:'wx'});return id;}
  async function importBytes(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength>2*1024*1024)throw Error('工期TXT最大2 MiB。');
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8';let text;
    try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{throw Error('请将工期TXT保存为UTF-8或UTF-16LE。');}
    defaults.parseDurations(text);await fs.mkdir(folder,{recursive:true});
    // Importing creates a managed copy; the selected source text is preserved.
    const root=await getProjectRoot?.(),target=root?await require('./project-home.cjs').protectedPath(root,'工期默认值.txt'):local;
    const old=await fs.readFile(target,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return null;});if(old!==null)await backup(old);
    await atomic(target,text);await atomic(pointer,JSON.stringify({path:target}));selected=target;return read();
  }
  async function patch(patches,expectedHash){
    const current=await read();if(expectedHash!==current.catalog.hash)throw Error('工期TXT已变化，请重新读取后再修改。');
    if(!Array.isArray(patches)||!patches.length||patches.length>100||new Set(patches.map(p=>p.key)).size!==patches.length)throw Error('每次修改1至100个不同的工期条目。');
    const records=new Map(current.catalog.records.map(r=>[r.key,r])),lines=current.text.replace(/^\uFEFF/,'').split(/\r?\n/);
    for(const p of patches){
      if(!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,100}$/.test(p.key??'')||p.key.startsWith('REF'))throw Error('参考REF记录保留原始基准，请修改对应模板或新增项目覆盖条目。');
      if(p.days!==undefined&&p.days!==null&&!require('./time-values.cjs').validDays(p.days))throw Error('工期须为0至100000整数或0.5工日的倍数。');
      const prior=records.get(p.key);if(!prior&&(!p.label||!p.scope))throw Error('新增工期条目需要名称和工程范围。');
      const start=lines.findIndex(line=>line.trim()==='['+p.key+']');let end=start<0?lines.length:lines.findIndex((line,i)=>i>start&&/^\[.*\]$/.test(line.trim()));if(end<0)end=lines.length;
      if(p.delete){if(start>=0)lines.splice(start,end-start);continue;}
      const values={};
      if(p.days!==undefined){values['工期']=p.days===null?'待填写':String(p.days);if(prior?.ref)values['引用']='';values['来源']=p.source??'用户对话设置'+(prior?.ref?'；原参考 '+prior.ref:'');}
      for(const [key,label] of [['label','名称'],['scope','工程'],['ref','引用'],['source','来源']])if(p[key]!==undefined){if(typeof p[key]!=='string'||p[key].length>1000||/[\r\n]/.test(p[key]))throw Error('工期字段无效。');values[label]=p[key];}
      if(!prior){lines.push('','['+p.key+']','性质 = 模板');for(const [field,value] of Object.entries(values))lines.push(field+' = '+value);}
      else for(const [field,value] of Object.entries(values)){
        const at=lines.findIndex((line,i)=>i>start&&i<end&&line.split('=')[0].trim()===field);
        if(at>=0)lines[at]=field+' = '+value;else{lines.splice(end,0,field+' = '+value);end++;}
      }
    }
    const text=lines.join(current.text.includes('\r\n')?'\r\n':'\n');defaults.parseDurations(text);
    const historyId=await backup(current.text);await atomic(current.path,text);const next=await read();return {hash:next.catalog.hash,modified:patches.map(p=>p.key),historyId,path:next.path};
  }
  async function history(){const dir=await historyFolder();const files=(await fs.readdir(dir)).filter(name=>/^\d+-[a-f0-9-]{36}\.txt$/.test(name)).sort().reverse().slice(0,30);return files.map(id=>({id,time:new Date(Number(id.split('-')[0])).toISOString()}));}
  async function restore(id,expectedHash){if(!/^\d+-[a-f0-9-]{36}\.txt$/.test(id))throw Error('历史记录编号无效。');const current=await read();if(current.catalog.hash!==expectedHash)throw Error('工期TXT已变化，请重新读取。');const file=path.join(await historyFolder(),id),st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>2*1024*1024)throw Error('历史备份不是有效的本地TXT文件。');const text=await fs.readFile(file,'utf8');defaults.parseDurations(text);const historyId=await backup(current.text);await atomic(current.path,text);return {hash:(await read()).catalog.hash,historyId};}
  async function ensureDefaults(){const current=await read(),merged=defaults.mergeWorkflowDefaults(current.text);if(merged.added){await backup(current.text);await atomic(current.path,merged.text);}return {added:merged.added,...await read()};}
  return {read,useFile,importBytes,patch,history,restore,ensureDefaults};
}
module.exports={createDurationStore};
