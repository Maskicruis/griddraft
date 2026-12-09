'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),JSZip=require('jszip'),home=require('../src/project-home.cjs'),{createCompleteArchive}=require('../src/complete-package.cjs');
async function fixture(cliVersion='1.0.0'){
 const entries=new Map([['GridDraft.exe',Buffer.from('launcher')],['程序/GridDraft-Desktop-1.0.0-x64.exe',Buffer.from('desktop')],['工期默认值.txt',Buffer.from('[wind.blinding]\n工期=待填写\n')]]);
 const manifest={version:1,kind:'griddraft-project-bundle',appVersion:'1.0.0',files:[...entries].map(([path,bytes])=>({path,sha256:home.sha(bytes),size:bytes.length,policy:path.startsWith('程序/')?'program':'preserve'}))};
 const cli=new JSZip();for(const p of ['griddraft.cmd','node.exe','bin/griddraft.cjs','LICENSE.node.txt','data/workflow-defaults.json','node_modules/elkjs/package.json','node_modules/exceljs/package.json','node_modules/@deepseek-ai/dsh-agent/package.json'])cli.file(p,'runtime');cli.file('package.json',JSON.stringify({version:cliVersion}));
 return [await home.archiveProject({manifest,entries}),await cli.generateAsync({type:'nodebuffer'})];
}
test('one archive contains the desktop, directly usable CLI runtime and private TXT only when explicitly supplied',async()=>{
 const inputs=await fixture(),publicPackage=await createCompleteArchive(...inputs),publicZip=await JSZip.loadAsync(await publicPackage.zip.generateAsync({type:'nodebuffer'}));
 assert.ok(publicZip.file(home.PREFIX+'GridDraft.exe'));assert.ok(publicZip.file(home.PREFIX+'工具/命令行/node.exe'));assert.ok(publicZip.file(home.PREFIX+'工具/命令行/griddraft.cmd'));
 assert.ok(!Object.keys(publicZip.files).some(p=>p.endsWith('.zip')));
 assert.match(await publicZip.file(home.PREFIX+'工期默认值.txt').async('string'),/待填写/);
 const privateText='[wind.blinding]\n工期=5\n来源=private\n',local=await createCompleteArchive(...inputs,{durationText:privateText});
 assert.equal(await local.zip.file(home.PREFIX+'工期默认值.txt').async('string'),privateText);
 assert.equal(JSON.parse(await publicZip.file(home.PREFIX+'完整交付清单.json').async('string')).durationSource,'public-template');
});
test('all-in-one packaging refuses missing engines and mismatched CLI versions',async()=>{
 await assert.rejects(async()=>createCompleteArchive(...await fixture('1.1.0')),/版本不一致/);
 const inputs=await fixture(),cli=await JSZip.loadAsync(inputs[1]);cli.remove('node.exe');
 await assert.rejects(async()=>createCompleteArchive(inputs[0],await cli.generateAsync({type:'nodebuffer'})),/不完整/);
});
