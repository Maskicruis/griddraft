'use strict';
const JSZip=require('jszip'),path=require('node:path');
const home=require('./project-home.cjs');
const CLI='工具/命令行/';
const required=['griddraft.cmd','node.exe','bin/griddraft.cjs','package.json','LICENSE.node.txt','data/workflow-defaults.json','node_modules/elkjs/package.json','node_modules/exceljs/package.json','node_modules/@deepseek-ai/dsh-agent/package.json'];
async function createCompleteArchive(projectBytes,cliBytes,{durationText}={}){
  // Consume the independently verified GUI and CLI artifacts. Never read user
  // settings or userData; a private TXT is supplied only for local delivery.
  const distribution=await home.readArchive(projectBytes),version=distribution.manifest.appVersion;
  if(cliBytes.length>256*1024*1024)throw Error('命令行压缩包过大。');
  const cli=await JSZip.loadAsync(cliBytes),files=Object.values(cli.files).filter(f=>!f.dir);
  if(files.length>30000)throw Error('命令行包文件数过多。');
  let total=0;const seen=new Set();
  for(const file of files){home.safe(path.resolve('.'),file.name);const name=file.name.toLowerCase();if(seen.has(name)||file.unsafeOriginalName&&file.unsafeOriginalName!==file.name||(Number(file.unixPermissions)&0o170000)===0o120000)throw Error('命令行包含重复或不安全的路径。');seen.add(name);total+=file._data?.uncompressedSize??0;}
  if(total>1024*1024*1024||required.some(name=>!cli.file(name)))throw Error('命令行包不完整或展开内容过大。');
  if(cli.file('package.json')._data?.uncompressedSize>64*1024)throw Error('命令行版本文件过大。');
  if(JSON.parse(await cli.file('package.json').async('string')).version!==version)throw Error('桌面程序与命令行版本不一致。');
  if(durationText!==undefined)require('./durations.cjs').parseDurations(durationText);
  const zip=new JSZip(),checks=[];
  function add(relative,bytes,compression='DEFLATE'){
    zip.file(home.PREFIX+relative,bytes,{compression,compressionOptions:{level:6}});
    checks.push({path:relative,size:bytes.length,sha256:home.sha(bytes)});
  }
  for(const [relative,bytes] of distribution.entries)add(relative,relative==='工期默认值.txt'&&durationText!==undefined?Buffer.from(durationText):bytes,relative.endsWith('.exe')?'STORE':'DEFLATE');
  for(const [relative,bytes] of Object.entries(home.metadata(distribution.manifest)))add(relative,bytes);
  for(const file of files)add(CLI+file.name,await file.async('nodebuffer'));
  const guide='GridDraft V'+version+' 完整交付包\r\n\r\n1. 将整个压缩包解压到本地文件夹。\r\n2. 双击本目录 GridDraft.exe，保留旁边的程序、配置、工期TXT、示例及说明文件夹。\r\n3. 命令行入口：工具\\命令行\\griddraft.cmd，已自带Node.js和所需依赖，无需另装Node.js或运行npm。\r\n   示例：工具\\命令行\\griddraft.cmd --version\r\n4. AI对话：设置 → 模型配置，填写自己的API地址、支持工具调用的模型ID和密钥，测试后保存。调用在线模型需要网络；密钥不在交付包中。\r\n5. 项目保存到“项目”，SVG及计算结果放入“导出”；资料可放入“导入”。\r\n6. '+(durationText!==undefined?'本地包已带入已有工期TXT，保留来源及待填条目。':'公开包内置全流程表的92项默认工序与工期，其中12项保留待填写；实际项目资料可继续导入。')+'\r\n\r\n无需单独下载其他程序附件。详细说明见“说明”目录。\r\n';
  add('开始使用.txt',Buffer.from(guide));
  for(const dir of ['项目','导入','导出','更新','配置/工期历史'])zip.folder(home.PREFIX+dir);
  zip.file(home.PREFIX+'完整交付清单.json',JSON.stringify({kind:'griddraft-complete-delivery',version:1,appVersion:version,desktop:'GridDraft.exe',cli:CLI+'griddraft.cmd',durationSource:durationText===undefined?'public-template':'local-reference',files:checks},null,2)+'\n',{compression:'DEFLATE'});
  return {version,zip,fileCount:checks.length};
}
module.exports={createCompleteArchive};
