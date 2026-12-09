'use strict';
const engine=require('./engine.cjs');
const columns=['序号','标记','工作名称','工期(工日)','前置工作','计划开始','计划完成'];
function exportOptions(input={}){
 const title=String(input.title??'工程进度计划').trim();if(!title||title.length>120)throw Error('请填写1至120字的计划名称。');
  const mode=input.mode??'plan';if(!['plan','checklist'].includes(mode))throw Error('请选择进度计划或工序清单。');
  if(mode==='checklist')return {title,mode,calendar:'continuous',includeSummary:input.includeSummary!==false};
 const startDate=input.startDate;if(typeof startDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(startDate))throw Error('请填写开工日期。');
 const base=new Date(startDate+'T08:00:00Z');if(!Number.isFinite(+base)||base.toISOString().slice(0,10)!==startDate||base.getUTCFullYear()<1900)throw Error('开工日期无效。');
 const calendar=input.calendar??'continuous';if(!['continuous','weekdays'].includes(calendar))throw Error('请选择连续工日或周一至周五。');
 if(calendar==='weekdays'&&[0,6].includes(base.getUTCDay()))throw Error('五天制的开工日期须为周一至周五。');
 return {title,mode,startDate,calendar,includeSummary:input.includeSummary!==false};
}
function clock(options){
 const base=new Date(options.startDate+'T08:00:00Z'),weekday=(base.getUTCDay()+6)%7;
 function at(offset,finish=false,duration=0){
  let days=Math.floor(offset),fraction=offset-days;if(finish&&duration>0&&fraction===0){days--;fraction=1;}
  const calendarDays=options.calendar==='continuous'?days:Math.floor((weekday+days)/5)*7+(weekday+days)%5-weekday;
  const value=new Date(+base+calendarDays*86400000+fraction*8*3600000);if(!Number.isFinite(+value)||value.getUTCFullYear()>9999)throw Error('导出日期超出Excel范围，请检查项目工期。');return value;
 }return at;
}
function scheduleRows(input,options){
 const graph=engine.normalize(input),analysis=options.mode==='checklist'?{duration:null,nodes:graph.nodes.map(n=>({id:n.id,es:null,ef:null,tf:null}))}:engine.cpm(graph),times=new Map(analysis.nodes.map(n=>[n.id,n])),rows=[];
 const title=options.title;let prefix='EXPORT.';while(graph.nodes.some(n=>n.id.startsWith(prefix)))prefix='_'+prefix;const projectId=prefix+'PROJECT';
 function add(id,label,start,end,duration,kind,parent,node){rows.push({id,label,start,end,duration,kind,parent,node,critical:options.mode==='checklist'?false:node?times.get(node.id).tf===0:true});}
 if(options.includeSummary)add(projectId,title,options.mode==='checklist'?null:0,analysis.duration,analysis.duration,'summary',null);
 const units=[...new Set(graph.nodes.map(n=>n.unit).filter(Boolean))];
 const byTime=(a,b)=>times.get(a.id).es-times.get(b.id).es||times.get(a.id).ef-times.get(b.id).ef||a.id.localeCompare(b.id,'zh-CN',{numeric:true});
 const top=graph.nodes.filter(n=>!n.unit).sort(byTime);
 const task=(n,parent)=>{const t=times.get(n.id);add(n.id,n.label,t.es,t.ef,n.duration??(n.kind==='milestone'?0:null),n.kind==='milestone'?'milestone':'task',parent,n);};
 const first=n=>options.mode==='checklist'?!graph.edges.some(e=>e.to===n.id):times.get(n.id).es===0;
 for(const n of top.filter(first))task(n,options.includeSummary?projectId:null);
 for(const unit of units){
  const nodes=graph.nodes.filter(n=>n.unit===unit).sort(byTime),start=options.mode==='checklist'?null:Math.min(...nodes.map(n=>times.get(n.id).es)),end=options.mode==='checklist'?null:Math.max(...nodes.map(n=>times.get(n.id).ef)),parent=prefix+'U'+units.indexOf(unit);
  if(options.includeSummary){add(parent,unit+' '+({wind:'风力发电机组工程',road:'场内交通工程',collector:'集电线路工程',substation:'升压站工程'}[nodes[0].unitType]??'单位工程'),start,end,options.mode==='checklist'?null:end-start,'summary',projectId);rows.at(-1).critical=nodes.some(n=>times.get(n.id).tf===0);}
  for(const node of nodes)task(node,options.includeSummary?parent:null);
 }
 for(const n of top.filter(n=>!first(n)))task(n,options.includeSummary?projectId:null);
 rows.forEach((r,i)=>r.sequence=i+1);const sequence=new Map(rows.map(r=>[r.id,r.sequence]));
 for(const row of rows)row.before=row.node?graph.edges.filter(e=>e.to===row.node.id).map(e=>sequence.get(e.from)+(e.lag?'FS+'+e.lag+'工日':'')).join(', '):'';
 return {graph,analysis,rows,sequence};
}
async function createScheduleWorkbook(input,rawOptions){
 const options=exportOptions(rawOptions),{graph,analysis,rows,sequence}=scheduleRows(input,options),at=options.mode==='checklist'?()=>null:clock(options);
 const Excel=require('exceljs'),book=new Excel.Workbook();book.creator='GridDraft';book.title=options.title;book.subject='工程进度计划';book.calcProperties={calcMode:'autoNoTable',iterate:true,iterateCount:100,iterateDelta:.001};
 const sheet=book.addWorksheet('进度计划',{views:[{state:'frozen',xSplit:3,ySplit:2,showGridLines:false}],pageSetup:{paperSize:8,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.25,right:.25,top:.25,bottom:.25,header:.1,footer:.1},printTitlesRow:'1:2'}});
 sheet.columns=[{width:8},{width:7},{width:52},{width:14},{width:23},{width:23},{width:23}];sheet.mergeCells('A1:G1');sheet.getCell('A1').value=options.title+(options.mode==='checklist'?'（工序清单，未计算日期）':'');sheet.getCell('A1').font={name:'宋体',size:18,bold:true};sheet.getCell('A1').alignment={horizontal:'center',vertical:'middle',wrapText:true};sheet.getRow(1).height=Math.max(32,Math.ceil([...String(sheet.getCell('A1').value)].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)/80)*28);
 sheet.getRow(2).values=columns;sheet.getRow(2).height=24;
 const meta=book.addWorksheet('_GridDraft映射',{state:'hidden'});meta.getCell('A1').value='griddraft-schedule-v1';meta.getCell('B1').value=sheet.id;meta.getRow(2).values=['序号','原工作编号','行类型','父序号','工期来源键','工期来源','工期状态','单位工程编号','工程类别'];
 for(const row of rows){
  // A zero-duration event after work uses the finishing side of a workday
  // boundary; the next task uses its starting side (after any nonworking days).
  const completionEvent=row.duration===0&&row.start>0&&row.node&&graph.edges.some(e=>e.to===row.id);
  const out=sheet.addRow([row.sequence,row.critical?'*':null,row.label,row.duration,row.before||null,at(row.start,completionEvent,completionEvent?1:0),at(row.end,true,completionEvent?1:row.duration)]);
  out.height=Math.max(22,Math.ceil([...row.label].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)/44)*16+5);
  const depth=options.includeSummary?(row.node?.unit?2:row.parent?1:0):0;
  for(let c=1;c<=7;c++){const cell=out.getCell(c);cell.font={name:'宋体',size:11,bold:row.kind==='summary',...(c===2&&row.critical?{color:{argb:'FFC8102E'}}:{})};cell.alignment={horizontal:c===3?'left':'center',vertical:'middle',wrapText:true,...(c===3?{indent:depth}:{})};cell.border={top:{style:'thin',color:{argb:'FFBAC5CE'}},bottom:{style:'thin',color:{argb:'FFBAC5CE'}},left:{style:'thin',color:{argb:'FFBAC5CE'}},right:{style:'thin',color:{argb:'FFBAC5CE'}}};if(row.kind==='summary')cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF2F4F6'}};}
  out.getCell(4).numFmt=Number.isInteger(row.duration)?'0':'0.0';const fractional=!Number.isInteger(row.start)||!Number.isInteger(row.end)||!Number.isInteger(row.duration);
  if(!fractional&&options.mode!=='checklist')for(const c of [6,7]){const value=out.getCell(c).value;out.getCell(c).value=new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth(),value.getUTCDate()));}
  for(const c of [6,7])out.getCell(c).numFmt=fractional?'yyyy-mm-dd hh:mm':'yyyy-mm-dd';
  const basis=row.node?.durationBasis;meta.addRow([row.sequence,row.node?.id??row.id,row.kind,row.parent?sequence.get(row.parent):null,basis?.key??'',basis?.source??'',row.node?.estimated?'待确认/占位':basis?.mode==='manual'?'项目调整':'已录入',row.node?.unit??'',row.node?.unitType??'']);
 }
 sheet.getRow(2).eachCell(cell=>{cell.font={name:'宋体',size:11,bold:true};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF2F2F2'}};cell.alignment={horizontal:'center',vertical:'middle'};});
 sheet.autoFilter={from:'A2',to:'G'+(rows.length+2)};sheet.pageSetup.printArea='A1:G'+(rows.length+2);
 const notes=book.addWorksheet('导出说明',{views:[{showGridLines:false}]});notes.columns=[{width:24},{width:100}];
 const details=[['计划名称',options.title],['导出方式',options.mode==='checklist'?'工序清单，未计算日期和总工期':'逻辑进度计划'],['计算起点',options.startDate??'未计算'],['工作日历',options.calendar==='continuous'?'连续工日（每周7天）':'周一至周五（未配置法定节假日）'],['小数工期','支持0.5天；日期按每日08:00–16:00的8小时工日映射，整工日完成日期含末日。'],['工期来源','当前网络的逻辑CPM计算；不含未导出的资源限额排程。'],['计算工期（工日）',analysis.duration??'待填写后计算'],['占位工序数',graph.nodes.filter(n=>n.estimated).length],['汇总口径','汇总工期为最早开始到最晚完成的跨度，不累加子工序工期。'],['编号口径','序号为本次导出编号，前置工作对应此序号；内部工作编号保留在映射表。'],['修改方式','导出当前数据快照。修改逻辑和工期后请在GridDraft重算并重新导出。']];
 for(const values of details){const row=notes.addRow(values);row.height=32;row.eachCell(c=>{c.font={name:'宋体',size:11};c.alignment={vertical:'middle',wrapText:true};});}
 const zip=await require('jszip').loadAsync(await book.xlsx.writeBuffer()),xml=await zip.file('xl/workbook.xml').async('string');
 zip.file('xl/workbook.xml',xml.replace(/<calcPr\b[^>]*\/>/,'<calcPr calcId="171027" calcMode="autoNoTable" iterate="1" iterateCount="100" iterateDelta="0.001"/>'));
 const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});return {bytes,options,rows:rows.length,days:analysis.duration};
}
module.exports={exportOptions,clock,scheduleRows,createScheduleWorkbook,columns};
