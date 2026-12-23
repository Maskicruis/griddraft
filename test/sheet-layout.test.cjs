'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {generateProject,unitGraph}=require('../src/project.cjs');
const {buildNetwork,renderNetwork}=require('../src/aoa.cjs');
const {auditNetwork}=require('../src/network-audit.cjs');
const {geometry}=require('../src/sheet-layout.cjs');
const {drawingRoutes}=require('../src/network-route.cjs');
const {inspectSheet,checkDrawing}=require('../src/sheet-check.cjs');
const reference=require('../examples/engineering-reference.json');
const example=require('../examples/fuyu-demo.json');

test('short time-scaled diagrams fit a reading-size canvas without changing time or work count',()=>{
  for(const [source,days,rows] of [[example,34,2],[reference,14,3]]){
    const net=buildNetwork(source);
    for(const width of [900,1060,1153,1280,1440,1920]){
      const viewport={width,height:620};
      const sheet=geometry(net,{viewport});
      assert.ok(sheet.width<=width && sheet.height<=viewport.height);
      assert.equal(sheet.bands.length,rows);
      assert.equal(sheet.labels.size,source.nodes.filter(n=>n.kind!=='milestone').length);
      assert.ok(Math.abs((sheet.locations.get(net.finish).x-sheet.locations.get(net.start).x)/sheet.scale-days)<1e-7);
      let inspected;
      const svg=renderNetwork(net,{viewport,inspect:result=>inspected=result});
      assert.equal(inspected.ok,true,JSON.stringify(inspected.findings));
      assert.equal(inspected.checks.length,5);
      assert.match(svg,/font-size="20" font-weight="600"/);
      assert.ok(svg.includes('>D'+days+'</text>'));
    }
  }
});

test('all four disciplines use the catalog sections, keep 12 blanks, and resume from the real event',()=>{
  const {graph}=generateProject({version:1,name:'四个专业',units:['wind','road','collector','substation'].map(type=>({type,count:1}))});
  for(const [unit,count,stages,missing] of [['WT01',24,7,3],['RD01',17,5,3],['CL01',21,6,4],['SS01',30,6,2]]){
    const source=unitGraph(graph,unit),net=buildNetwork(source,{allowDraft:true});
    assert.equal(net.arrows.length,count);
    assert.equal(net.missing,missing);
    assert.equal(new Set(net.arrows.map(a=>a.stage)).size,stages);
    const opts={unit,view:'logic',viewport:{width:930,height:580}};
    let inspected;
    const svg=renderNetwork(net,{...opts,inspect:result=>inspected=result});
    assert.deepEqual(inspected,checkDrawing(net,opts));
    assert.ok(inspected.ok,JSON.stringify(inspected.findings));
    assert.equal((svg.match(/data-event=/g)||[]).length,net.events.length);
    assert.equal((svg.match(/>待填写<\/text>/g)||[]).length,missing);
    const sheet=geometry(net,opts);
    for(const a of net.arrows){
      const link=sheet.resume.get(a.id);
      if(link)assert.equal(a.from,link.event);
    }
    assert.equal(sheet.resume.size,sheet.bands.length-1);
    assert.doesNotMatch(svg,/data-ruler=|data-critical="true"/);
  }
});

test('27 turbines, one station and the collector group preserve full precedence with no invented time',()=>{
  const {graph}=generateProject(require('../examples/project-brief.json'));
  const before=JSON.stringify(graph);
  const report=auditNetwork(graph);
  assert.equal(report.activities,699);
  assert.equal(report.missing.length,87);
  assert.equal(report.status,'draft-checked');
  assert.equal(report.checks.length,8);
  assert.equal(report.redundantLinks,30);
  assert.ok(report.checks.every(c=>c.ok));
  assert.ok(report.drawing.ok);
  assert.equal(report.drawing.checks.length,4);
  assert.equal(report.duration,undefined);
  assert.deepEqual(report.criticalActivities,[]);
  assert.equal(JSON.stringify(graph),before);
});

