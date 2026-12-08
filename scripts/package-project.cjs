'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),home=require('../src/project-home.cjs'),version=require('../package.json').version;
(async()=>{
  const root=path.resolve(__dirname,'..'),output=path.resolve(process.argv[2]||'dist');await fs.mkdir(output,{recursive:true});
  const data=await home.distribution({version,sourceRoot:root,executable:path.join(output,'GridDraft-Desktop-'+version+'-x64.exe'),launcher:path.join(root,'build-assets/GridDraft.exe')});
  const archive=await home.archiveProject(data),target=path.join(output,'GridDraft-Project-'+version+'-windows-x64.zip');
  await fs.writeFile(target,archive);console.log(target);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
