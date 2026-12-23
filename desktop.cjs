'use strict';

const {app,BrowserWindow,dialog,ipcMain,safeStorage,shell}=require('electron');
const fs=require('node:fs/promises');
const {realpathSync}=require('node:fs');
const path=require('node:path');
const {fileURLToPath}=require('node:url');
const {Worker}=require('node:worker_threads');
const {randomUUID}=require('node:crypto');
const engine=require('./src/engine.cjs');
const {createModelStore}=require('./src/settings.cjs');
const {checkUpdates,downloadUpdate,releasePage}=require('./src/update.cjs');
const demo=require('./examples/fuyu-demo.json');
const project=require('./src/project.cjs');
const page=path.join(__dirname,'ui','index.html');
const canonical=p=>{const real=realpathSync.native(p);return process.platform==='win32'?real.toLowerCase():real;};
const canonicalPage=canonical(page);
let window;

if(process.argv.includes('--isolated-test')){
  const directory=process.argv.find(arg=>arg.startsWith('--workspace='));
  if(directory)app.setPath('userData',path.resolve(directory.slice(12)));
}
function trusted(url){try{return canonical(fileURLToPath(url))===canonicalPage;}catch{return false;}}
function route(name,action){
  ipcMain.handle('grid:'+name,async(event,...args)=>{
    if(event.sender!==window?.webContents||event.senderFrame!==window.webContents.mainFrame||!trusted(event.senderFrame.url))
      return {ok:false,error:'请求来源无效。'};
    try{return {ok:true,value:await action(...args)};}
    catch(e){return {ok:false,error:e.message,code:e.code};}
  });
}
function draw(graph,options){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(path.join(__dirname,'src','worker.cjs'),{workerData:{graph,options},resourceLimits:{maxOldGenerationSizeMb:256}});
    const timer=setTimeout(()=>{
      worker.terminate();
      reject(new Error('计算超时，请缩小网络规模。'));
    },30000);
    worker.once('message',data=>data.error?reject(Object.assign(new Error(data.error),{code:data.code})):resolve(data.result));
    worker.once('error',reject);
    worker.once('exit',code=>{clearTimeout(timer);if(code)reject(new Error('排版进程提前退出。'));});
  });
}
async function write(file,value){
  const temp=file+'.'+randomUUID()+'.tmp';
  await fs.writeFile(temp,value,{flag:'wx',encoding:'utf8'});
  try{await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
}
function resourceComparison(graph,config,signal){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const worker=new Worker(path.join(__dirname,'src','planning-worker.cjs'),{workerData:{graph,config},resourceLimits:{maxOldGenerationSizeMb:256}});
    const cancel=()=>{worker.terminate();reject(Error('已停止资源比选。'));};
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>{worker.terminate();reject(Error('工作面比选超过30秒，请减少候选数量或拆分计划。'));},30000);
    worker.once('message',data=>data.error?reject(Object.assign(Error(data.error),{code:data.code})):resolve(data.result));
    worker.once('error',reject);worker.once('exit',code=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(code)reject(Error('资源排程进程提前退出。'));});
  });
}
app.whenReady().then(async()=>{
  const modelStore=createModelStore(app.getPath('userData'),safeStorage);
  const version=app.getVersion(),sourceExecutable=process.env.PORTABLE_EXECUTABLE_FILE||process.execPath;
  const explicitRoot=process.argv.find(a=>a.startsWith('--project-root='))?.slice(15);
  const projectHome=require('./src/home-manager.cjs').createHomeManager({userData:app.getPath('userData'),sourceRoot:__dirname,version,executable:sourceExecutable,
    launcher:app.isPackaged?path.join(process.resourcesPath,'project-launcher.exe'):path.join(__dirname,'build-assets/GridDraft.exe'),explicitRoot,
    isolated:process.argv.includes('--isolated-test')&&!process.argv.includes('--test-first-run'),development:!app.isPackaged});
  const initialHome=await projectHome.status();
  const durationStore=require('./src/duration-store.cjs').createDurationStore(app.getPath('userData'),path.join(initialHome.root||process.env.PORTABLE_EXECUTABLE_DIR||path.dirname(process.execPath),'工期默认值.txt'),
    {getProjectRoot:async()=> (await projectHome.status()).root});
  async function migrateDurations(root){
    const target=await require('./src/project-home.cjs').protectedPath(root,'工期默认值.txt');
    const previous=await durationStore.read().catch(()=>null),current=require('./src/durations.cjs').parseDurations(await fs.readFile(target,'utf8'));
    const shipped=require('./src/durations.cjs').parseDurations(require('./src/durations.cjs').blankDurationText()).hash===current.hash;
    if(previous&&path.resolve(previous.path)!==path.resolve(target)&&(shipped||current.records.every(r=>r.days===null&&!r.ref&&!r.reference)))await durationStore.importBytes(Buffer.from(previous.text));
    else await durationStore.useFile(target);
  }
  if(initialHome.ready){await projectHome.adoptExisting(initialHome.root);await migrateDurations(initialHome.root);}
  if(!process.argv.includes('--isolated-test')||process.argv.includes('--test-workflow-defaults'))await durationStore.ensureDefaults();
  const durationDefaults=require('./src/durations.cjs');
  const exportModule=require('./src/schedule-export.cjs'),exportSettingsFile=path.join(app.getPath('userData'),'xlsx-settings.json');
  async function exportSettings(){try{return exportModule.exportOptions(JSON.parse(await fs.readFile(exportSettingsFile,'utf8')));}catch(e){if(e.code==='ENOENT')return {};throw e;}}
  async function rememberExport(options){await write(exportSettingsFile,JSON.stringify(exportModule.exportOptions(options),null,2)+'\n');}
  route('xlsxSettings',()=>exportSettings());
  route('xlsx',async(graph,options)=>{const result=await exportModule.createScheduleWorkbook(graph,options),filename=require('./src/project-home.cjs').projectFileName(options.filename||options.title||'工程进度计划','.xlsx');
    const selected=await dialog.showSaveDialog(window,{title:'导出Excel进度计划',defaultPath:filename,filters:[{name:'Excel进度计划',extensions:['xlsx']}]});if(selected.canceled)return null;await write(selected.filePath,result.bytes);await rememberExport(options);return {path:selected.filePath,rows:result.rows,days:result.days};});
  let lastComparison=null;
  const knownDocuments=new Set();
  let runningAgent=null;
  let agentSession=null,agentConfig='',resetAgent=true;
  let availableUpdate=null;
  let downloading=false;
  let downloadedPath=null;
  const notify=(stream,event)=>{
    if(window&&!window.isDestroyed())window.webContents.send('grid:'+stream,event);
  };
  const materials=require('./src/materials.cjs').createMaterialManager({home:projectHome,durationStore,cacheFile:path.join(app.getPath('userData'),'excel-last-import.json'),
    writeCache:book=>write(path.join(app.getPath('userData'),'excel-last-import.json'),JSON.stringify(book)),
    chooseFile:async type=>{
      const extensions={graph:['json'],excel:['xlsx'],project:['txt','md','csv','tsv','json'],duration:['txt'],constraints:['json']}[type];
      const result=await dialog.showOpenDialog(window,{title:'导入 '+type,properties:['openFile'],filters:[{name:'项目资料',extensions}]});return result.canceled?null:result.filePaths[0];
    }});
  route('homeStatus',()=>projectHome.status());
  route('homeChoose',async()=>{const selected=await dialog.showOpenDialog(window,{title:'选择项目文件夹',properties:['openDirectory','createDirectory']});return selected.canceled?null:selected.filePaths[0];});
  route('homeCreate',async(root,preserve=true)=>{
    if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)===path.parse(path.resolve(root)).root)throw Error('请选择独立项目文件夹，不要选择盘符根目录。');
    const seedText=preserve?(await durationStore.read()).text:null;
    const result=await projectHome.create(root,seedText);await migrateDurations(result.root);return result;
  });
  route('homeUse',async root=>{const result=await projectHome.adoptExisting(root);await migrateDurations(result.root);return result;});
  route('homeReveal',async()=>shell.openPath(await projectHome.requireHome()));
  route('homeFiles',()=>projectHome.listFiles());
  route('homeOpenGraph',async id=>{const value=await projectHome.readFile(id),graph=engine.normalize(JSON.parse(value.bytes.toString('utf8').replace(/^\uFEFF/,'')));knownDocuments.add(path.resolve(value.path));return {graph,file:value.path};});
  route('adoptFile',token=>{const value=materials.adopt(token);knownDocuments.add(path.resolve(value.file));return value;});
  route('materialLoad',(type,id)=>{if(!['graph','excel','project','duration','constraints'].includes(type))throw Error('资料类型不支持。');return materials.load(type,id);});
  route('homeExport',async(graph,options={})=>{
    const kind=options.kind??'graph';let output;
    if(kind==='graph')output=JSON.stringify(engine.normalize(graph),null,2)+'\n';
    else if(kind==='html')output=await draw(graph,{presentation:'html',networkView:options.view,unit:options.unit});
    else if(kind==='svg')output=(await draw(graph,{networkView:['time','logic','summary'].includes(options.view)?options.view:null,critical:options.critical===true,unit:options.unit})).svg;
    else if(kind==='events')output=JSON.stringify((await draw(graph,{networkView:'time',unit:options.unit})).network,null,2)+'\n';
    else if(kind==='xlsx'){const result=await exportModule.createScheduleWorkbook(graph,options);output=result.bytes;await rememberExport(options);}
    else if(kind==='comparison'){if(!lastComparison)throw Error('请先完成工作面比选。');output=JSON.stringify(lastComparison,null,2)+'\n';}
    else if(kind==='project-info'){if(!graph.project)throw Error('当前图没有项目概况和模板。');output=JSON.stringify(graph.project,null,2)+'\n';}
    else throw Error('导出类型不支持。');
    const file=await projectHome.writeFile(kind,options.filename||({graph:'项目网络',html:'网络图演示',svg:'网络图',events:'事件数据',comparison:'工作面比选','project-info':'项目概况',xlsx:'工程进度计划'}[kind]),output);if(kind==='graph')knownDocuments.add(path.resolve(file.path));return file;
  });
  route('startupDocument',async()=>{
    const file=process.argv.find(a=>a.startsWith('--restore-document='))?.slice(19);if(!file)return null;
    if(!path.isAbsolute(file)||(await fs.stat(file)).size>32*1024*1024)throw Error('恢复项目文件无效或过大。');
    const graph=engine.normalize(JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'')));knownDocuments.add(path.resolve(file));return {graph,file};
  });
  route('rendererReady',async()=>require('./src/restart.cjs').acknowledge({root:(await projectHome.status()).root,version,args:process.argv}));
  route('modelSettings',async()=>({version:app.getVersion(),...await modelStore.settings()}));
  route('modelSave',form=>modelStore.save(form));
  route('modelTest',async form=>{
    const {runHarness}=await import('./src/harness.mjs');
    await runHarness(await modelStore.candidate(form),{question:'请回复 OK。'},{signal:AbortSignal.timeout(20000)});
    return true;
  });
  route('agentRun',async (graph,question,context)=>{
    if(runningAgent)throw Error('已有试算请求在运行。');
    if(typeof question!=='string'||!question.trim()||question.length>2500)throw Error('请填写 1 至 2500 字的施工计划问题。');
    const control=new AbortController();
    runningAgent=control;
    try{
      const credentials=await modelStore.credentials();
      const config=JSON.stringify(credentials);
      if(resetAgent||!agentSession||config!==agentConfig){
        await agentSession?.dispose();
        agentSession=null;
        const {createHarnessSession}=await import('./src/harness.mjs');
        agentSession=await createHarnessSession(credentials,{emit:event=>notify('agentEvent',event),getDurationCatalog:async()=>(await durationStore.read()).catalog,
          compareResourcePlans:async(graph,config,signal)=>{const result=await resourceComparison(graph,config,signal);lastComparison=result;notify('agentEvent',{kind:'planning-result',result});return result;},
          operations:{softwareStatus:async()=>({version,project:await projectHome.status(),model:await modelStore.settings()}),listProjectFiles:()=>projectHome.listFiles(),
            loadMaterial:(type,id)=>materials.load(type,id),inspectExcel:args=>materials.inspect(args),configureExcel:args=>materials.configure(args),generateExcel:()=>materials.generate(),
            patchDurations:(patches,hash)=>durationStore.patch(patches,hash),durationHistory:()=>durationStore.history(),restoreDurations:(id,hash)=>durationStore.restore(id,hash)}});
        agentConfig=config;resetAgent=false;
      }
      return await agentSession.run({graph,question,context},{
        signal:AbortSignal.any([control.signal,AbortSignal.timeout(90000)]),
      });
    }finally{runningAgent=null;}
  });
  route('agentStop',()=>runningAgent?.abort(new Error('已停止本次请求。')));
  route('agentReset',()=>{resetAgent=true;runningAgent?.abort(new Error('已开始新对话。'));});
  route('agentApply',(graph,id)=>{
    if(runningAgent)throw Error('请等待本轮对话结束后应用。');
    if(!agentSession||resetAgent)throw Error('请先生成网络图草稿。');
    return agentSession.apply(graph,id);
  });
  route('agentPreview',async(graph,id)=>{
    if(!agentSession||resetAgent)throw Error('请先生成网络图草稿。');
    const candidate=agentSession.preview(graph,id);
    try{return await draw(candidate,{networkView:candidate.nodes.some(n=>n.kind!=='milestone'&&n.duration===undefined)?'auto':'time'});}
    catch(error){
      if(!['CYCLE','MISSING_DURATION','EMPTY_NETWORK'].includes(error.code))throw error;
      return draw(candidate,{});
    }
  });
  route('updateCheck',async()=>{
    if(downloading)throw Error('正在下载更新。');
    availableUpdate=null;
    const {hash,url,size,...display}=await checkUpdates(app.getVersion());
    if(display.available)availableUpdate={...display,hash,url,size};
    return display;
  });
  route('updateDownload',async()=>{
    if(!availableUpdate||downloading)throw Error('请先检查可用更新。');
    const update=availableUpdate;
    downloading=true;
    try{
      const root=await projectHome.requireHome(),file=await require('./src/project-home.cjs').protectedPath(root,'更新/'+update.name);
      await fs.mkdir(path.dirname(file),{recursive:true});
      await downloadUpdate(update,file,percent=>notify('updateProgress',percent));
      downloadedPath=file;
      return true;
    }finally{downloading=false;}
  });
  route('updateInstall',async known=>{
    if(dirty)throw Error('请先保存当前计划再安装更新。');
    if(downloading||!downloadedPath||availableUpdate?.kind!=='project')throw Error('请先下载完整项目更新包。');
    downloading=true;
    try{
      const bytes=await fs.readFile(downloadedPath);if(require('./src/project-home.cjs').sha(bytes)!==availableUpdate.hash)throw Error('更新包校验失败，请重新下载。');
      if(known&&!knownDocuments.has(path.resolve(known)))throw Error('请先保存当前项目后再重启。');
      const result=await projectHome.install(bytes,info=>require('./src/restart.cjs').launchAndConfirm({...info,document:known||null}));
      setTimeout(()=>app.quit(),250);return result;
    }finally{downloading=false;}
  });
  route('updateReveal',()=>{if(downloadedPath)shell.showItemInFolder(downloadedPath);});
  route('releasePage',()=>shell.openExternal(releasePage));
  route('projectTemplates',async(options,custom)=>durationDefaults.applyTemplateDefaults(custom||project.templates(options),(await durationStore.read()).catalog));
  route('projectParse',(text,format)=>project.parseProject(text,format));
  route('projectGenerate',async brief=>project.generateProject({...brief,templates:durationDefaults.applyTemplateDefaults(brief.templates||project.templates(brief),(await durationStore.read()).catalog)}));
  route('durationInfo',()=>durationStore.read());
  route('durationImport',bytes=>durationStore.importBytes(bytes));
  route('durationApply',async graph=>durationDefaults.applyGraphDefaults(graph,(await durationStore.read()).catalog));
  route('durationOpen',async()=>{const error=await shell.openPath((await durationStore.read()).path);if(error)throw Error(error);});
  route('durationReveal',async()=>shell.showItemInFolder((await durationStore.read()).path));
  route('planningDemo',()=>({graph:require('./examples/workfaces-demo.json'),config:require('./examples/workfaces-constraints.json')}));
  route('planningRun',async(graph,config)=>{
    lastComparison=null;
    const result=await resourceComparison(graph,config);lastComparison=result;return result;
  });
  route('planningExport',async()=>{
    if(!lastComparison)throw Error('请先完成工作面比选。');
    const result=await dialog.showSaveDialog(window,{title:'导出工作面方案、边界与完整排程',defaultPath:'workface-comparison.json',filters:[{name:'工作面比选 JSON',extensions:['json']} ]});
    if(result.canceled)return false;await write(result.filePath,JSON.stringify(lastComparison,null,2)+'\n');return true;
  });
  route('excelRead',async(bytes,name)=>{
    if(!(bytes instanceof Uint8Array)||bytes.byteLength>16*1024*1024||typeof name!=='string')throw Error('Excel 导入数据无效或超过16 MiB。');
    const result=await new Promise((resolve,reject)=>{
      const worker=new Worker(path.join(__dirname,'src','excel-worker.cjs'),{workerData:{bytes,name},resourceLimits:{maxOldGenerationSizeMb:256}});
      const timer=setTimeout(()=>{worker.terminate();reject(Error('Excel 读取超时，请按单位工程拆分文件。'));},30000);
      worker.once('message',data=>data.error?reject(Error(data.error)):resolve(data.result));
      worker.once('error',error=>reject(Error('Excel 读取失败：'+error.message)));
      worker.once('exit',code=>{clearTimeout(timer);if(code)reject(Error('Excel 读取进程提前退出，请缩小文件后重试。'));});
    });
    await write(path.join(app.getPath('userData'),'excel-last-import.json'),JSON.stringify(result));
    materials.setBook(result);
    return result;
  });
  route('excelAnalyze',(sheet,mapping,name)=>{materials.setAnalysis(sheet,mapping);return require('./src/excel.cjs').analyzeExcel(sheet,mapping,name);});
  route('excelLast',async()=>{
    try{return JSON.parse(await fs.readFile(path.join(app.getPath('userData'),'excel-last-import.json'),'utf8'));}
    catch{return null;}
  });
  route('excelSave',async(source)=>{
    const checked=require('./src/excel.cjs').normalizeSource(source);
    const result=await dialog.showSaveDialog(window,{title:'保存Excel原始导入资料',defaultPath:'excel-source.json',filters:[{name:'Excel导入资料 JSON',extensions:['json']}]});
    if(result.canceled)return false;
    await write(result.filePath,JSON.stringify({version:1,kind:'excel-source',...checked},null,2)+'\n');return true;
  });
  route('projectImport',async()=>{
    const result=await dialog.showOpenDialog(window,{title:'导入项目基本信息',properties:['openFile'],
      filters:[{name:'项目文字或表格',extensions:['txt','md','csv','tsv','json']}]});
    if(result.canceled)return null;
    const file=result.filePaths[0];
    if((await fs.stat(file)).size>2*1024*1024)throw Error('项目信息文件最大 2 MiB。');
    const bytes=await fs.readFile(file);
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8';
    let content;
    try{content=new TextDecoder(encoding,{fatal:true}).decode(bytes);}
    catch{throw Error('请将文件保存为 UTF-8 或 UTF-16LE 编码后导入。');}
    const extension=path.extname(file).slice(1).toLowerCase();
    return project.parseProject(content,['csv','tsv','json'].includes(extension)?extension:'auto');
  });
  route('projectSave',async(brief)=>{
    const checked=project.normalizeProject(brief);
    const result=await dialog.showSaveDialog(window,{title:'保存项目信息及工序模板',defaultPath:'project-brief.json',
      filters:[{name:'项目信息 JSON',extensions:['json']}]});
    if(result.canceled)return false;
    await write(result.filePath,JSON.stringify(checked,null,2)+'\n');
    return true;
  });
  route('demo',()=>demo);
  route('reference',()=>require('./examples/engineering-reference.json'));
  route('draw',draw);
  route('edit',engine.edit);
  route('open',async()=>{
    const result=await dialog.showOpenDialog(window,{properties:['openFile'],title:'打开网络图',filters:[{name:'GridDraft JSON',extensions:['json']}]});
    if(result.canceled)return null;
    const file=result.filePaths[0];
    if((await fs.stat(file)).size>32*1024*1024)throw Error('图文件超过 32 MiB。');
    knownDocuments.add(path.resolve(file));return {graph:engine.normalize(JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''))),file};
  });
  route('save',async(graph,known)=>{
    const checked=engine.normalize(graph);
    let file=known;
    if(!file){
      const result=await dialog.showSaveDialog(window,{defaultPath:'network.json',filters:[{name:'GridDraft JSON',extensions:['json']}]});
      if(result.canceled)return null;
      file=result.filePath;
    }
    const old=await fs.readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
    const home=await projectHome.status();if(old&&home.ready)await projectHome.writeFile('backup','保存前备份-'+Date.now()+'.json',old);
    await write(file,JSON.stringify(checked,null,2)+'\n');
    knownDocuments.add(path.resolve(file));
    return file;
  });
  route('presentationSave',async(graph,view,unit)=>{
    const result=await dialog.showSaveDialog(window,{title:'导出离线演示',defaultPath:(unit||'项目')+'-网络图演示.html',filters:[{name:'HTML',extensions:['html']}]});
    if(result.canceled)return false;
    await write(result.filePath,await draw(graph,{presentation:'html',networkView:view,unit}));
    return true;
  });
  route('svg',async(graph,view,unit,fold=false,relations=false)=>{
    const kind=['time','logic','summary'].includes(view)?view:null;
    const result=await dialog.showSaveDialog(window,{defaultPath:kind==='summary'?'module-summary.svg':kind?'activity-on-arrow.svg':'flow.svg',filters:[{name:'SVG',extensions:['svg']}]});
    if(result.canceled)return false;
    await write(result.filePath,(await draw(graph,{critical:view===true,networkView:kind,unit,fold:fold===true,relations:relations===true})).svg);
    return true;
  });
  route('networkData',async(graph,unit)=>{
    const data=(await draw(graph,{networkView:'time',unit})).network;
    const result=await dialog.showSaveDialog(window,{defaultPath:'activity-on-arrow.json',filters:[{name:'JSON',extensions:['json']}]});
    if(result.canceled)return false;
    await write(result.filePath,JSON.stringify(data,null,2)+'\n');
    return true;
  });
  window=new BrowserWindow({title:'GridDraft 网络图工作台',icon:path.join(__dirname,'ui','griddraft.ico'),width:1430,height:900,minWidth:980,minHeight:670,backgroundColor:'#f2f6fb',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  window.removeMenu();
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',(event,url)=>{if(!trusted(url))event.preventDefault();});
  window.on('close',event=>{
    if(!dirty)return;
    const choice=dialog.showMessageBoxSync(window,{type:'question',title:'关闭 GridDraft',message:'当前网络图有未保存的更改。',buttons:['取消','放弃更改'],defaultId:0,cancelId:0});
    if(choice!==1)event.preventDefault();
  });
  window.on('closed',()=>runningAgent?.abort());
  await window.loadFile(page);
}).catch(error=>{dialog.showErrorBox('GridDraft 启动失败',error.message);app.quit();});
let dirty=false;
route('dirty',value=>{dirty=value===true;});
app.on('window-all-closed',()=>app.quit());
