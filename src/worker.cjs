'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {render,normalize,cpm}=require('./engine.cjs');
const {buildNetwork,renderNetwork}=require('./aoa.cjs');
const {unitGraph}=require('./project.cjs');
const {buildSummary,renderSummary}=require('./summary.cjs');
const {makeFaceNetwork}=require('./face-view.cjs');
const {auditNetwork}=require('./network-audit.cjs');
async function draw(){
  const {graph,options}=workerData;
  const source=normalize(graph),visible=options.unit?unitGraph(source,options.unit):source;
  if(options.presentation){
    const {createPresentation,presentationHtml}=require('./presentation.cjs');
    const deck=await createPresentation(visible,options);
    return options.presentation==='html'?presentationHtml(deck):deck;
  }
  if(['summary','auto'].includes(options.networkView)&&!options.unit){
    const summary=buildSummary(source,{allowDraft:true});
    if(options.networkView==='summary'||summary.repeatedGroups||summary.groups.length>1&&source.nodes.length>60)
      return {graph:source,summary,analysis:summary.draft?null:cpm(source),svg:await renderSummary(summary,{relations:options.relations,animated:options.animated,embedMotionStyle:false})};
  }
  if(!options.networkView){
    const result=await render(visible,options);
    if(options.unit){
      const {edit}=require('./engine.cjs');
      result.graph=edit(source,result.graph.nodes.map(node=>({op:'put-node',node})));
    }
    return result;
  }
  const original=buildNetwork(visible,{allowDraft:options.networkView!=='time'});
  const summary=!options.unit&&visible.nodes.some(n=>n.unit)?buildSummary(visible,{allowDraft:true}):null;
  const faces=summary?.faces.some(f=>f.units.length>1)?summary.faces:null;
  const network=faces&&options.fold?makeFaceNetwork(visible,summary):original;
  let sheet;
  const svg=renderNetwork(network,{unit:options.unit,view:options.networkView==='auto'?'logic':options.networkView,
    viewport:options.viewport,animated:options.animated,embedMotionStyle:false,inspect:value=>sheet=value});
  return {graph:source,network,faces,audit:auditNetwork(visible,original,{sheet}),analysis:network.draft?null:cpm(visible),svg};
}
draw().then(result=>parentPort.postMessage({result}),
  error=>parentPort.postMessage({error:error.message,code:error.code}));
