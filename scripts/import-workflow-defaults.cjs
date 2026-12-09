'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),Excel=require('exceljs');
(async()=>{
 const file=process.argv[2];if(!file)throw Error('Provide the process breakdown workbook path.');
 const bytes=await fs.readFile(file),book=new Excel.Workbook();await book.xlsx.load(bytes);
 const source={file:path.basename(file),sha256:createHash('sha256').update(bytes).digest('hex')},records=[];
 const types=[['风力发电机组工程','wind'],['场内交通工程','road'],['集电线路工程','collector'],['升压站工程','substation']];
 for(const [name,scope] of types){const sheet=book.worksheets.find(s=>s.name.trim()===name);if(!sheet)throw Error('Missing '+name);let stage='';
  sheet.eachRow((row,r)=>{if(r<3)return;const seq=row.getCell(1).value,label=String(row.getCell(3).value??'').trim();if(!Number.isInteger(seq)||!label)return;
   stage=String(row.getCell(2).value??'').trim()||stage;const raw=row.getCell(4).value,days=typeof raw==='number'?raw:null;
   if(days!==null&&(!Number.isInteger(days*2)||days<0||days>100000))throw Error('Invalid duration '+sheet.name+'!D'+r);
   records.push({key:scope+'.P'+String(seq).padStart(2,'0'),scope,id:'P'+String(seq).padStart(2,'0'),label:label.replace(/^\d+[.．、]\s*/,''),stage,days,rawDuration:raw??null,sheet:sheet.name,row:r,cell:'D'+r});
  });
 }
 const output=process.argv[3]||path.join(__dirname,'../data/workflow-defaults.json');await fs.mkdir(path.dirname(output),{recursive:true});
 await fs.writeFile(output,JSON.stringify({version:1,kind:'workflow-defaults',source,records},null,2)+'\n');
 console.log(JSON.stringify({path:output,records:records.length,missing:records.filter(r=>r.days===null).length,source}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
