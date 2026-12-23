#!/usr/bin/env node
'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const engine=require('../src/engine.cjs');
const {buildNetwork,renderNetwork}=require('../src/aoa.cjs');
const {auditNetwork}=require('../src/network-audit.cjs');
const durationDefaults=require('../src/durations.cjs');
const {comparePlans}=require('../src/planner.cjs');
const {parseProject,generateProject,unitGraph}=require('../src/project.cjs');
const {buildSummary,renderSummary}=require('../src/summary.cjs');
const {readExcel,analyzeExcel,mappingFor}=require('../src/excel.cjs');
const version=require('../package.json').version;
const MAX=32*1024*1024;
const help=`GridDraft ${version}
  griddraft validate <input.json | ->
  griddraft layout <input.json | -> [--direction RIGHT|DOWN|LEFT|UP] [--out file]
  griddraft render <input.json | -> [--critical] [--out file.svg]
  griddraft cpm <input.json | -> [--out file]
  griddraft audit <input.json | -> [--out file]
  griddraft plan <input.json | -> --constraints resources.json [--out comparison.json]
  griddraft durations <defaults.txt> [--graph input.json] [--out file.json]
  griddraft duration-catalog <substation.xlsx> --out defaults.txt
  griddraft export-xlsx <input.json | -> [--mode plan|checklist] [--start YYYY-MM-DD] [--calendar continuous|weekdays] [--title name] --out plan.xlsx
  griddraft edit <input.json | -> --patch operations.json [--out file]
  griddraft network <input.json | -> [--format svg|json|html] [--view time|logic] [--unit WT01 | --fold] [--out file]
  griddraft summary <input.json | -> [--format svg|json|html] [--relations] [--out file]
  griddraft import <plan.xlsx> [--sheet name] [--format report|graph] [--out file]
  griddraft project <description.txt|table.csv|brief.json|-> [--defaults defaults.txt] [--format graph|brief|svg|html] [--view time|logic] [--out file]
  griddraft batch <directory> --out <directory> [--format svg|layout|cpm|network] [--view time|logic] [--critical]

JSON and SVG data go to stdout when --out is omitted. Errors are JSON on stderr.
Exit codes: 0 success, 1 operation failed, 2 usage error, 3 batch completed with failures.
Use '-' to read JSON from stdin.
`;

