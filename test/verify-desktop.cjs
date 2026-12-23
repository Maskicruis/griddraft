'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const net=require('node:net');
const http=require('node:http');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require(process.env.GRIDDRAFT_PLAYWRIGHT||'playwright');

function modelFixture(){
  return http.createServer(async(req,res)=>{
    const data=JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());
    assert.equal(req.url,'/v1/chat/completions');
    assert.equal(req.headers.authorization,'Bearer grid-verification-key');
    const lastUser=data.messages.findLastIndex(message=>message.role==='user');
    const prompt=String(data.messages[lastUser]?.content);
    const completed=data.messages.slice(lastUser+1).filter(message=>message.role==='tool').length;
    let command=null,answer=data.tools?.length?'试算工期 35 天。':'OK';
    if(data.tools?.length&&completed===0){
      if(prompt.includes('插入验收')){
        command={name:'edit_network',arguments:JSON.stringify({operations:[
          {op:'put-node',node:{id:'QC',label:'质量验收',duration:2}},
          {op:'remove-edge',id:'e2'},
          {op:'put-edge',edge:{id:'rd-qc',from:'RD',to:'QC'}},
          {op:'put-edge',edge:{id:'qc-p',from:'QC',to:'F08-P'}}
        ]})};
      }else if(prompt.includes('刚才新增')){
        command={name:'edit_network',arguments:JSON.stringify({operations:[
          {op:'put-node',node:{id:'QC',label:'道路验收',duration:4}}
        ]})};
      }else command={name:'simulate_durations',arguments:'{"changes":[{"id":"RD","days":10}]}'};
    }
    if(prompt.includes('刚才新增')&&completed===1){
      command={name:'interface_action',arguments:'{"action":"view","view":"table"}'};
    }
    if(prompt.includes('插入验收'))answer='已插入验收工序，工期 36 天。';
    if(prompt.includes('刚才新增'))answer='道路验收改为 4 天，草稿总工期 38 天。';
    const delta=command?{role:'assistant',tool_calls:[{index:0,id:'call-'+data.messages.length,type:'function',function:command}]}:
      {role:'assistant',content:answer};
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    for(const [change,finish_reason] of [[delta,null],[{},command?'tool_calls':'stop']]){
      res.write('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:'fixture',
        choices:[{index:0,delta:change,finish_reason}]})+'\n\n');
    }
    res.end('data: [DONE]\n\n');
  });
}

async function connectDesktop(port){
  for(let i=0;i<80;i++){
    try{
      const response=await fetch('http://127.0.0.1:'+port+'/json/version');
      if(response.ok)return chromium.connectOverCDP((await response.json()).webSocketDebuggerUrl);
    }catch{}
    await sleep(500);
  }
  throw Error('Desktop debug endpoint did not start.');
}

async function desktopPage(browser){
  for(let i=0;i<120;i++){
    const page=browser.contexts()[0]?.pages().find(p=>p.url().startsWith('file:'));
    if(page)return page;
    await sleep(250);
  }
  throw Error('Desktop application page did not finish opening.');
}

