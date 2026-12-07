'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createDurationStore}=require('../src/duration-store.cjs');
test('text file location survives restart, invalid imports preserve the file, and external edits are re-read',async t=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'GridDraft 工期 '));t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const seed=path.join(folder,'交付工期.txt');await fs.writeFile(seed,'[wind.blinding]\n工期=3\n');
  const store=createDurationStore(path.join(folder,'data'),seed);assert.equal((await store.read()).path,seed);
  await fs.writeFile(seed,'[wind.blinding]\n工期=4\n');assert.equal((await store.read()).catalog.records[0].days,4);
  const restarted=createDurationStore(path.join(folder,'data'));assert.equal((await restarted.read()).path,seed);
  await assert.rejects(()=>restarted.importBytes(Buffer.from('[wind.blinding]\n工期=bad')),/整数/);
  assert.equal((await restarted.read()).catalog.records[0].days,4);
  await restarted.importBytes(Buffer.from('\ufeff[wind.blinding]\n工期=7','utf16le'));
  assert.equal((await restarted.read()).catalog.records[0].days,7);
  assert.equal((await fs.readFile(seed,'utf8')).includes('工期=4'),true);
});
