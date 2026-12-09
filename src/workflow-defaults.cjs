'use strict';
const data=require('../data/workflow-defaults.json');
const catalogHash=require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex');
function records(){return data.records.map(r=>({...r,reference:false,role:'默认工序',source:data.source.file+' / '+r.sheet+'!'+r.cell+' / SHA256 '+data.source.sha256,context:r.stage+'；原始工期：'+(r.rawDuration??'空白')}));}
function templates(){
 const result={};for(const scope of ['wind','road','collector','substation']){
  const rows=data.records.filter(r=>r.scope===scope),steps=rows.map((r,i)=>({id:r.id,label:r.label,duration:r.days,estimated:r.days===null,after:i?[rows[i-1].id]:[],...(r.days===null?{}:{durationBasis:{key:r.key,days:r.days,source:data.source.file+' / '+r.sheet+'!'+r.cell+' / SHA256 '+data.source.sha256,referenceKey:null,catalogHash,mode:'default'}})}));
  const ready=steps.at(-1).id;if(scope==='wind')steps.push({id:'GRID',label:'机组并网许可完成',kind:'milestone',duration:0,estimated:false,after:[ready]});
  result[scope]={name:{wind:'风力发电机组工程',road:'场内交通工程',collector:'集电线路工程',substation:'升压站工程'}[scope],entry:steps[0].id,ready,finish:steps.at(-1).id,steps};
 }return result;
}
module.exports={source:data.source,records,templates};
