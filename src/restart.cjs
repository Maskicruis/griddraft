'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process'),{randomUUID}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises');
const home=require('./project-home.cjs');
async function launchAndConfirm({root,program,version,document,timeout=60000,launch=spawn}){
  const token=randomUUID(),file=await home.protectedPath(root,'更新/启动确认-'+token+'.json');
  await home.atomic(file,JSON.stringify({kind:'request',version,token,document:document??null}));
  let failure,child;
  try{
    child=launch(program,['--project-root='+root,'--handoff-file='+file,'--handoff-token='+token,...(document?['--restore-document='+document]:[])],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});
    child?.on?.('error',error=>{failure=error;});child?.unref?.();
    const until=Date.now()+timeout;
    while(Date.now()<until){
      if(failure)throw failure;
      const current=JSON.parse(await fs.readFile(file,'utf8'));
      if(current.kind==='ready'&&current.version===version&&current.token===token)return true;
      await sleep(250);
    }
    throw Error('等待新版窗口就绪超时，旧窗口将保留。');
  }catch(error){if(child?.pid){if(process.platform==='win32')require('node:child_process').spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill?.();}throw error;}
  finally{await fs.rm(file,{force:true});}
}
async function acknowledge({root,version,args}){
  const file=args.find(a=>a.startsWith('--handoff-file='))?.slice(15),token=args.find(a=>a.startsWith('--handoff-token='))?.slice(16);
  if(!file&&!token)return;
  if(!root||!token||!/^[a-f0-9-]{36}$/.test(token)||path.resolve(file)!==path.resolve(await home.protectedPath(root,'更新/启动确认-'+token+'.json')))throw Error('启动确认参数无效。');
  const request=JSON.parse(await fs.readFile(file,'utf8'));
  if(request.kind!=='request'||request.version!==version||request.token!==token)throw Error('更新启动确认已过期或版本不符。');
  await home.atomic(file,JSON.stringify({kind:'ready',version,token}));
}
module.exports={launchAndConfirm,acknowledge};
