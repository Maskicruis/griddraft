'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{pipeline}=require('node:stream/promises');
const {createCompleteArchive}=require('../src/complete-package.cjs'),version=require('../package.json').version;
(async()=>{
  const input=path.resolve(process.argv[2]||'dist'),output=path.resolve(process.argv[3]||input),local=process.argv[4];
  const bytes=await Promise.all([fs.readFile(path.join(input,'GridDraft-Project-'+version+'-windows-x64.zip')),fs.readFile(path.join(input,'GridDraft-CLI-'+version+'-windows-x64.zip'))]);
  const complete=await createCompleteArchive(...bytes,local?{durationText:await fs.readFile(local,'utf8')}:{});
  await fs.mkdir(output,{recursive:true});const name=local?'GridDraft-完整交付包-'+version+'-本地资料版.zip':'GridDraft-All-in-One-'+version+'-windows-x64.zip';
  const target=path.join(output,name),temp=target+'.partial';
  try{await pipeline(complete.zip.generateNodeStream({type:'nodebuffer',streamFiles:true}),require('node:fs').createWriteStream(temp,{flags:'wx'}));await fs.rename(temp,target);}finally{await fs.rm(temp,{force:true});}
  console.log(JSON.stringify({path:target,version:complete.version,files:complete.fileCount,size:(await fs.stat(target)).size,local:Boolean(local)}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
