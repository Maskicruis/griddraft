'use strict';

const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {normalize}=require('./engine.cjs');
const {buildSummary,renderSummary}=require('./summary.cjs');
const {buildNetwork,renderNetwork}=require('./aoa.cjs');
const {unitGraph,types}=require('./project.cjs');

// Only pass the diagrams and the fields needed for reading. In particular, do
// not embed the project description, source workbook, costs or agent settings.
async function createPresentation(input,{networkView='logic',unit}={}){
  const graph=normalize(input),pages=[];
  const units=new Map(graph.nodes.filter(n=>n.unit).map(n=>[n.unit,n.unitType]));
  if(!unit&&units.size&&(units.size>1||networkView==='summary')){
    const summary=buildSummary(graph,{allowDraft:true});
    pages.push({name:'模块总览',summary:true,missing:summary.missing,duration:summary.duration,
      estimated:summary.estimatedCount,svg:await renderSummary(summary,{present:true}),
      items:summary.nodes.filter(n=>n.kind==='module').map(n=>({
        id:n.id,unit:n.units[0],name:n.label,range:n.units[0]+(n.units.length>1?' – '+n.units.at(-1):''),
        info:n.first+(n.first===n.last?'':' → '+n.last),
        target:n.sourceIds.find(id=>graph.nodes.find(t=>t.id===id)?.kind!=='milestone')||n.sourceIds[0]
      }))});
  }
  const primary=pages.length;
  function diagram(source,scope){
    const network=buildNetwork(source,{allowDraft:true});
    const items=network.arrows.filter(a=>a.activityId).sort((a,b)=>
      (a.earlyStart??0)-(b.earlyStart??0)||a.from-b.from||a.to-b.to)
      .map(a=>({id:a.activityId,name:a.label,from:a.from,to:a.to,days:a.duration,
        critical:a.critical,es:a.earlyStart,ef:a.earlyFinish,tf:a.totalFloat}));
    const page={name:scope?scope+' · '+types[units.get(scope)]:'全项目网络',unit:scope,items,
      duration:network.duration,estimated:network.estimatedCount,missing:network.missing,
      markers:network.events.flatMap(e=>e.milestones.map(m=>({...m,event:e.id}))),
      svg:renderNetwork(network,{unit:scope,view:'logic',present:true,viewport:{width:1392,height:680}})};
    if(!network.draft)page.time=renderNetwork(network,{unit:scope,view:'time',present:true,viewport:{width:1320,height:680}});
    pages.push(page);
  }
  diagram(graph,unit);
  if(!unit&&primary)for(const key of units.keys())diagram(unitGraph(graph,key),key);
  return {title:graph.title,initial:networkView==='summary'?0:primary,timed:networkView==='time',pages};
}

function presentationHtml(deck){
  const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
  const script=source('reader.js')+"\nGridReader.mount(document.querySelector('.gd-reader'),JSON.parse(document.getElementById('pages').textContent));";
  const hash=crypto.createHash('sha256').update(script).digest('base64');
  const data=JSON.stringify(deck).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'sha256-'+hash+'\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>GridDraft · 网络图演示</title><style>body{margin:0}'+source('reader.css')+'</style></head>'+
    '<body><section class="gd-reader" aria-label="网络图演示"></section>'+
    '<script type="application/json" id="pages">'+data+'</script><script>'+script+'</script></body></html>\n';
}
module.exports={createPresentation,presentationHtml};
