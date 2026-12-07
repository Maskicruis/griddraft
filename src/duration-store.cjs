'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const defaults=require('./durations.cjs');
async function atomic(file,content){const temp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,content,'utf8');try{await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}}
function createDurationStore(directory,seedFile){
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
  async function importBytes(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength>2*1024*1024)throw Error('工期TXT最大2 MiB。');
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8';let text;
    try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{throw Error('请将工期TXT保存为UTF-8或UTF-16LE。');}
    defaults.parseDurations(text);await fs.mkdir(folder,{recursive:true});
    // Importing creates a managed copy; the selected source text is preserved.
    await atomic(local,text);await atomic(pointer,JSON.stringify({path:local}));selected=local;return read();
  }
  return {read,importBytes};
}
module.exports={createDurationStore};
