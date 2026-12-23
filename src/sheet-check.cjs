'use strict';
const {drawingRoutes}=require('./network-route.cjs');
const {geometry,displayNetwork}=require('./sheet-layout.cjs');

// Test the actual positioned drawing, independent of source-network checks.
// All positions are in SVG units. Text bounds use conservative glyph metrics.
function inspectSheet(network,layout,routing,timed){
  const {labels,locations,routeY,radius}=layout;
  const {routes,obstacles,vertical,horizontal,bridges}=routing;
  const nodes=obstacles.filter(o=>typeof o.id==='number'),text=obstacles.filter(o=>typeof o.id==='string');
  const checks=[],findings=[];
  function check(id,label,run){
    const failures=new Set();
    run((key)=>failures.add(key));
    checks.push({id,label,ok:!failures.size,count:failures.size});
    for(const ref of [...failures].slice(0,6)){
      const a=network.arrows.find(a=>a.id===ref);
      findings.push({check:id,ref,...(a?{pair:a.from+'–'+a.to,work:a.activityId||null,label:a.label}:{})});
    }
  }
  check('annotation','名称在箭线上方，工期在下方，文字完整',fail=>{
    for(const a of network.arrows)if(a.kind!=='dummy'){
      const b=labels.get(a.id),y=routeY.get(a.id);
      if(!b||b.lines.join('')!==a.label||b.top+b.height>=y||b.durationY<=y||b.left<0||b.left+b.width>layout.width||b.duration!==a.duration)fail(a.id);
    }
  });
  check('clearance','工序文字及工期与其他标注、事件圆分离',fail=>{
    for(let i=0;i<text.length;i++){
      const r=text[i];
      for(let j=i+1;j<text.length;j++){
        const q=text[j];
        if(q.id!==r.id&&r.left<q.right&&r.right>q.left&&r.top<q.bottom&&r.bottom>q.top)fail(r.id);
      }
      for(const [id,p] of locations){
        const dx=Math.max(r.left-p.x,p.x-r.right,0),dy=Math.max(r.top-p.y,p.y-r.bottom,0);
        if(Math.hypot(dx,dy)<radius)fail(r.id);
      }
    }
  });
  check('line-text','箭线避开工作文字及工期',fail=>{
    for(const r of text)if(vertical.some(v=>v.x>r.left&&v.x<r.right&&v.bottom>r.top&&v.top<r.bottom)||
        horizontal.some(h=>h.y>r.top&&h.y<r.bottom&&h.left<r.right&&h.right>r.left))fail(r.id);
  });
  check('line-event','箭线避开无关的事件圆，端点与编号一致',fail=>{
    for(const a of network.arrows){
      const chain=routes.get(a.id),from=layout.resume?.get(a.id)??locations.get(a.from),to=locations.get(a.to);
      if(!chain||chain.length<2||chain[0].x!==from.x||chain[0].y!==from.y||chain.at(-1).x!==to.x||chain.at(-1).y!==to.y)fail(a.id);
      for(const q of nodes)if(q.id!==a.from&&q.id!==a.to){
        const p=locations.get(q.id);
        for(let i=1;i<chain.length;i++){
          const u=chain[i-1],v=chain[i];
          const dx=Math.max(0,Math.min(u.x,v.x)-p.x,p.x-Math.max(u.x,v.x));
          const dy=Math.max(0,Math.min(u.y,v.y)-p.y,p.y-Math.max(u.y,v.y));
          if(Math.hypot(dx,dy)<radius+1){fail(a.id);break;}
        }
      }
    }
  });
  if(timed)check('clock','事件横坐标与最早时间成正比，波形对应自由时差',fail=>{
    for(const a of network.arrows){
      const u=locations.get(a.from),v=locations.get(a.to);
      const points=routes.get(a.id);
      if(!points?.length){fail(a.id);continue;}
      // Detours around intervening circles have no time projection when
      // both events fall on the same date. The arrow still enters vertically.
      const sameTime=u.x===v.x;
      const finish=layout.margin+layout.scale*a.earlyFinish;
      let straight=0,wave=0;
      if(sameTime){
        if(points.at(-2)?.x!==v.x)fail(a.id);
      }else for(let i=1;i<points.length;i++){
        const left=points[i-1].x,right=points[i].x;
        if(right<left)fail(a.id);
        straight+=Math.max(0,Math.min(right,finish)-left);
        wave+=Math.max(0,right-Math.max(left,finish));
      }
      if(Math.abs(u.x-layout.margin-layout.scale*a.earlyStart)>.001||
         Math.abs(v.x-layout.margin-layout.scale*(a.earlyFinish+a.freeFloat))>.001||
         Math.abs(straight-a.duration*layout.scale)>.001||Math.abs(wave-a.freeFloat*layout.scale)>.001)fail(a.id);
    }
  });
  return {view:timed?'time':'logic',width:layout.width,height:layout.height,bridges:bridges.length,checks,findings,
    ok:checks.every(c=>c.ok),note:'图面检查使用文字估算边界。交叉、共用母线及实际字体仍需目视复核。'};
}
// Re-check the actual routed sheet and, only if it still has collisions, try
// a few slightly wider scales. A manual pixels-per-day setting is binding.
function planSheet(network,options={}){
  const view=options.view??(network.draft?'logic':'time');
  network=displayNetwork(network,options.unit);
  function attempt(scale){
    const layout=geometry(network,{...options,view,retryScale:scale});
    const routing=drawingRoutes(network,layout);
    const audit=inspectSheet(network,layout,routing,view==='time');
    return {layout,routing,audit,issues:audit.checks.reduce((n,c)=>n+c.count,0)};
  }
  let best=attempt();
  const base=best.layout;
  if(!best.issues||base.resume||options.pixelsPerDay||!base.axis)return best;
  const factors=network.arrows.length>350?[1.15]:[1.12,1.32,1.6,2,2.45];
  for(const factor of factors){
    if(base.scale*base.axis*factor>150000)break;
    const next=attempt(base.scale*factor);
    if(next.issues<best.issues)best=next;
    if(!best.issues)break;
  }
  return best;
}
const checkDrawing=(network,options)=>planSheet(network,options).audit;
module.exports={inspectSheet,checkDrawing,planSheet};
