'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
const {launchAndConfirm,acknowledge}=require('../src/restart.cjs');
async function temporary(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft handoff '));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
test('restart is confirmed only by the matching version and renderer token',async t=>{
  const root=await temporary(t);let confirmed;
  const success=await launchAndConfirm({root,program:'fixture',version:'1.2.3',timeout:2000,launch:(_program,args)=>{confirmed=acknowledge({root,version:'1.2.3',args});return {unref(){},on(){}};}});
  await confirmed;assert.equal(success,true);assert.deepEqual(await fs.readdir(path.join(root,'更新')),[]);
  await assert.rejects(()=>acknowledge({root,version:'1.2.3',args:['--handoff-file='+path.join(root,'outside.json'),'--handoff-token=12345678-1234-1234-1234-123456789abc']}),/参数无效/);
});
test('restart timeout reports failure and removes only the handoff file',async t=>{
  const root=await temporary(t);await fs.writeFile(path.join(root,'用户资料.txt'),'keep');
  await assert.rejects(()=>launchAndConfirm({root,program:'fixture',version:'1.2.3',timeout:10,launch:()=>({unref(){},on(){}})}),/旧窗口将保留/);
  assert.equal(await fs.readFile(path.join(root,'用户资料.txt'),'utf8'),'keep');
});

test('Windows path aliases acknowledge the same real handoff and duplicate readiness is safe',async t=>{
 if(process.platform!=='win32')return t.skip('Windows path aliases');
 const root=await temporary(t),token=require('node:crypto').randomUUID(),file=path.join(root,'更新/启动确认-'+token+'.json');
 await fs.mkdir(path.dirname(file));await fs.writeFile(file,JSON.stringify({kind:'request',version:'1.2.3',token}));
 const args=['--handoff-file='+file.toUpperCase(),'--handoff-token='+token];
 await acknowledge({root,version:'1.2.3',args});await acknowledge({root,version:'1.2.3',args});
 assert.equal(JSON.parse(await fs.readFile(file,'utf8')).kind,'ready');
});
