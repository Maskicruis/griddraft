'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {buildNetwork,renderNetwork}=require('../src/aoa.cjs');
const {logicGeometry,timeGeometry}=require('../src/time-layout.cjs');
const {createPresentation,presentationHtml}=require('../src/presentation.cjs');
const {buildSummary}=require('../src/summary.cjs');
const {generateProject,unitGraph}=require('../src/project.cjs');
const {validateAction}=require('../src/interface-actions.cjs');
const demo=require('../examples/fuyu-demo.json');
const brief=require('../examples/project-brief.json');

test('the unfilled 27-turbine plan opens as a navigable summary with no inferred times',async()=>{
  const graph=generateProject(brief).graph,original=JSON.stringify(graph);
  const summary=buildSummary(graph,{allowDraft:true});
  assert.equal(summary.missing,87);
  assert.equal(summary.groups.find(g=>g.type==='wind').units.length,27);
  assert.ok(summary.nodes.every(n=>n.es===undefined&&n.critical===undefined));
  const deck=await createPresentation(graph,{networkView:'summary'});
  assert.equal(deck.pages.length,31);
  assert.equal(deck.pages[deck.initial].summary,true);
  assert.equal(deck.pages[1].items.length,699);
  for(const page of deck.pages){
    assert.equal(page.duration,undefined);
    assert.equal(page.time,undefined);
    assert.doesNotMatch(page.svg,/NaN|undefined|data-critical="true"|D[0-9]+–D[0-9]+/);
  }
  for(const item of deck.pages[0].items){
    const detail=deck.pages.find(p=>p.unit===item.unit);
    assert.ok(detail.items.concat(detail.markers).some(n=>n.id===item.target));
  }
  assert.equal(JSON.stringify(graph),original);
});

test('logic drafts retain blanks and half days without silently enabling CPM, time scale or cycles',()=>{
  const graph=unitGraph(generateProject(brief).graph,'WT01');
  const draft=buildNetwork(graph,{allowDraft:true});
  assert.equal(draft.draft,true);
  assert.equal(draft.missing,3);
  assert.equal(draft.arrows.find(a=>a.activityId==='WT01.P05').duration,.5);
  assert.equal(draft.arrows.find(a=>a.activityId==='WT01.P01').duration,undefined);
  assert.ok(draft.arrows.every(a=>a.earlyStart===undefined&&a.totalFloat===undefined&&a.critical===undefined));
  assert.throws(()=>renderNetwork(draft),{code:'MISSING_DURATION'});
  assert.throws(()=>buildNetwork(graph),{code:'MISSING_DURATION'});
  const svg=renderNetwork(draft,{view:'logic',unit:'WT01'});
  assert.equal((svg.match(/>待填写<\/text>/g)||[]).length,3);
  assert.match(svg,/>0.5天</);
  assert.match(svg,/未计算总工期与关键线路/);
  graph.edges.push({id:'cycle',from:'WT01.P24',to:'WT01.P01'});
  assert.throws(()=>buildNetwork(graph,{allowDraft:true}),{code:'CYCLE'});
  assert.throws(()=>buildSummary(graph,{allowDraft:true}),{code:'CYCLE'});
});

test('long serial runs use one event per number with explicit continuations, not hidden or merged work',()=>{
  const graph=generateProject(brief).graph;
  for(const unit of ['WT01','SS01','CL01']){
    const net=buildNetwork(unitGraph(graph,unit),{allowDraft:true});
    for(const width of [680,960,1400,1920]){
      const layout=logicGeometry(net,{viewport:{width,height:680}});
      const svg=renderNetwork(net,{view:'logic',viewport:{width,height:680}});
      assert.ok(layout.resume.size>0);
      assert.ok(layout.width<=Math.max(800,width));
      assert.equal((svg.match(/data-event=/g)||[]).length,net.events.length);
      assert.equal((svg.match(/data-resume=/g)||[]).length,layout.resume.size);
      assert.equal((svg.match(/data-label-for=/g)||[]).length,net.arrows.length);
      assert.ok(svg.includes('font-size="17"')&&svg.includes('font-size="16"'));
      for(const arrow of net.arrows){
        const start=layout.resume.get(arrow.id)??layout.locations.get(arrow.from);
        const finish=layout.locations.get(arrow.to),box=layout.labels.get(arrow.id);
        if(start.event)assert.equal(start.event,arrow.from);
        assert.equal(start.y,finish.y);
        assert.ok(box.left>=start.x+24&&box.left+box.width<=finish.x-24);
        assert.equal(box.lines.join(''),arrow.label);
      }
    }
  }
});