async function run(){
  const [exe,output]=process.argv.slice(2);
  await fs.mkdir(output,{recursive:true});
  const workspace=await fs.mkdtemp(path.join(os.tmpdir(),'griddraft-verification-'));
  const portServer=net.createServer();
  await new Promise(r=>portServer.listen(0,'127.0.0.1',r));
  const port=portServer.address().port;
  await new Promise(r=>portServer.close(r));
  const launch=()=>spawn(path.resolve(exe),['--isolated-test','--workspace='+workspace,'--remote-debugging-port='+port],{windowsHide:true,stdio:'ignore'});
  let subprocess=launch();
  const gateway=modelFixture();
  await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await connectDesktop(port);
    let page=await desktopPage(browser);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.locator('#projectDialog').waitFor({timeout:15000});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#projectClose').click();
    const compatibilityTemplates=require('../src/project.cjs').compatibilityTemplates({foundation:'pile'});
    await page.evaluate(value=>window.compatibilityTemplates=value,compatibilityTemplates);
    await page.evaluate(()=>{document.querySelector('#agentAutoApply').checked=false;localStorage.setItem('griddraft-auto-apply','off');});
    await page.locator('#reference').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('14 天'));
    assert.equal(await page.locator('#stage [data-kind="activity"]').count(),9);
    assert.equal(await page.locator('#stage [data-ruler]').count(),2);
    assert.ok(await page.locator('#stage [data-label-for] text').first().evaluate(n=>n.getScreenCTM().a*parseFloat(n.getAttribute('font-size'))>=19.9));
    await page.screenshot({path:path.join(output,'13-工程校核时标图.png')});
    await page.locator('#networkAudit').click();
    assert.equal(await page.locator('#auditResult .audit-pass').count(),11);
    assert.match(await page.locator('#auditResult').textContent(),/已通过 11\/11/);
    assert.equal(await page.locator('#auditResult .sheet-pass').count(),5);
    await page.screenshot({path:path.join(output,'14-绘图规则检查.png')});
    await page.locator('#auditClose').click();
    await page.locator('#objects .object[data-id="G"]').click();
    assert.deepEqual(await page.locator('#properties .gd-links optgroup[label="紧前工作"] option').evaluateAll(ns=>ns.map(n=>n.value).sort()),['C','E']);
    await page.locator('#properties .gd-links').selectOption('C');
    const editField=page.locator('#properties input[name=duration]');
    await editField.fill('7.5');
    await page.waitForTimeout(650);
    assert.equal(await editField.inputValue(),'7.5','Resizing the canvas must preserve edits');
    await editField.fill('7');
    await page.locator('#closeProps').click();
    await page.locator('#networkLogic').click();
    await page.waitForFunction(()=>document.querySelector('#stage svg').getAttribute('data-layout')==='adaptive-logic');
    await page.locator('#fit').click();
    assert.equal(await page.locator('#stage [data-label-for]').count(),9);
    await page.screenshot({path:path.join(output,'15-工程校核结构图.png')});
    await page.evaluate(async()=>{
      const layoutTemplates=structuredClone(window.compatibilityTemplates);layoutTemplates.wind.steps=layoutTemplates.wind.steps.filter(s=>!['pile','pile_check'].includes(s.id));layoutTemplates.wind.steps.find(s=>s.id==='excavate').after=['survey'];
      const {graph}=await api.projectGenerate({version:1,name:'10台风机与升压站布局核对',templates:layoutTemplates,units:[{type:'wind',count:10},{type:'substation',count:1}]});
      await run(()=>display(graph,{fresh:true,view:'time',fitView:true}));
    });
    await page.locator('#foldUnits').click();
    await page.waitForFunction(()=>!ui.busy&&!ui.network?.faces);
    assert.equal(await page.locator('#stage [data-label-for]').count(),107);
    await page.locator('#canvas').evaluate(n=>n.scrollTo(500,475));
    await page.waitForFunction(()=>{
      const r=document.querySelector('#stage [data-ruler="top"]'),p=document.getElementById('canvas');
      return p.scrollTop>180&&Math.abs(r.getBoundingClientRect().top-p.getBoundingClientRect().top)<3;
    });
    await page.screenshot({path:path.join(output,'34-固定时标与分区.png')});
    await page.locator('#canvas').evaluate(n=>n.scrollTo(0,0));
    assert.ok(await page.evaluate(()=>ui.zoom>=.78));
    assert.ok(await page.evaluate(()=>{const v=document.querySelector('#stage svg').viewBox.baseVal;return v.width/v.height>1&&v.width/v.height<2.8;}));
    await page.locator('#fit').click();
    await page.screenshot({path:path.join(output,'23-多机组时标图均衡比例.png')});
    await page.locator('#networkLogic').click();
    await page.waitForFunction(()=>ui.view==='logic'&&!ui.busy);
    assert.ok(await page.evaluate(()=>ui.zoom>=.78));
    await page.locator('#fit').click();
    await page.screenshot({path:path.join(output,'24-多机组结构图均衡比例.png')});
    await page.locator('#networkAuto').click();
    await page.waitForFunction(()=>!ui.busy);
    assert.equal(await page.evaluate(()=>ui.view),'logic');
    assert.ok(await page.evaluate(()=>ui.zoom>=.78));
    await page.screenshot({path:path.join(output,'25-结构图可读模式.png')});
    const fontSize=()=>page.locator('#stage [data-label-for] text').first().evaluate(n=>n.getScreenCTM().a*parseFloat(n.getAttribute('font-size')));
    assert.ok(await fontSize()>=16,'Default work names must be readable');
    await page.locator('#fit').click();
    await page.locator('#objects .object[data-id="WT10.erect"]').click();
    assert.ok(await fontSize()>=16);
    assert.ok(await page.locator('#stage [data-label-for][data-activity="WT10.erect"]').evaluate(n=>{
      const a=n.getBoundingClientRect(),b=document.querySelector('#canvas').getBoundingClientRect();
      return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom;
    }));
    await page.evaluate(async brief=>{
      const {graph}=await api.projectGenerate(brief);
      await run(()=>display(graph,{fresh:true,view:'auto'}));
    },require('../examples/project-brief.json'));
    assert.equal(await page.evaluate(()=>ui.view),'summary');
    assert.equal(await page.evaluate(()=>ui.analysis),null);
    const draftBefore=await page.evaluate(()=>JSON.stringify(ui.graph));
    assert.equal(await page.locator('#stage [data-module]').count(),5);
    assert.match(await page.locator('#stage').textContent(),/工作面1 · 升压站工程/);
    await page.locator('#relations').click();
    await page.waitForFunction(()=>ui.relations&&!ui.busy);
    assert.match(await page.locator('#stage').textContent(),/全场受电/);
    await page.locator('#summaryView').click();
    await page.waitForFunction(()=>!ui.relations&&!ui.busy);
    await page.locator('#networkLogic').click();
    await page.waitForFunction(()=>ui.network?.faces&&!ui.busy);
    assert.equal(await page.locator('#stage [data-label-for]').count(),123);
    assert.equal(await page.locator('#stage [data-label-for]').filter({hasText:'模板安装与钢筋绑扎'}).count(),3);
    await page.locator('#foldUnits').click();
    await page.waitForFunction(()=>!ui.busy&&!ui.network?.faces);
    assert.equal(await page.locator('#stage [data-label-for]').count(),699);
    await page.locator('#foldUnits').click();
    await page.waitForFunction(()=>ui.network?.faces&&!ui.busy);
    await page.locator('#objects .object[data-id="WT01.P09"]').click();
    await page.locator('#faceMember').selectOption('WT09');
    await page.screenshot({path:path.join(output,'35-工作面合并读图.png')});
    await page.getByRole('button',{name:'定位并编辑'}).click();
    await page.waitForFunction(()=>ui.unit==='WT09'&&!ui.busy);
    assert.equal(await page.evaluate(()=>ui.selected.id),'WT09.P09');
    await page.locator('#closeProps').click();
    await page.locator('#summaryBack').click();
    await page.waitForFunction(()=>ui.summary&&!ui.busy);
    await page.locator('#present').click();
    await page.locator('#reader .gd-sheet [data-module]').first().waitFor();
    await page.screenshot({path:path.join(output,'28-演示总览.png')});
    await page.locator('#reader [data-module][data-unit="WT01"]').first().click();
    assert.equal(await page.locator('#reader [data-label-for]').count(),24);
    assert.ok(await page.locator('#reader [data-resume]').count()>0);
    assert.equal(await page.locator('#reader .gd-time').isDisabled(),true);
    await page.locator('#reader .gd-section').selectOption('WT01.P05');
    assert.match(await page.locator('#reader .gd-detail').textContent(),/风机基础施工/);
    await page.locator('#reader .gd-links').selectOption('WT01.P06');
    assert.match(await page.locator('#reader .gd-detail').textContent(),/WT01.P06/);
    await page.locator('#reader .gd-links').selectOption('WT01.P05');
    await page.locator('#reader .gd-large').click();
    assert.ok(await page.locator('#reader [data-label-for].gd-active text').first().evaluate(n=>n.getScreenCTM().a*parseFloat(n.getAttribute('font-size'))>=28));
    await page.locator('#reader .gd-read').click();
    await page.locator('#reader .gd-find').fill('P05');
    assert.match(await page.locator('#reader .gd-detail').textContent(),/0.5 天/);
    await page.locator('#reader .gd-find').fill('');
    await page.locator('#reader .gd-pane').focus();
    await page.keyboard.press('End');
    assert.match(await page.locator('#reader .gd-detail').textContent(),/WT01.P24/);
    await page.screenshot({path:path.join(output,'29-机组分行阅读.png')});
    await page.locator('#reader .gd-home').click();
    await page.locator('#reader .gd-scope').selectOption('1');
    assert.equal(await page.locator('#reader [data-label-for]').count(),123);
    await page.locator('#reader .gd-find').fill('WT01.P09');
    await page.locator('#reader .gd-member').selectOption('WT09');
    assert.match(await page.locator('#reader .gd-detail').textContent(),/WT09.P09/);
    await page.locator('#reader .gd-scope').selectOption('1');
    await page.locator('#reader .gd-fold').click();
    assert.equal(await page.locator('#reader [data-label-for]').count(),699);
    await page.locator('#reader .gd-find').fill('WT09.P09');
    await page.locator('#reader .gd-fold').click();
    assert.match(await page.locator('#reader .gd-detail').textContent(),/WT01.P09/);
    await page.locator('#reader .gd-fold').click();
    await page.locator('#reader .gd-fit').click();
    await page.locator('#reader .gd-read').click();
    assert.ok(await page.locator('#reader .gd-map').isVisible());
    await page.locator('#reader .gd-map').click({position:{x:140,y:36}});
    assert.ok(await page.locator('#reader .gd-pane').evaluate(n=>n.scrollLeft>0&&n.scrollTop>0));
    await page.waitForFunction(()=>{
      const g=document.querySelector('#reader [data-band]'),p=document.querySelector('#reader .gd-pane');
      return Math.abs(g.getBoundingClientRect().left-p.getBoundingClientRect().left)<3;
    });
    await page.locator('#reader .gd-exit').click();
    assert.equal(await page.evaluate(()=>JSON.stringify(ui.graph)),draftBefore);
    await page.locator('#unitScope').selectOption('SS01');
    await page.waitForFunction(()=>!ui.busy&&ui.unit==='SS01');
    assert.equal(await page.evaluate(()=>ui.view),'logic');
    assert.equal(await page.locator('#stage [data-label-for]').count(),30);
    assert.equal(await page.locator('#stage [data-duration-for]').filter({hasText:'待填写'}).count(),2);
    assert.ok(await fontSize()>=16);
    await page.screenshot({path:path.join(output,'30-升压站结构初稿.png')});
    await page.locator('#networkAudit').click();
    assert.equal(await page.locator('#auditResult .audit-links button').count(),2);
    await page.locator('#auditClose').click();
    await page.keyboard.press('F8');
    await page.waitForFunction(()=>document.querySelector('main').classList.contains('wide-sheet')&&!ui.busy);
    await page.waitForTimeout(750);
    await page.locator('#sectionScope').selectOption('SS01.P10');
    assert.equal(await page.evaluate(()=>ui.selected.id),'SS01.P10');
    await page.screenshot({path:path.join(output,'32-升压站电气设备.png')});
    await page.evaluate(()=>run(async()=>display(await api.demo(),{fresh:true,view:'logic'})));
    await page.keyboard.press('F6');
    await page.locator('#reader .gd-filter').selectOption('critical');
    await page.locator('#reader .gd-pane').focus();
    await page.keyboard.press('ArrowRight');
    assert.match(await page.locator('#reader .gd-count').textContent(),/2 \/ 4/);
    await page.screenshot({path:path.join(output,'31-关键工作讲解.png')});
    await page.locator('#reader .gd-time').click();
    assert.match(await page.locator('#reader .gd-detail').textContent(),/F08-P/);
    await page.screenshot({path:path.join(output,'33-等比例时标.png')});
    await page.keyboard.press('Escape');
    await page.locator('#reader').waitFor({state:'hidden'});
    await page.locator('#projectOpen').click();
    await page.locator('#projectExcel').click();
    await page.locator('#excelDialog').waitFor();
    await page.locator('#excelFile').setInputFiles(path.join(__dirname,'../examples/excel-plan.xlsx'));
    await page.waitForFunction(()=>!document.querySelector('#excelGenerate').disabled);
    assert.equal(await page.locator('#excelRows tr').count(),4);
    await page.screenshot({path:path.join(output,'10-Excel计划导入.png')});
    await page.locator('#excelGenerate').click();
    await page.locator('#excelDialog').waitFor({state:'hidden'});
    assert.equal(await page.locator('#stage [data-kind="activity"]').count(),3);
    assert.match(await page.locator('#status').textContent(),/12 天/);
    await page.locator('#networkTime').click();
    await page.locator('#stage svg[data-layout="adaptive-time"]').waitFor();
    assert.ok(parseInt(await page.locator('#zoom').textContent(),10)>=78);
    const flow=page.locator('#stage .network-flow').first();
    assert.equal(await flow.evaluate(node=>getComputedStyle(node).animationName),'grid-flow');
    const offset=await flow.evaluate(node=>getComputedStyle(node).strokeDashoffset);
    await page.waitForFunction(value=>getComputedStyle(document.querySelector('#stage .network-flow')).strokeDashoffset!==value,offset);
    await page.locator('#flowMotion').click();
    assert.equal(await flow.evaluate(node=>getComputedStyle(node).display),'none');
    await page.locator('#flowMotion').click();
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await flow.evaluate(node=>getComputedStyle(node).display),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.screenshot({path:path.join(output,'11-自适应时标与流动箭线.png')});
    if(process.env.GRIDDRAFT_REFERENCE_XLSX){
      await page.locator('#excelOpen').click();
      await page.locator('#excelFile').setInputFiles(process.env.GRIDDRAFT_REFERENCE_XLSX);
      await page.waitForFunction(()=>document.querySelectorAll('#excelRows tr').length===191);
      await page.waitForFunction(()=>document.querySelector('#excelStatus').textContent.includes('待核对'));
      assert.equal(await page.locator('#excelGenerate').isDisabled(),true);
      await page.screenshot({path:path.join(output,'12-升压站191条原始记录.png')});
      await page.locator('#excelClose').click();
    }
    await page.locator('#projectOpen').click();
    await page.locator('#projectText').fill('项目名称：项目生成验收\n2台风机、一座升压站、集电线路30公里，桩基础。');
    await page.locator('#projectRead').click();
    await page.waitForFunction(()=>document.querySelector('#projectName').value==='项目生成验收');
    assert.equal(await page.locator('#projectUnits input[aria-label="风机 count"]').inputValue(),'2');
    assert.equal(await page.locator('#templateSteps tr').count(),25);
    assert.equal(await page.locator('#templateSteps input[aria-label="P01 duration"]').inputValue(),'');
    assert.equal(await page.locator('#templateSteps input[aria-label="P05 duration"]').inputValue(),'0.5');
    await page.screenshot({path:path.join(output,'26-全流程表默认工期.png')});
    await page.evaluate(()=>{intake.templates=structuredClone(window.compatibilityTemplates);renderSteps();});
    await page.locator('#templatePreview').click();
    await page.locator('#draftDialog').waitFor();
    assert.equal(await page.locator('#draftCanvas [data-kind="activity"]').count(),12);
    await page.locator('#previewClose').click();
    await page.screenshot({path:path.join(output,'07-项目概况与模块模板.png')});
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#projectGenerate').click();
    await page.locator('#projectDialog').waitFor({state:'hidden'});
    assert.equal(await page.locator('#unitScope option').count(),5);
    assert.match(await page.locator('#projectNotice').textContent(),/占位值/);
    await page.locator('#stage [data-module][data-unit="WT01"]').first().waitFor();
    assert.equal(await page.locator('#summaryView').getAttribute('aria-pressed'),'true');
    const sourceBefore=await page.locator('#status').textContent();
    assert.match(sourceBefore,/39 个源节点/);
    await page.screenshot({path:path.join(output,'09-重复模块总览.png')});
    await page.locator('#stage [data-module][data-unit="WT01"]').first().click();
    await page.waitForFunction(()=>document.querySelector('#projectNotice').textContent.includes('单位工程内部'));
    assert.equal(await page.locator('#unitScope').inputValue(),'WT01');
    assert.match(await page.locator('#projectNotice').textContent(),/工作面1.*风机工程.*WT01–WT02/);
    assert.equal(await page.locator('#stage [data-kind="activity"]').count(),12);
    assert.equal(await page.locator('#objects .object').count(),12);
    await page.screenshot({path:path.join(output,'08-单位工程模块网络.png')});
    await page.locator('#unitScope').selectOption('WT02');
    await page.waitForFunction(()=>document.querySelector('#canvas').getAttribute('aria-busy')==='false'&&document.querySelector('#unitScope').value==='WT02');
    assert.equal(await page.locator('#stage [data-kind="activity"]').count(),12);
    await page.locator('#summaryBack').click();
    await page.locator('#stage [data-module][data-unit="WT01"]').first().waitFor();
    assert.equal(await page.locator('#status').textContent(),sourceBefore);
    await page.locator('#stage [data-module][data-unit="WT01"]').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#unitScope').value==='WT01');
    await page.locator('#add').click();
    await page.locator('#nodeForm input[name=label]').fill('模块补充工序');
    await page.locator('#nodeForm input[name=duration]').fill('2');
    await page.getByRole('button',{name:'添加节点',exact:true}).click();
    await page.locator('#nodeDialog').waitFor({state:'hidden'});
    assert.equal(await page.locator('#objects .object').count(),13);
    await page.locator('#undo').click();
    await page.waitForFunction(()=>document.querySelectorAll('#objects .object').length===12);
    await page.locator('#unitScope').selectOption('');
    await page.waitForFunction(()=>!ui.busy&&!ui.unit);
    if(await page.locator('#foldUnits').isVisible()&&await page.evaluate(()=>!!ui.network?.faces))await page.locator('#foldUnits').click();
    await page.waitForFunction(()=>document.querySelectorAll('#stage [data-kind="activity"]').length===36);
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#demo').click();
    await page.waitForFunction(()=>document.querySelectorAll('#stage [data-kind="activity"]').length===7);
    try{await page.locator('#stage [data-event]').first().waitFor({timeout:15000});}
    catch(error){console.error(await page.locator('#status').textContent());throw error;}
    assert.equal(await page.locator('#stage [data-kind="activity"]').count(),7);
    assert.equal(await page.locator('#stage [data-kind="activity"][data-critical="true"]').count(),4);
    await page.locator('#settingsOpen').click();
    await page.waitForFunction(()=>document.querySelector('#settingsVersion').textContent.startsWith('V'));
    await page.locator('#provider').selectOption('compatible');
    await page.locator('#modelForm input[name=endpoint]').fill('http://127.0.0.1:'+gateway.address().port+'/v1/chat/completions');
    await page.locator('#modelForm input[name=model]').fill('fixture');
    await page.locator('#modelForm input[name=key]').fill('grid-verification-key');
    await page.locator('#modelTest').click();
    try{
      await page.waitForFunction(()=>document.querySelector('#modelStatus').textContent.includes('连接成功'),null,{timeout:20000});
    }catch(error){console.error(await page.locator('#modelStatus').textContent());throw error;}
    await page.locator('#modelSave').click();
    await page.waitForFunction(()=>document.querySelector('#modelStatus').textContent.includes('密钥已保存'));
    assert.ok(!(await fs.readFile(path.join(workspace,'model-settings.json'),'utf8')).includes('grid-verification-key'));
    await page.screenshot({path:path.join(output,'04-模型配置.png')});
    await page.locator('[data-settings="plugins"]').click();
    assert.match(await page.locator('[data-setting-panel="plugins"]').textContent(),/暂无第三方插件/);
    await page.locator('[data-settings="updates"]').click();
    assert.equal(await page.locator('#updateCheck').isVisible(),true);
    await page.locator('#settingsClose').click();
    const exited=new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>reject(Error('Desktop did not close.')),10000);
      subprocess.once('exit',()=>{clearTimeout(deadline);resolve();});
    });
    const shutdown=await browser.newBrowserCDPSession();
    shutdown.send('Browser.close').catch(()=>{});
    await exited;
    await browser.close();
    subprocess=launch();
    browser=await connectDesktop(port);
    page=await desktopPage(browser);
    page.on('pageerror',error=>errors.push(error.message));
    await page.locator('#projectDialog').waitFor();
    await page.locator('#projectClose').click();
    await page.locator('#excelOpen').click();
    await page.waitForFunction(()=>document.querySelectorAll('#excelRows tr').length>0);
    assert.equal(await page.locator('#excelRows tr').count(),process.env.GRIDDRAFT_REFERENCE_XLSX?191:4);
    await page.locator('#excelClose').click();
    await page.locator('#demo').click();
    await page.locator('#stage [data-event]').first().waitFor();
    await page.locator('#agentOpen').click();
    await page.locator('#agentQuestion').fill('把道路工期延长至 10 天，请试算。');
    await page.locator('#agentSend').click();
    try{await page.locator('#agentDraft').waitFor({timeout:20000});}
    catch(error){
      console.error(await page.locator('#agentMessages').textContent());
      console.error('Settings file exists:',Boolean(await fs.stat(path.join(workspace,'model-settings.json')).catch(()=>null)));
      await page.screenshot({path:path.join(output,'debug-restart.png')});
      throw error;
    }
    assert.match(await page.locator('#draftTitle').textContent(),/34 → 35 天/);
    assert.match(await page.locator('#agentMessages').textContent(),/试算工期 35 天/);
    assert.match(await page.locator('#status').textContent(),/34 天/);
    await page.screenshot({path:path.join(output,'05-计划智能体.png')});
    await page.locator('#draftApply').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('35 天'));
    await page.locator('#undo').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('34 天'));
    await page.locator('#agentQuestion').fill('在道路后插入验收，然后接回桩基。');
    await page.locator('#agentSend').click();
    await page.waitForFunction(()=>document.querySelector('#draftTitle').textContent.includes('36 天'));
    await page.locator('#draftPreview').click();
    await page.locator('#draftCanvas [data-kind="activity"]').first().waitFor();
    assert.equal(await page.locator('#draftCanvas [data-kind="activity"]').count(),8);
    assert.match(await page.locator('#status').textContent(),/34 天/);
    await page.locator('#previewClose').click();
    await page.locator('#agentQuestion').fill('把刚才新增那道改为4天，名称改为道路验收，并展示工作表。');
    await page.locator('#agentSend').click();
    await page.waitForFunction(()=>document.querySelector('#draftTitle').textContent.includes('38 天'));
    assert.match(await page.locator('#draftChanges').textContent(),/QC.*道路验收/);
    await page.screenshot({path:path.join(output,'06-连续对话编辑网络.png')});
    await page.locator('#draftApply').click();
    await page.locator('#workTable').getByRole('button',{name:'道路验收',exact:true}).waitFor();
    await page.locator('#agentClose').click();
    await page.locator('#workTable').getByRole('button',{name:'道路验收',exact:true}).click();
    assert.equal(await page.locator('#properties input[name=duration]').inputValue(),'4');
    await page.locator('#undo').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('34 天'));
    await page.locator('#networkTime').click();
    await page.locator('#stage [data-event]').first().locator('text').first().click({timeout:5000});
    assert.match(await page.locator('#properties').textContent(),/事件 1.*最早发生 D0/);
    await page.screenshot({path:path.join(output,'01-双代号时标.png')});
    const exported=await page.evaluate(async()=>{const root=await api.homeStatus();if(!root.ready)return null;return api.homeExport(ui.graph,{kind:'xlsx',title:'中车扶余二号EPC项目进度计划0825',filename:'中车扶余二号EPC项目进度计划0825.xlsx',startDate:'2027-04-01',calendar:'continuous'});});
    if(exported){const read=require('../src/excel.cjs'),book=await read.readExcel(await fs.readFile(exported.path),'EPC.xlsx');assert.equal(read.analyzeExcel(book.sheets[0]).issues.length,0);}
    await page.locator('#xlsxExport').click();await page.locator('#xlsxDialog').waitFor();await page.locator('#xlsxStart').fill('2027-04-01');
    await page.locator('#xlsxPlanTitle').fill('中车扶余二号EPC项目进度计划0825');await page.locator('#xlsxFilename').fill('中车扶余二号EPC项目进度计划0825.xlsx');
    await page.screenshot({path:path.join(output,'27-Excel进度计划导出.png')});await page.locator('#xlsxClose').click();
    await page.evaluate(async()=>{
      const pendingResize=display(ui.graph,{fitView:true,resizeOnly:true});
      $('networkLogic').click();
      await pendingResize;
    });
    await page.waitForFunction(()=>!ui.busy&&document.querySelector('#stage svg > title').textContent.endsWith('双代号网络图'));
    await page.screenshot({path:path.join(output,'02-双代号结构.png')});
    await page.locator('#workList').click();
    await page.locator('#workTable tbody button').first().waitFor();
    assert.equal(await page.locator('#workTable tbody button').count(),7);
    await page.locator('#workTable').getByRole('button',{name:'进场道路',exact:true}).click();
    assert.equal(await page.locator('#properties input[name=id]').inputValue(),'RD');
    await page.screenshot({path:path.join(output,'03-工作时差表.png')});
    await page.locator('#properties input[name=duration]').fill('10');
    await page.getByRole('button',{name:'应用修改',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('35 天'));
    await page.locator('#undo').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('34 天'));
    await page.locator('#flowView').click();
    await page.locator('#stage [data-node="RD"]').waitFor();
    assert.equal(await page.locator('#stage [data-node]').count(),9);
    await page.locator('#cpm').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('34 天'));
    await page.locator('#timelineView').click();
    await page.locator('#timeline .time-row[data-id="RD"]').waitFor();
    assert.equal(await page.locator('#timeline .time-row[data-id]').count(),9);
    await page.locator('#timeline .time-row[data-id="RD"] button').click();
    assert.equal(await page.locator('#properties input[name=id]').inputValue(),'RD');
    await page.locator('#timelineView').click();
    const node=page.locator('#stage [data-node="RD"]');
    await node.waitFor();
    const before=await node.getAttribute('transform');
    const box=await node.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+45,box.y+box.height/2+50,{steps:6});
    await page.mouse.up();
    await page.waitForFunction(expected=>document.querySelector('[data-node="RD"]').getAttribute('transform')!==expected,before);
    await page.waitForFunction(()=>document.querySelector('#canvas').dataset===undefined||document.querySelector('#canvas').getAttribute('aria-busy')==='false');
    await page.locator('#undo').click();
    await page.waitForFunction(expected=>document.querySelector('[data-node="RD"]').getAttribute('transform')===expected,before);
    await page.locator('#add').click();
    await page.locator('#nodeForm input[name=label]').fill('新工作面');
    await page.locator('#nodeForm input[name=duration]').fill('2');
    await page.getByRole('button',{name:'添加节点',exact:true}).click();
    await page.locator('#nodeDialog').waitFor({state:'hidden'});
    assert.equal(await page.locator('#stage [data-node]').count(),10);
    await page.locator('#link').click();
    await page.locator('#stage [data-node="FINISH"]').click();
    await page.waitForFunction(()=>document.querySelectorAll('#stage [data-edge]').length===11);
    assert.equal(await page.locator('#properties select[name=to]').inputValue(),'FINISH');
    const planBefore=await page.evaluate(()=>JSON.stringify(ui.graph));
    await page.locator('#planningOpen').click();
    await page.waitForFunction(()=>!planning.busy&&document.querySelector('#planningDialog').open);
    await page.locator('#planningDemo').click();
    await page.waitForFunction(()=>!planning.busy&&planning.demo);
    await page.locator('#planFaces').fill('2,3');
    await page.locator('#planningRun').click();
    await page.waitForFunction(()=>planning.result?.scenarios.length===2&&!planning.busy);
    assert.deepEqual(await page.evaluate(()=>planning.result.scenarios.map(s=>s.duration)),[147,103]);
    assert.match(await page.locator('#planningDetails').textContent(),/工作面1 · 升压站工程/);
    assert.equal(await page.locator('.plan-face').first().locator('.plan-step').first().locator('.plan-gantt-row').count(),9);
    assert.equal(await page.locator('#applyFaceGroups').count(),0);
    assert.equal(await page.evaluate(()=>JSON.stringify(ui.graph)),planBefore);
    await page.screenshot({path:path.join(output,'19-工作面资源方案比选.png')});
    await page.locator('#planAllFaces').click();
    await page.locator('#planningRun').click();
    await page.waitForFunction(()=>planning.result?.scenarios.length===27&&!planning.busy);
    assert.equal(await page.evaluate(()=>planning.result.recommended),'faces-6');
    await page.locator('#planResources tr').first().locator('input[name=rate]').fill('');
    assert.equal(await page.locator('#planningExport').isDisabled(),true);
    await page.locator('#planningRun').click();
    await page.waitForFunction(()=>planning.result&&!planning.busy);
    assert.equal(await page.evaluate(()=>planning.result.recommended),null);
    assert.ok(await page.locator('#planningResults').textContent().then(t=>t.includes('成本未齐')));
    await page.locator('[data-planning-tab=durations]').click();
    const durationFile=path.join(workspace,'测试工期.txt');
    await fs.writeFile(durationFile,'[wind.blinding]\n名称=风机垫层\n工期=3\n来源=GUI测试输入\n[REF.R6]\n工程=substation\n名称=围墙垫层\n工期=3\n性质=工序候选\n[REF.R16]\n工程=substation\n名称=综合楼垫层\n工期=1\n性质=工序候选\n','utf8');
    await page.locator('#durationFile').setInputFiles(process.env.GRIDDRAFT_REFERENCE_DURATION_TXT||durationFile);
    await page.waitForFunction(()=>!planning.busy&&planning.catalog.catalog.records.some(r=>r.reference));
    assert.equal(await page.evaluate(()=>planning.catalog.catalog.records.filter(r=>r.reference).length),process.env.GRIDDRAFT_REFERENCE_DURATION_TXT?191:2);
    await page.locator('#durationSearch').fill('垫层');
    await page.screenshot({path:path.join(output,'20-工期TXT与来源条目.png')});
    await page.locator('#planningClose').click();
    await page.evaluate(async()=>{
      const demo=await api.planningDemo();
      await run(()=>display(demo.graph,{fresh:true,view:'auto',timeline:false,workTable:false}));
      await $('planningOpen').onclick();populateConstraints({...demo.config,faces:[2,3]});
    });
    await page.locator('[data-planning-tab=constraints]').click();
    await page.locator('#planningRun').click();
    await page.waitForFunction(()=>planning.result?.scenarios.length===2&&!planning.busy);
    await page.locator('#planningResults button').first().click();
    await page.locator('.plan-face').first().locator('.plan-step summary').first().click();
    await page.screenshot({path:path.join(output,'36-比选分组与逐台日期.png')});
    const inputs=await page.evaluate(()=>JSON.stringify([ui.graph.nodes,ui.graph.edges]));
    await page.locator('#applyFaceGroups').click();
    await page.waitForFunction(()=>!planning.busy);
    assert.ok(await page.evaluate(()=>!!ui.graph.workFaces),await page.locator('#planningStatus').textContent());
    assert.equal(await page.evaluate(()=>ui.summary.faces.filter(f=>f.type==='wind').length),2);
    assert.equal(await page.evaluate(()=>JSON.stringify([ui.graph.nodes,ui.graph.edges])),inputs);
    await page.locator('#undo').click();
    await page.waitForFunction(()=>!ui.busy&&!ui.graph.workFaces);
    assert.equal(await page.evaluate(()=>ui.summary.faces.filter(f=>f.type==='wind').length),3);
    assert.deepEqual(errors,[]);
    const result={readableWorkNames:true,locateFromThumbnail:true,presentation:true,foldedSerialWork:true,criticalSteps:true,minimap:true,draftStructure:true,workingFaceComparison:true,all27Candidates:true,unknownCostBlocksRecommendation:true,comparisonPreservesSource:true,durationTextImport:true,engineeringReference14Days:true,diagramRuleChecks:11,timeSheetChecks:5,pinnedBands:true,pinnedRuler:true,followNetwork:true,stageNavigation:true,largeType:true,excelImport:true,excelSurvivesRestart:true,adaptiveTimeLayout:true,flowingArrows:true,reducedMotion:true,repeatedModuleSummary:true,clickDrillDown:true,keyboardDrillDown:true,returnToSummary:true,projectIntake:true,moduleTemplates:true,unitScope:true,modelSettings:true,credentialsSurviveRestart:true,harnessDraft:true,fullNetworkEditing:true,
      groupedActivities:123,expandedActivities:699,independentMemberEdit:true,applyAndUndoFaceGroups:true,
      multiTurnContext:true,draftPreview:true,pluginPlaceholder:true,timeScaledNetwork:true,structuralNetwork:true,
      workTableRecalculates:true, guiTimeline:true, drawAndConnect:true, positionUndo:true, criticalPathDays:34};
    await fs.writeFile(path.join(output,'gui-verification.json'),JSON.stringify(result,null,2),'utf8');
    console.log(JSON.stringify(result));
  }finally{
    gateway.closeAllConnections();gateway.close();
    await browser?.close().catch(()=>{});
    if(subprocess.exitCode===null)spawnSync('taskkill',['/PID',String(subprocess.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
