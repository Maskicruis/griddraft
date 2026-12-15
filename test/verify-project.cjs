'use strict';
// Packaged Windows integration: first-run deployment, conversational tools,
// persistent attachments, stable launcher, and renderer-ready restart handoff.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),net=require('node:net'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require(process.env.GRIDDRAFT_PLAYWRIGHT||'playwright');
const home=require('../src/project-home.cjs'),durations=require('../src/durations.cjs');
async function run(){
  const exe=path.resolve(process.argv[2]),output=path.resolve(process.argv[3]);await fs.mkdir(output,{recursive:true});
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft 完整部署 ')),workspace=path.join(temp,'用户数据'),root=path.join(temp,'项目文件夹');
  const privateText='# 保留本地默认值\n[wind.blinding]\n名称=风机垫层\n工期=3\n来源=本地设置\n';
  await fs.mkdir(path.join(workspace,'planning'),{recursive:true});const seed=path.join(temp,'原工期.txt');await fs.writeFile(seed,privateText);
  await fs.writeFile(path.join(workspace,'planning/duration-location.json'),JSON.stringify({path:seed}));
  const netServer=net.createServer();await new Promise(r=>netServer.listen(0,'127.0.0.1',r));const port=netServer.address().port;await new Promise(r=>netServer.close(r));
  const used=[],errors=[];let pending=[],browser,child;
  const gateway=http.createServer(async(req,res)=>{
    try{
      const payload=JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());assert.equal(req.headers.authorization,'Bearer test-local-key');
      const last=payload.messages.findLastIndex(m=>m.role==='user'),prompt=String(payload.messages[last]?.content),count=payload.messages.slice(last+1).filter(m=>m.role==='tool').length;
      const commands={
        '导入算例并保存':[['list_project_files',{}],['load_material',{type:'graph',fileId:'示例/工程校核算例.json'}],['interface_action',{action:'save',filename:'对话基线'}]],
        '修改工序并导出':[['edit_network',{operations:[{op:'put-node',node:{id:'A',label:'施工准备（对话修改）',duration:4}}]}],['interface_action',{action:'save'}],['interface_action',{action:'export_svg',filename:'对话网络图'}],['interface_action',{action:'export_html',filename:'对话演示'}]],
        '默认垫层改为五天':[['list_duration_defaults',{query:'垫层'}],['update_duration_defaults',{expectedHash:durations.parseDurations(privateText).hash,patches:[{key:'wind.blinding',days:5}]}]],
        '导入27台并比较二三个面':[['load_material',{type:'graph',fileId:'示例/27台工作面演示.json'}],['load_material',{type:'constraints',fileId:'配置/资源边界示例.json'}],['set_planning_constraints',{config:{faces:[2,3]}}],['compare_workfaces',{}],['interface_action',{action:'show_planning'}],['interface_action',{action:'export_comparison',filename:'对话工作面比选'}]],
        '导出Excel进度计划':[['interface_action',{action:'export_xlsx',title:'中车扶余二号EPC项目进度计划0825',filename:'中车扶余二号EPC项目进度计划0825.xlsx',startDate:'2027-04-01',calendar:'continuous'}]]
      };
      const key=Object.keys(commands).find(key=>prompt.includes(key));const command=payload.tools?.length?commands[key]?.[count]:null;if(command)used.push(command[0]);
      const delta=command?{role:'assistant',tool_calls:[{index:0,id:'call-'+used.length,type:'function',function:{name:command[0],arguments:JSON.stringify(command[1])}}]}:{role:'assistant',content:'本轮工具处理结束。'};
      res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason:command?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n');
    }catch(e){errors.push(e.message);res.writeHead(500);res.end(e.message);}
  });await new Promise(r=>gateway.listen(0,'127.0.0.1',r));
  let launchLog='';function launch(program,args=[]){launchLog='';child=spawn(program,['--isolated-test','--workspace='+workspace,'--remote-debugging-port='+port,...args],{windowsHide:true,stdio:['ignore','pipe','pipe']});for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{launchLog=(launchLog+data).slice(-8000);});}
  async function connect(){for(let i=0;i<140;i++){try{const r=await fetch('http://127.0.0.1:'+port+'/json/version');if(r.ok){browser=await chromium.connectOverCDP((await r.json()).webSocketDebuggerUrl);const page=browser.contexts()[0]?.pages().find(p=>p.url().startsWith('file:'));if(page){page.on('pageerror',e=>errors.push(e.message));return page;}}}catch{}await sleep(300);}throw Error('Packaged project did not open.');}
  async function close(){const exit=new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('App did not close')),10000);child.once('exit',()=>{clearTimeout(timer);r();});});const cdp=await browser.newBrowserCDPSession();cdp.send('Browser.close').catch(()=>{});await exit;await browser.close();browser=null;}
  try{
    launch(exe,['--test-first-run']);let page=await connect();
    await page.locator('#homeDialog').waitFor({timeout:20000});await page.locator('#homePath').fill(root);await page.locator('#homeCreate').click();
    await page.locator('#homeDialog').waitFor({state:'hidden',timeout:30000});await page.locator('#agentDialog').waitFor();
    assert.equal(await page.locator('#agentAutoApply').isChecked(),true);
    for(const relative of ['GridDraft.exe','工期默认值.txt','配置/资源边界示例.json','示例/Excel导入示例.xlsx','说明/使用说明.md','项目','导出'])await fs.stat(home.safe(root,relative));
    assert.equal(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8'),privateText);const installed=await home.readHome(root);
    assert.equal(home.sha(await fs.readFile(home.safe(root,installed.boot.program))),installed.boot.sha256);
    await page.screenshot({path:path.join(output,'20-完整项目文件夹初始化.png')});
    await page.locator('#agentSettings').click();await page.waitForFunction(()=>!modelBusy);
    await page.locator('#provider').selectOption('compatible');await page.locator('#modelForm input[name=endpoint]').fill('http://127.0.0.1:'+gateway.address().port+'/v1');
    await page.locator('#modelForm input[name=model]').fill('fixture');await page.locator('#modelForm input[name=key]').fill('test-local-key');await page.locator('#modelSave').click();
    await page.waitForFunction(()=>document.querySelector('#modelStatus').textContent.includes('密钥已保存'));await page.locator('#settingsClose').click();
    async function ask(question){await page.locator('#agentQuestion').fill(question);await page.locator('#agentSend').click();await page.waitForFunction(()=>!conversation.running,null,{timeout:35000});const content=await page.locator('#agentMessages').textContent();assert.doesNotMatch(content,/操作未完成|HTTP 500|本次失败/);}
    await ask('导入算例并保存');const saved=path.join(root,'项目/对话基线.json');assert.equal(JSON.parse(await fs.readFile(saved,'utf8')).nodes.length,require('../examples/engineering-reference.json').nodes.length);
    await ask('修改工序并导出');assert.equal(JSON.parse(await fs.readFile(saved,'utf8')).nodes.find(n=>n.id==='A').label,'施工准备（对话修改）');assert.match(await fs.readFile(path.join(root,'导出/对话网络图.svg'),'utf8'),/<svg/);
    assert.match(await fs.readFile(path.join(root,'导出/对话演示.html'),'utf8'),/GridReader.mount/);
    await page.locator('#undo').click();await page.waitForFunction(()=>ui.graph.nodes.find(n=>n.id==='A')?.label!=='施工准备（对话修改）');
    await ask('默认垫层改为五天');assert.equal(durations.parseDurations(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8')).records[0].days,5);assert.ok((await fs.readdir(path.join(root,'配置/工期历史'))).length>0);
    await ask('导入27台并比较二三个面');assert.deepEqual(await page.evaluate(()=>planning.result.scenarios.map(s=>s.duration)),[147,103]);
    assert.equal(await page.locator('#planningDialog').isVisible(),true);assert.equal(await page.locator('#agentDialog').isVisible(),true);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'导出/对话工作面比选.json'),'utf8')).scenarios.map(s=>s.duration),[147,103]);
    await page.screenshot({path:path.join(output,'21-对话完成导入资源比选导出.png')});
    await ask('导出Excel进度计划');const excelBytes=await fs.readFile(path.join(root,'导出/中车扶余二号EPC项目进度计划0825.xlsx'));
    const excel=require('../src/excel.cjs'),excelBook=await excel.readExcel(excelBytes,'EPC.xlsx'),restored=excel.analyzeExcel(excelBook.sheets[0]);assert.deepEqual(restored.issues,[]);assert.equal(require('../src/engine.cjs').cpm(restored.graph).duration,40);
    await page.evaluate(()=>changeDirty(false));await close();
    const token=randomUUID(),handoff=path.join(root,'更新/启动确认-'+token+'.json');await fs.writeFile(handoff,JSON.stringify({kind:'request',version:installed.boot.appVersion,token,document:saved}));
    launch(path.join(root,'GridDraft.exe'),['--restore-document='+saved,'--handoff-file='+handoff.toUpperCase(),'--handoff-token='+token]);page=await connect();
    await page.waitForFunction(()=>ui.file!==null);
    await page.waitForFunction(()=>ui.startup?.ready||ui.startup?.error,null,{timeout:20000});
    assert.equal(await page.evaluate(()=>ui.startup.error),null);
    assert.equal((await home.readHome(root)).root,root);assert.equal(JSON.parse(await fs.readFile(handoff,'utf8')).kind,'ready');
    assert.equal(await page.evaluate(()=>ui.graph.nodes.find(n=>n.id==='A').label),'施工准备（对话修改）');
    assert.equal(durations.parseDurations(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8')).records[0].days,5);
    assert.deepEqual(errors,[]);await close();
    await fs.writeFile(path.join(output,'project-verification.json'),JSON.stringify({passed:true,version:installed.boot.appVersion,checks:['first-run-complete-folder','private-duration-preserved','agent-auto-apply','agent-import-save-export','agent-duration-backup','agent-resource-comparison','stable-launcher','renderer-handoff-document-restore'],tools:used},null,2));
    console.log('Complete project + conversational workflow verified.');
  }catch(e){console.error('Launch diagnostics:',child?.exitCode,launchLog);if(browser){try{const p=browser.contexts()[0]?.pages().find(p=>p.url().startsWith('file:'));if(p){await p.screenshot({path:path.join(output,'project-debug.png')});console.error('Renderer state:',await p.evaluate(()=>({url:location.href,startup:typeof ui==='undefined'?null:ui.startup,status:document.querySelector('#status')?.textContent,home:document.querySelector('#homeMessage')?.textContent})));}}catch{}}throw e;}
  finally{if(browser){try{const cdp=await browser.newBrowserCDPSession();await cdp.send('Browser.close');}catch{}await browser.close().catch(()=>{});}if(child?.exitCode===null)require('node:child_process').spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});gateway.closeAllConnections();await new Promise(r=>gateway.close(r));await fs.rm(temp,{recursive:true,force:true,maxRetries:30,retryDelay:300});}
}
run().catch(e=>{console.error(e.stack);process.exitCode=1;});