test('transitive reduction never discards a direct positive lag, including half days',()=>{
  const graph={version:1,title:'等待试算',nodes:['A','B','C'].map(id=>({id,label:id,duration:.5})),
    edges:[{id:'ab',from:'A',to:'B'},{id:'bc',from:'B',to:'C'},{id:'ac',from:'A',to:'C'}]};
  const before=auditNetwork(graph);
  assert.equal(before.redundantLinks,1);
  assert.equal(before.duration,1.5);
  graph.edges[2].lag=2.5;
  const net=buildNetwork(graph),after=auditNetwork(graph,net);
  assert.equal(after.redundantLinks,0);
  assert.equal(after.duration,3.5);
  assert.equal(net.arrows.filter(a=>a.kind==='lag'&&a.duration===2.5).length,1);
  assert.ok(after.drawing.ok);
  assert.match(renderNetwork(net),/>D3\.5<\/text>/);
});

test('event time and critical continuity checks reject inconsistent results independently of layout',()=>{
  const n=buildNetwork(reference);
  n.events[1].late+=1;
  assert.equal(auditNetwork(reference,n).checks.find(c=>c.id==='event-times').ok,false);
  const other=buildNetwork(reference);
  other.arrows.find(a=>a.activityId==='G').critical=false;
  assert.equal(auditNetwork(reference,other).checks.find(c=>c.id==='critical-continuity').ok,false);
});

test('the geometric audit flags text on a line, a non-proportional clock and a detached arrow',()=>{
  const net=buildNetwork(reference),layout=geometry(net),a=net.arrows.find(a=>a.activityId==='G');
  layout.labels.get(a.id).top=layout.routeY.get(a.id)-12;
  layout.locations.get(a.from).x+=5;
  const routing=drawingRoutes(net,layout);
  routing.routes.get(a.id)[0].x+=6;
  const result=inspectSheet(net,layout,routing,true);
  for(const id of ['annotation','line-text','clock','line-event'])
    assert.ok(result.findings.some(f=>f.check===id&&f.work==='G'),id);
});

test('common-day joins enter vertically, including the 27 parallel work fronts',()=>{
  const {planSheet}=require('../src/sheet-check.cjs');
  const net=buildNetwork(require('../examples/workfaces-demo.json'));
  const result=planSheet(net);
  assert.ok(result.audit.ok,JSON.stringify(result.audit.findings));
  let sameDay=0;
  for(const a of net.arrows){
    const chain=result.routing.routes.get(a.id);
    if(chain[0].x===chain.at(-1).x){
      assert.equal(chain.at(-2).x,chain.at(-1).x);
      sameDay++;
    }
  }
  assert.ok(sameDay>=25);
});

test('repeatable stress cases with forks, joins, fractional work, disconnected tasks and positive lags',()=>{
  for(const [initial,count] of [[447,180],[2026,400]]){
    let seed=initial;
    const r=()=> (seed=16807*seed%2147483647)/2147483647;
    for(let trial=0;trial<count;trial++){
      const length=3+Math.floor(12*r()),edges=[];
      const nodes=Array.from({length},(_,i)=>({
        id:'T'+i,label:['钻孔灌注桩施工','主变压器安装','砼','场区道路开挖与清表'][i%4],duration:.5+Math.floor(12*r())
      }));
      for(let i=1;i<length;i++)for(let j=0;j<i;j++)if(r()<.24)
        edges.push({id:'E'+i+'_'+j,from:'T'+j,to:'T'+i,lag:r()<.08?1:0});
      const source={version:1,title:'检验',nodes,edges},net=buildNetwork(source);
      const report=auditNetwork(source,net),logic=checkDrawing(net,{view:'logic'});
      const key=initial+' / '+trial;
      assert.equal(report.status,'checks-passed',key);
      assert.ok(report.drawing.ok,key+' '+JSON.stringify(report.drawing.findings));
      assert.ok(logic.ok,key+' '+JSON.stringify(logic.findings));
    }
  }
});
