'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict'),h=require('../src/project-home.cjs');
function fixture(version='1.0.0',guide='guide'){
  const entries=new Map([['GridDraft.exe',Buffer.from('launcher')],['程序/GridDraft-Desktop-'+version+'-x64.exe',Buffer.from('program-'+version)],['工期默认值.txt',Buffer.from('[wind.blinding]\n工期=3\n')],['说明/说明.txt',Buffer.from(guide)]]);
  const files=[...entries].map(([name,bytes])=>({path:name,size:bytes.length,sha256:h.sha(bytes),policy:name==='GridDraft.exe'||name.endsWith('默认值.txt')?'preserve':name.startsWith('程序/')?'program':'managed'}));
  return {manifest:{version:1,kind:'griddraft-project-bundle',appVersion:version,files},entries};
}
async function temporary(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft 项目测试 '));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
test('a complete project archive creates a launchable folder and preserves user content during updates',async t=>{
  const root=await temporary(t),first=await h.readArchive(await h.archiveProject(fixture()));
  await h.installDistribution(root,first);assert.equal((await h.readHome(root)).boot.appVersion,'1.0.0');
  await fs.writeFile(path.join(root,'工期默认值.txt'),'[wind.blinding]\n工期=7\n');
  await fs.writeFile(path.join(root,'说明/说明.txt'),'user guide');await fs.writeFile(path.join(root,'项目/用户计划.json'),'user project');
  let ready=false;const result=await h.installDistribution(root,fixture('1.1.0','new guide'),{onReady:async()=>{ready=true;}});
  assert.equal(ready,true);assert.equal((await h.readHome(root)).boot.appVersion,'1.1.0');
  assert.match(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8'),/工期=7/);
  assert.equal(await fs.readFile(path.join(root,'项目/用户计划.json'),'utf8'),'user project');
  assert.equal(await fs.readFile(path.join(root,'说明/说明.txt'),'utf8'),'user guide');
  assert.ok(result.references.includes('说明/更新参考/1.1.0/说明/说明.txt'));
  await assert.rejects(()=>h.installDistribution(root,fixture('1.0.0')),/版本较新/);
  assert.equal((await h.readHome(root)).boot.appVersion,'1.1.0');
});
test('a failed restart restores the previous version and modified attachments stay intact',async t=>{
  const root=await temporary(t);await h.installDistribution(root,fixture());
  await fs.writeFile(path.join(root,'工期默认值.txt'),'[wind.blinding]\n工期=9\n');
  await assert.rejects(()=>h.installDistribution(root,fixture('1.2.0'),{onReady:async()=>{throw Error('no ready handshake');}}),/启动未确认/);
  assert.equal((await h.readHome(root)).boot.appVersion,'1.0.0');assert.match(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8'),/工期=9/);
  assert.equal(await fs.stat(path.join(root,'程序/GridDraft-Desktop-1.2.0-x64.exe')).then(()=>true,()=>false),false);
});
test('corrupt archives, traversal paths, reserved filenames and symlink parents cannot install',async t=>{
  const root=await temporary(t),bad=fixture();bad.entries.set('工期默认值.txt',Buffer.from('corrupt'));
  await assert.rejects(()=>h.installDistribution(root,bad),/损坏/);
  assert.throws(()=>h.safe(root,'../outside'),/路径/);assert.throws(()=>h.projectFileName('../secret','.json'),/文件名/);assert.throws(()=>h.safe(root,'CON.txt'),/路径/);
  const JSZip=require('jszip'),zip=await JSZip.loadAsync(await h.archiveProject(fixture()));zip.file(h.PREFIX+'extra.exe','bad');
  await assert.rejects(async()=>h.readArchive(await zip.generateAsync({type:'nodebuffer'})),/未声明/);
  const external=await temporary(t);
  try{await fs.symlink(external,path.join(root,'配置'),'junction');}catch(error){if(['EPERM','EACCES'].includes(error.code))return;throw error;}
  await assert.rejects(()=>h.installDistribution(root,fixture()),/符号链接|重定向/);
  assert.deepEqual(await fs.readdir(external),[]);
});
test('fresh project seeding retains the existing private duration text',async t=>{
  const root=await temporary(t);await h.installDistribution(root,fixture(),{seedText:'[wind.blinding]\n工期=12\n'});
  assert.match(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8'),/12/);
});
test('an official managed launcher can receive a new icon while user duration files are preserved',async t=>{
  const root=await temporary(t);await h.installDistribution(root,fixture());const next=fixture('1.1.0'),bytes=Buffer.from('new-branded-launcher');
  next.entries.set('GridDraft.exe',bytes);Object.assign(next.manifest.files.find(f=>f.path==='GridDraft.exe'),{policy:'managed',sha256:h.sha(bytes),size:bytes.length});
  await h.installDistribution(root,next);assert.equal(await fs.readFile(path.join(root,'GridDraft.exe'),'utf8'),'new-branded-launcher');assert.match(await fs.readFile(path.join(root,'工期默认值.txt'),'utf8'),/工期=3/);
});