const usage=message=>Object.assign(new Error(message),{code:'USAGE'});
function parse(args,allowed){
  const flags={},pos=[];
  for(let i=0;i<args.length;i++){
    const a=args[i];
    if(!a.startsWith('--')){pos.push(a);continue;}
    if(!allowed.includes(a)||Object.hasOwn(flags,a))throw usage('不支持或重复的选项 '+a);
    if(['--critical','--fold','--relations'].includes(a)){flags[a]=true;continue;}
    if(!args[i+1]||args[i+1].startsWith('--'))throw usage(a+' 需要参数。');
    flags[a]=args[++i];
  }
  if(pos.length!==1)throw usage('需要一个输入文件或目录。');
  return {input:pos[0],flags};
}
function json(value){return JSON.stringify(value,null,2)+'\n';}
function status(error){return {code:error.code||'FAILED',message:error.message};}
async function read(input,format='json'){
  let raw;
  if(input==='-'){
    const chunks=[];let bytes=0;
    for await(const piece of process.stdin){
      bytes+=piece.length;
      if(bytes>MAX)throw new engine.GraphError('INPUT_TOO_LARGE','输入超过 32 MiB。');
      chunks.push(piece);
    }
    raw=Buffer.concat(chunks).toString('utf8');
  }else{
    const st=await fs.stat(input);
    if(!st.isFile())throw new engine.GraphError('NOT_FILE','输入须为普通文件。');
    if(st.size>MAX)throw new engine.GraphError('INPUT_TOO_LARGE','输入超过 32 MiB。');
    raw=await fs.readFile(input,'utf8');
  }
  if(format==='text')return raw;
  try{return JSON.parse(raw.replace(/^\uFEFF/,''));}
  catch(e){throw new engine.GraphError('INVALID_JSON',e.message);}
}
async function write(out,contents){
  if(!out||out==='-'){process.stdout.write(contents);return;}
  const temporary=out+'.'+randomUUID()+'.tmp';
  await fs.writeFile(temporary,contents,{encoding:'utf8',flag:'wx'});
  try{await fs.rename(temporary,out);}
  finally{await fs.rm(temporary,{force:true});}
}
async function batch(input,flags){
  if(!flags['--out']||flags['--out']==='-'||input==='-')throw usage('batch 需要输入和输出目录。');
  const format=flags['--format']||'svg';
  if(!['svg','layout','cpm','network'].includes(format)||flags['--critical']&&format!=='svg'||
    flags['--view']&&format!=='network')throw usage('批处理格式或选项无效。');
  if(flags['--view']&&!['time','logic'].includes(flags['--view']))throw usage('视图须为 time 或 logic。');
  const entries=await fs.readdir(input,{withFileTypes:true});
  const files=entries.filter(e=>e.isFile()&&/\.json$/i.test(e.name)).map(e=>e.name).sort();
  await fs.mkdir(flags['--out'],{recursive:true});
  const a=await fs.realpath(input), b=await fs.realpath(flags['--out']);
  if((process.platform==='win32'?a.toLowerCase():a)===(process.platform==='win32'?b.toLowerCase():b))
    throw usage('批处理的输入、输出目录必须不同。');
  const items=[], outputs=new Set();
  for(const file of files){
    const name=file.replace(/\.json$/i,format==='svg'?'.svg':format==='network'?'.network.svg':'.'+format+'.json');
    try{
      const key=process.platform==='win32'?name.toLowerCase():name;
      if(outputs.has(key))throw new engine.GraphError('OUTPUT_COLLISION','批次内输出文件名冲突。');
      outputs.add(key);
      const input=await read(path.join(a,file));
      const graph=Array.isArray(input.units)&&!input.nodes?generateProject(input).graph:input;
      const content=format==='network'?renderNetwork(buildNetwork(graph,{allowDraft:flags['--view']==='logic'}),{view:flags['--view']}):
        format==='svg'?(await engine.render(graph,{critical:flags['--critical']})).svg:
          json(format==='layout'?await engine.layout(graph):engine.cpm(graph));
      await write(path.join(b,name),content);
      items.push({input:file,ok:true,output:name});
    }catch(error){items.push({input:file,ok:false,error:status(error)});}
  }
  const failures=items.filter(v=>!v.ok).length;
  process.stdout.write(json({version:1, processed:items.length, failures,items}));
  return failures?3:0;
}
async function main(args){
  const command=args.shift();
  if(!command||command==='--help'||command==='help'){process.stdout.write(help);return 0;}
  if(command==='--version'){process.stdout.write(version+'\n');return 0;}
  const choices={validate:[],layout:['--direction','--out'],render:['--critical','--out'],
    cpm:['--out'],audit:['--out'],plan:['--constraints','--out'],durations:['--graph','--out'],'duration-catalog':['--out'],'export-xlsx':['--mode','--start','--calendar','--title','--out'],edit:['--patch','--out'],import:['--sheet','--format','--out'],summary:['--format','--relations','--out'],network:['--format','--view','--unit','--fold','--out'],project:['--defaults','--format','--view','--out'],batch:['--out','--format','--critical','--view']};
  if(!Object.hasOwn(choices,command))throw usage('未知命令 '+command);
  const {input,flags}=parse(args,choices[command]);
  if(command==='batch')return batch(input,flags);
  if(command==='duration-catalog'){
    if(input==='-'||!flags['--out']||flags['--out']==='-')throw usage('参考工期导出需要本地升压站.xlsx和 --out defaults.txt。');
    if((await fs.stat(input)).size>16*1024*1024)throw Error('Excel文件超过16 MiB。');
    const bytes=await fs.readFile(input);const book=await readExcel(bytes,path.basename(input));
    const text=durationDefaults.catalogTextFromExcel(book,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
    durationDefaults.parseDurations(text);await write(flags['--out'],text);return 0;
  }
  if(command==='durations'){
    const catalog=durationDefaults.parseDurations(await read(input,'text'));
    const result=flags['--graph']?durationDefaults.applyGraphDefaults(await read(flags['--graph']),catalog):catalog;
    await write(flags['--out'],json(result));return 0;
  }
  if(command==='import'){
    const format=flags['--format']||'report';
    if(input==='-'||!['report','graph'].includes(format))throw usage('import需要 .xlsx 文件，格式须为 report 或 graph。');
    if((await fs.stat(input)).size>16*1024*1024)throw Error('Excel文件超过16 MiB。');
    const book=await readExcel(await fs.readFile(input),path.basename(input));
    const sheet=flags['--sheet']?book.sheets.find(sheet=>sheet.name===flags['--sheet']):book.sheets[0];
    if(!sheet)throw Error('没有找到所选工作表。');
    const result=analyzeExcel(sheet,mappingFor(sheet.headers),book.name);
    if(format==='graph'&&!result.graph)throw Object.assign(Error('Excel资料已读取，'+result.issues.length+'项待核对；请先使用 --format report 查看详情。'),{code:'EXCEL_VALIDATION'});
    await write(flags['--out'],json(format==='graph'?result.graph:result));return 0;
  }
  if(command==='project'){
    const format=flags['--format']||'graph';
    const view=flags['--view']||'logic';
    if(!['graph','brief','svg','html'].includes(format)||!['time','logic'].includes(view))throw usage('项目输出格式须为 graph、brief、html 或 svg。');
    let brief=parseProject(await read(input,'text'));
    if(flags['--defaults']){
      const catalog=durationDefaults.parseDurations(await read(flags['--defaults'],'text'));
      const project=require('../src/project.cjs');brief={...brief,templates:durationDefaults.applyTemplateDefaults(brief.templates||project.templates(brief),catalog)};
    }
    const generated=generateProject(brief);
    await write(flags['--out'],format==='html'?await present(generated.graph,flags['--view']||'summary'):
      format==='svg'?renderNetwork(buildNetwork(generated.graph,{allowDraft:flags['--view']==='logic'}),{view})+'\n':
      json(format==='brief'?generated.graph.project:generated.graph));
    return 0;
  }
  const graph=await read(input);
  if(command==='export-xlsx'){
    if(!flags['--out']||flags['--out']==='-')throw usage('Excel导出需要 --out file.xlsx。');
    const result=await require('../src/schedule-export.cjs').createScheduleWorkbook(graph,{mode:flags['--mode'],title:flags['--title']||graph.project?.name||graph.title,startDate:flags['--start'],calendar:flags['--calendar']});await write(flags['--out'],result.bytes);return 0;
  }
  let result;
  if(command==='plan'){
    if(!flags['--constraints']&&!graph.planning?.config)throw usage('plan需要 --constraints resources.json，或源图已保存planning.config。');
    result=comparePlans(graph,flags['--constraints']?await read(flags['--constraints']):graph.planning.config);
  }else if(command==='validate'){
    const g=engine.normalize(graph);
    result={ok:true,version:g.version,nodes:g.nodes.length,edges:g.edges.length};
  }else if(command==='layout')result=await engine.layout(graph,{direction:flags['--direction']});
  else if(command==='render')result=(await engine.render(graph,{critical:flags['--critical']})).svg;
  else if(command==='cpm')result=engine.cpm(graph);
  else if(command==='audit')result=auditNetwork(graph);
  else if(command==='summary'){
    const format=flags['--format']||'svg';
    if(!['svg','json','html'].includes(format))throw usage('汇总格式须为 svg、html 或 json。');
    if(flags['--relations']&&format!=='svg')throw usage('--relations 仅用于跨专业衔接 SVG。');
    if(format==='html')result=await present(graph,'summary');
    else{
      const summary=buildSummary(graph,{allowDraft:true});
      result=format==='json'?summary:await renderSummary(summary,{relations:flags['--relations']});
    }
  }
  else if(command==='network'){
    const format=flags['--format']||'svg';
    if(!['svg','json','html'].includes(format)||flags['--view']&&!['time','logic'].includes(flags['--view']))
      throw usage('网络图格式须为 svg、html 或 json，视图须为 time 或 logic。');
    if(flags['--fold']&&(format!=='svg'||flags['--unit']))throw usage('--fold 仅用于全项目 SVG。HTML 可在图中切换，事件 JSON 保留完整编号。');
    const visible=flags['--unit']?unitGraph(graph,flags['--unit']):graph;
    if(format==='html')result=await present(visible,flags['--view']||'logic',flags['--unit']);
    else{
      const source=buildNetwork(visible,{allowDraft:flags['--view']==='logic'});
      const network=flags['--fold']?require('../src/face-view.cjs').makeFaceNetwork(visible,buildSummary(visible,{allowDraft:true}))??source:source;
      result=format==='json'?network:renderNetwork(network,{view:flags['--view'],unit:flags['--unit']});
    }
  }
  else {
    if(!flags['--patch']||flags['--patch']==='-')throw usage('edit 需要 --patch operations.json。');
    result=engine.edit(graph,await read(flags['--patch']));
  }
  await write(flags['--out'],typeof result==='string'?(result.endsWith('\n')?result:result+'\n'):json(result));
  return command==='audit'&&(result.status==='issues-found'||result.drawing?.ok===false)?1:0;
}

async function present(graph,networkView,unit){
  const {createPresentation,presentationHtml}=require('../src/presentation.cjs');
  return presentationHtml(await createPresentation(graph,{networkView,unit}));
}

main(process.argv.slice(2)).then(code=>{process.exitCode=code;}).catch(error=>{
  process.stderr.write(json({ok:false,error:status(error)}));
  process.exitCode=error.code==='USAGE'?2:1;
});