test('branches and time drawings stay continuous, preserving schedule and typography',async()=>{
  const net=buildNetwork(demo);
  for(const geom of [logicGeometry,timeGeometry]){
    const layout=geom(net);
    assert.ok(!layout.resume);
    for(const a of net.arrows)assert.ok(layout.locations.get(a.from).x<=layout.locations.get(a.to).x);
  }
  const deck=await createPresentation(demo,{networkView:'time'}),page=deck.pages[0];
  assert.equal(deck.timed,true);
  assert.equal(page.duration,34);
  assert.equal(page.items.filter(a=>a.critical).length,4);
  assert.match(page.time,/data-layout="adaptive-time"/);
  assert.doesNotMatch(page.time,/data-resume=/);
  assert.match(page.svg,/data-layout="adaptive-logic"/);
  const serial={version:1,title:'连续时标',nodes:Array.from({length:16},(_,i)=>({id:'N'+i,label:'测量放线',duration:.5})),
    edges:Array.from({length:15},(_,i)=>({id:'E'+i,from:'N'+i,to:'N'+(i+1)}))};
  const network=buildNetwork(serial),layout=timeGeometry(network);
  assert.equal(layout.resume,undefined);
  for(const event of network.events)assert.equal(layout.locations.get(event.id).x,layout.margin+event.early*layout.scale);
});

test('standalone HTML contains only the presentation, safely encoded, and uses a matching offline script digest',async()=>{
  const graph=generateProject({...brief,description:'PRIVATE_SOURCE_NEVER_EXPOSE',name:'</script><aside>示例 & <test>'}).graph;
  const html=presentationHtml(await createPresentation(unitGraph(graph,'SS01'),{unit:'SS01'}));
  assert.doesNotMatch(html,/PRIVATE_SOURCE_NEVER_EXPOSE|WT01|<aside>|<script src=|<link rel=/);
  const data=JSON.parse(html.match(/id="pages">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.pages.length,1);
  assert.equal(data.pages[0].unit,'SS01');
  const unsafe=presentationHtml(await createPresentation({...demo,title:'<script>window.x=1</script>'}));
  assert.doesNotMatch(unsafe,/<script>window.x/);
  const script=html.match(/<script>([\s\S]+)<\/script>/)[1];
  assert.ok(html.includes('sha256-'+createHash('sha256').update(script).digest('base64')));
});

test('desktop actions and CLI provide the same read-only presentation choices',()=>{
  assert.equal(validateAction({action:'export_html',filename:'工程网络'},demo).filename,'工程网络.html');
  assert.throws(()=>validateAction({action:'export_html',filename:'../outside'},demo));
  for(const action of ['present','readable'])assert.equal(validateAction({action},demo).action,action);
  const invoke=(args,input)=>spawnSync(process.execPath,['bin/griddraft.cjs',...args],{input:JSON.stringify(input),encoding:'utf8',windowsHide:true});
  const html=invoke(['network','-','--format','html'],demo);
  assert.equal(html.status,0,html.stderr);
  assert.match(html.stdout,/GridReader.mount/);
  const partial=invoke(['project','-','--format','svg','--view','logic'],{...brief,units:[{type:'wind',count:1}]});
  assert.equal(partial.status,0,partial.stderr);
  assert.match(partial.stdout,/待填写/);
  const timed=invoke(['project','-','--format','svg','--view','time'],{...brief,units:[{type:'wind',count:1}]});
  assert.equal(timed.status,1);
  assert.equal(JSON.parse(timed.stderr).error.code,'MISSING_DURATION');
});
