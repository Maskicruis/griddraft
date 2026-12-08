'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const excel=require('./excel.cjs'),engine=require('./engine.cjs'),project=require('./project.cjs'),durations=require('./durations.cjs');
function text(bytes){try{return new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');}catch{throw Error('请使用UTF-8或UTF-16LE文本。');}}
function createMaterialManager({home,durationStore,chooseFile,cacheFile,writeCache}){
  let book=null,sheetName=null,mapping=null;const tokens=new Map();
  function setBook(value){book=value;sheetName=book.sheets[0]?.name;mapping=book.sheets[0]?excel.mappingFor(book.sheets[0].headers):null;}
  function setAnalysis(sheet,map){if(book?.sheets.some(s=>s.name===sheet.name)){sheetName=sheet.name;mapping=map;}}
  async function current(){if(!book)try{setBook(JSON.parse(await fs.readFile(cacheFile,'utf8')));}catch{throw Error('请先导入Excel资料。');}return book;}
  function analyze(){const sheet=book.sheets.find(s=>s.name===sheetName);if(!sheet)throw Error('工作表不存在。');return excel.analyzeExcel(sheet,mapping,book.name);}
  async function inspect({sheet,offset=0,limit=25}={}){
    await current();const chosen=book.sheets.find(s=>s.name===(sheet??sheetName));if(!chosen)throw Error('工作表不存在。');
    const result=excel.analyzeExcel(chosen,chosen.name===sheetName?mapping:excel.mappingFor(chosen.headers),book.name),start=Math.max(0,offset),size=Math.max(1,Math.min(60,limit));
    return {file:book.name,sheets:book.sheets.map(s=>({name:s.name,rows:s.rows.length,headers:s.headers})),selected:sheetName,mapping,
      total:chosen.rows.length,next:start+size<chosen.rows.length?start+size:null,records:chosen.rows.slice(start,start+size),canGenerate:Boolean(result.graph),issueCount:result.issues.length,issues:result.issues.slice(start,start+size)};
  }
  async function configure({sheet,mapping:chosen}){
    await current();const target=book.sheets.find(s=>s.name===sheet);if(!target||!chosen||typeof chosen!=='object')throw Error('字段映射无效。');
    const next=excel.mappingFor(target.headers);
    for(const [key,value] of Object.entries(chosen)){
      if(!Object.hasOwn(next,key))throw Error('映射字段不支持：'+key);
      if(value===null||value===''){next[key]=-1;continue;}
      if(Number.isInteger(value)&&value>=0&&value<target.headers.length){next[key]=value;continue;}
      const matches=target.headers.map((h,i)=>h===value?i:-1).filter(i=>i>=0);if(matches.length!==1)throw Error('列名不存在或重复，请使用从0起的列索引：'+value);next[key]=matches[0];
    }
    sheetName=sheet;mapping=next;return inspect();
  }
  async function load(type,fileId){
    const max=type==='graph'?32*1024*1024:type==='excel'?16*1024*1024:2*1024*1024;
    let input;if(fileId)input=await home.readFile(fileId,max);else{const file=await chooseFile(type);if(!file)return null;if((await fs.stat(file)).size>max)throw Error('导入文件超过大小限制。');input={bytes:await fs.readFile(file),name:path.basename(file),path:file};}
    if(type==='excel'){setBook(await excel.readExcel(input.bytes,input.name));await writeCache(book);return inspect();}
    if(type==='duration'){const info=await durationStore.importBytes(input.bytes);return {file:input.name,hash:info.catalog.hash,records:info.catalog.records.length,references:info.catalog.records.filter(r=>r.reference).length};}
    if(type==='constraints')return {config:JSON.parse(text(input.bytes)),name:input.name};
    if(type==='project'){
      const brief=project.parseProject(text(input.bytes)),catalog=(await durationStore.read()).catalog;
      return {...project.generateProject({...brief,templates:durations.applyTemplateDefaults(brief.templates||project.templates(brief),catalog)}),name:input.name};
    }
    const graph=engine.normalize(JSON.parse(text(input.bytes))),token=randomUUID();tokens.set(token,{file:input.path,graph});if(tokens.size>20)tokens.delete(tokens.keys().next().value);
    return {graph,token,name:input.name};
  }
  function adopt(token){const value=tokens.get(token);if(!value)throw Error('打开文件记录已过期，请重新选择。');return value;}
  return {setBook,setAnalysis,inspect,configure,load,adopt,async generate(){await current();const result=analyze();if(!result.graph)throw Error('Excel尚有'+result.issues.length+'项待核对：'+result.issues.slice(0,3).map(i=>i.message).join('；'));return result.graph;}};
}
module.exports={createMaterialManager};
