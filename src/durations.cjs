'use strict';
const {createHash}=require('node:crypto');
const {validDays,parseDays}=require('./time-values.cjs');
const validKey=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,100}$/;
const types=new Set(['wind','substation','collector','road','task']);
function bad(message){throw Object.assign(Error(message),{code:'DURATION_DEFAULTS'});}
const hash=text=>createHash('sha256').update(text).digest('hex');
const clean=value=>String(value??'').replace(/[\r\n]/g,' ').trim();
function parseDurations(text){
  if(typeof text!=='string'||text.length>2*1024*1024)bad('工期TXT最大2 MiB。');
  const entries=[],seen=new Set();let entry=null;
  for(const [index,raw] of text.replace(/^\uFEFF/,'').split(/\r?\n/).entries()){
    const line=raw.trim();if(!line||line.startsWith('#')||line.startsWith(';'))continue;
    const heading=/^\[([^\]]+)\]$/.exec(line);
    if(heading){
      const key=heading[1];if(!validKey.test(key)||seen.has(key))bad('第'+(index+1)+'行：条目编号无效或重复。');
      seen.add(key);entry={key,fields:{},line:index+1};entries.push(entry);continue;
    }
    const field=/^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if(!entry||!field)bad('第'+(index+1)+'行：使用 [条目编号] 和 名称=值 格式。');
    const name=field[1].trim();if(!['名称','工期','来源','工程','性质','引用','位置说明'].includes(name)||Object.hasOwn(entry.fields,name))bad('第'+(index+1)+'行：字段不支持或重复。');
    if(field[2].length>1000)bad('第'+(index+1)+'行：内容过长。');entry.fields[name]=field[2].trim();
  }
  if(entries.length>1500)bad('工期TXT最多1500个条目。');
  const records=entries.map(({key,fields:f,line})=>{
    const raw=f['工期']??'待填写';let days=null;
    if(!['','待填写','待填','?'].includes(raw)){
      days=parseDays(raw);if(!validDays(days))bad('第'+line+'行 '+key+'：工期须为0至100000整数或0.5工日的倍数，或“待填写”。');
    }
    const reference=key.startsWith('REF');
    const scope=f['工程']||(types.has(key.split('.')[0])?key.split('.')[0]:'task');
    if(!types.has(scope))bad(key+'：工程须为wind/substation/collector/road/task。');
    if(f['引用']&&!validKey.test(f['引用']))bad(key+'：引用编号无效。');
    return {key,label:f['名称']||key,days,source:f['来源']||'用户工期TXT',scope,role:f['性质']||(reference?'参考工序':'模板'),
      reference,ref:f['引用']||null,context:f['位置说明']||'',line};
  });
  const byKey=new Map(records.map(r=>[r.key,r]));
  for(const record of records)if(record.ref){
    const ref=byKey.get(record.ref);
    if(!ref||!ref.reference||ref.ref||ref.days===null||/汇总/.test(ref.role))bad(record.key+'：引用须指向工期有效的明细参考条目，不能引用汇总或其他绑定条目。');
    if(record.scope!==ref.scope)bad(record.key+'：引用的工程范围不一致，请分别核对各工程的工期来源。');
    if(record.days!==null&&record.days!==ref.days)bad(record.key+'：填写工期与引用工期冲突；直接修改工期时请清空“引用”。');
  }
  return {version:1,kind:'duration-defaults',hash:hash(text),records};
}
function resolve(catalog,key){
  const record=catalog.records.find(r=>r.key===key);if(!record||record.reference)return null;
  const ref=record.ref?catalog.records.find(r=>r.key===record.ref):null;
  const value=ref||record;if(value.days===null)return null;
  return {key:record.key,days:value.days,label:record.label,source:value.source,referenceKey:ref?.key??null,scope:record.scope,catalogHash:catalog.hash};
}
function basis(value){return {key:value.key,days:value.days,source:value.source,referenceKey:value.referenceKey,catalogHash:value.catalogHash,mode:'default'};}
function normalizeBasis(value){
  if(!value||!validKey.test(value.key)||!validDays(value.days)||!['default','manual'].includes(value.mode)||typeof value.source!=='string'||value.source.length>1000||!/^[a-f0-9]{64}$/.test(value.catalogHash))bad('工期来源记录无效。');
  if(value.referenceKey!==null&&value.referenceKey!==undefined&&!validKey.test(value.referenceKey))bad('工期引用编号无效。');
  return {key:value.key,days:value.days,source:value.source,referenceKey:value.referenceKey??null,catalogHash:value.catalogHash,mode:value.mode};
}
function applyTemplateDefaults(templates,catalog){
  const result=structuredClone(templates);
  for(const [type,template] of Object.entries(result))for(const step of template.steps){
    if(step.estimated===false&&!step.durationBasis)continue;
    if(step.durationBasis?.mode==='manual')continue;
    const value=resolve(catalog,type+'.'+step.id);
    if(value){step.duration=value.days;step.estimated=false;step.durationBasis=basis(value);}
  }
  return result;
}
function applyGraphDefaults(input,catalog){
  const engine=require('./engine.cjs'),graph=engine.normalize(input),used=[],skipped=[],unfilled=[];
  const nodes=graph.nodes.map(node=>{
    if(node.kind==='milestone')return node;
    const scoped=node.unitType&&node.unit?node.unitType+'.'+node.id.slice(node.unit.length+1):null;
    const value=resolve(catalog,node.id)||(scoped?resolve(catalog,scoped):null);
    if(!value){if(node.estimated)unfilled.push(node.id);return node;}
    if(node.estimated!==true&&(!node.durationBasis||node.durationBasis.mode==='manual')){skipped.push(node.id);return node;}
    used.push(node.id);return {...node,duration:value.days,estimated:false,durationBasis:basis(value)};
  });
  return {graph:engine.normalize({...graph,nodes}),used,skipped,unfilled};
}
function serialize(records,comment='通用模板，未提供的工期保留待填写。'){
  return '# GridDraft 工期默认值 V1\n# '+comment+'\n# 修改“工期”后保存UTF-8文本，在软件中点“重新读取工期TXT”。\n# REF编号仅用于定位参考条目，不是原计划软件工作编号。\n# 汇总参考不能累计为施工工期；参考条目不会自动生成网络关系。\n# 工期为逻辑工日，工作日历另行核对。\n\n'+records.map(r=>
    '['+r.key+']\n名称 = '+clean(r.label)+'\n工程 = '+r.scope+'\n工期 = '+(r.days===null?'待填写':r.days)+'\n性质 = '+clean(r.role)+'\n来源 = '+clean(r.source)+(r.ref?'\n引用 = '+r.ref:'')+(r.context?'\n位置说明 = '+clean(r.context):'')+'\n').join('\n');
}
function blankDurationText(){
  return serialize(require('./workflow-defaults.cjs').records(),'默认值依据全流程工序分解表；原表“/”及空白保留待填写。工期支持0.5天。');
}
function mergeWorkflowDefaults(text){const current=parseDurations(text),known=new Set(current.records.map(r=>r.key)),added=require('./workflow-defaults.cjs').records().filter(r=>!known.has(r.key));return {text:added.length?text+'\n'+serialize(added,'新增全流程表默认工序；原有条目保留。'):text,added:added.length};}
function catalogTextFromExcel(book,fileHash){
  const {mappingFor}=require('./excel.cjs');const records=[];
  for(const [sheetIndex,sheet] of book.sheets.entries()){
    const map=mappingFor(sheet.headers);if(map.name<0||map.duration<0)continue;let context='';
    for(const row of sheet.rows){
      const label=clean(row.cells[map.name]),raw=row.cells[map.duration];if(!label)continue;
      const value=parseDays(raw),days=validDays(value)?value:null;
      const before=map.before>=0?row.cells[map.before]:null,after=map.after>=0?row.cells[map.after]:null;
      const summary=!clean(before)&&!clean(after);if(summary)context=label;
      records.push({key:'REF.S'+(sheetIndex+1)+'.R'+String(row.row).padStart(4,'0'),label,scope:'substation',days,role:summary?'汇总候选（不可直接计算）':'工序候选',
        source:book.name+' / '+sheet.name+'!'+String.fromCharCode(65+map.duration)+row.row+' / SHA256 '+fileHash,
        context:'最近汇总候选：'+context+'；来源行仅用于定位，不是工作编号'});
    }
  }
  if(!records.length)bad('参考表中未找到工序名称与工期列。');
  return blankDurationText()+'\n'+serialize(records,'以下为升压站参考表原值；保留所有记录，不推测编号或依赖映射。');
}
module.exports={parseDurations,resolve,normalizeBasis,applyTemplateDefaults,applyGraphDefaults,serialize,blankDurationText,mergeWorkflowDefaults,catalogTextFromExcel};
