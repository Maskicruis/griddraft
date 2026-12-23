'use strict';
const clean=pts=>pts.filter((p,i)=>i===0||p.x!==pts[i-1].x||p.y!==pts[i-1].y).map(({x,y})=>({x,y}));
function routePoints(from,to,y){
  if(from.x===to.x)return clean([from,to]);
  return clean([from,{x:from.x,y},{x:to.x,y},to]);
}

// Place the complete name and duration as a pair, after the vertical buses
// are known. Search the nearest free interval on this work, never another row.
function slideCaptions(arrows,layout,vertical,obstacles,boxes){
  const {locations,labels,radius}=layout;
  for(const a of arrows){
    const b=labels.get(a.id);
    if(!b)continue;
    const pair=boxes.get(a.id);
    const start=locations.get(a.from).x,end=locations.get(a.to).x;
    const inset=b.width/2+(b.lift?1:radius+4);
    const min=start+inset,max=end-inset;
    if(max<min)continue;
    const exclude=[];
    for(const r of pair){
      const half=(r.right-r.left)/2;
      for(const v of vertical){
        if(v.top>=r.bottom||v.bottom<=r.top)continue;
        exclude.push([v.x-half-2,v.x+half+2]);
      }
    }
    if(!exclude.some(([lo,hi])=>b.x>lo&&b.x<hi))continue;
    for(const r of pair){
      const half=(r.right-r.left)/2;
      for(const q of obstacles){
        if(q.id===a.id||q.top>=r.bottom||q.bottom<=r.top||q.right<start||q.left>end)continue;
        exclude.push([q.left-half-1,q.right+half+1]);
      }
    }
    // Each interval endpoint is a candidate, so this stays independent of
    // paper size and does not need a pixel-by-pixel search.
    const pos=[min,max,...exclude.flat()].filter(x=>x>=min&&x<=max)
      .sort((x,y)=>Math.abs(b.x-x)-Math.abs(b.x-y))
      .find(x=>!exclude.some(([lo,hi])=>x>lo&&x<hi));
    if(pos===undefined)continue;
    const dx=pos-b.x;
    b.x=pos;b.left+=dx;
    for(const r of pair){r.left+=dx;r.right+=dx;}
  }
}

// Find vertical runs before painting the lines. Keep a vertical end on the
// clock column where possible. When another event blocks that column, a short
// elbow moves the bus outside the circle, without moving either event.
function drawingRoutes(network,layout){
  const {locations,labels,radius,routeY,resume}=layout;
  const obstacles=[],boxes=new Map();
  for(const [id,p] of locations)obstacles.push({id,left:p.x-radius-4,right:p.x+radius+4,top:p.y-radius-4,bottom:p.y+radius+4});
  for(const [id,b] of labels){
    obstacles.push({id,left:b.left-3,right:b.left+b.width+3,top:b.top-2,bottom:b.top+b.height+3});
    const w=Math.min(b.width,b.duration===undefined?59:(String(b.duration).length+1)*13);
    obstacles.push({id,left:b.x-w/2-3,right:b.x+w/2+3,top:b.durationY-18,bottom:b.durationY+6});
    boxes.set(id,obstacles.slice(-2));
  }
  const blocked=(x,y1,y2,id,circlesOnly=false)=>obstacles.some(r=>(!circlesOnly||typeof r.id==='number')&&r.id!==id&&x>r.left&&x<r.right&&Math.min(y1,y2)<r.bottom&&Math.max(y1,y2)>r.top);
  const vertical=[],horizontal=[],routes=new Map(),bridges=new Map();
  const offsets=[radius+11,radius+19,radius+28,radius+38];
  for(const a of network.arrows){
    const u=resume?.get(a.id)??locations.get(a.from),v=locations.get(a.to),y=routeY.get(a.id);
    let points;
    if(u.x===v.x){
      points=routePoints(u,v,y);
      const lo=Math.min(u.y,v.y)+radius+5,hi=Math.max(u.y,v.y)-radius-5;
      if(blocked(u.x,lo,hi,null)){
        const candidates=offsets.flatMap(n=>[u.x+n,u.x-n]).filter(x=>x>=layout.gutter+4&&x<layout.width-4);
        const x=candidates.find(x=>!blocked(x,lo,hi,null))??[u.x,...candidates].find(x=>!blocked(x,lo,hi,null,true))??u.x;
        // This is a same-time connection. When it must bypass intervening
        // circles, return to the same clock column before the arrowhead.
        // A left-facing head would suggest a negative duration.
        const dir=Math.sign(v.y-u.y);
        const enterY=v.y-dir*(radius+15),leaveY=u.y+dir*(radius+7);
        if(x!==u.x&&Math.abs(v.y-u.y)>2*radius+32&&
          !blocked(u.x,u.y,leaveY,a.from)&&!blocked(v.x,v.y,enterY,a.to)){
          points=clean([u,{x:u.x,y:leaveY},{x,y:leaveY},{x,y:enterY},{x:v.x,y:enterY},v]);
        }
      }
    }else{
      const elbow=(p,id,sign)=>{
        if(p.y===y||!blocked(p.x,p.y,y,id))return p.x;
        const candidates=offsets.map(n=>p.x+sign*n).filter(x=>x>u.x+1&&x<v.x-1);
        return candidates.find(x=>!blocked(x,p.y,y,id))??[p.x,...candidates].find(x=>!blocked(x,p.y,y,id,true))??p.x;
      };
      let left=elbow(u,a.from,1),right=elbow(v,a.to,-1);
      if(left>right){left=u.x;right=v.x;}
      points=clean([u,{x:left,y:u.y},{x:left,y},{x:right,y},{x:right,y:v.y},v]);
    }
    routes.set(a.id,points);
    for(let j=1;j<points.length;j++){
      const p=points[j-1],q=points[j];
      if(p.x===q.x)vertical.push({x:p.x,top:Math.min(p.y,q.y),bottom:Math.max(p.y,q.y),id:a.id});
      else horizontal.push({y:p.y,left:Math.min(p.x,q.x),right:Math.max(p.x,q.x),id:a.id});
    }
  }
  if(vertical.length&&!resume)slideCaptions(network.arrows,layout,vertical,obstacles,boxes);
  // A small bridge (no circle) distinguishes a crossing from a junction.
  const eventRows=new Map();
  for(const p of locations.values()){
    if(!eventRows.has(p.y))eventRows.set(p.y,[]);
    eventRows.get(p.y).push(p.x);
  }
  for(const h of horizontal)for(const v of vertical){
    if(h.id===v.id||v.x<=h.left+8||v.x>=h.right-8||h.y<=v.top+8||h.y>=v.bottom-8)continue;
    // All horizontal runs use an event row or a dedicated gap between rows.
    if(!eventRows.get(h.y)?.some(x=>Math.abs(x-v.x)<radius+8))
      bridges.set(v.x+','+h.y,{x:v.x,y:h.y,id:v.id});
  }
  return {routes,bridges:[...bridges.values()],vertical,horizontal,obstacles};
}
const polyline=points=>points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ');
function wave(x1,x2,y){
  const gap=x2-x1,count=Math.max(1,Math.min(800,Math.ceil(gap/9)));let d=`M${x1} ${y}`;
  for(let i=1;i<=count;i++)d+=` Q${x1+gap*(i-.5)/count} ${y+(i%2?7:-7)} ${x1+gap*i/count} ${y}`;
  return d;
}
function strokes(points,finishX,timed){
  const result=[];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(timed&&a.y===b.y&&b.x>finishX){
      const split=Math.max(a.x,finishX);
      if(split>a.x)result.push({d:polyline([a,{x:split,y:a.y}]),wave:false});
      result.push({d:wave(split,b.x,a.y),wave:true});
    }else result.push({d:polyline([a,b]),wave:false});
  }
  return result;
}
function arrowhead(points,radius=14){
  const end=points.at(-1),before=points.at(-2),dx=end.x-before.x,dy=end.y-before.y,length=Math.hypot(dx,dy)||1;
  const ux=dx/length,uy=dy/length,tip={x:end.x-radius*ux,y:end.y-radius*uy};
  return `M${tip.x} ${tip.y} L${tip.x-10*ux-5*uy} ${tip.y-10*uy+5*ux} L${tip.x-10*ux+5*uy} ${tip.y-10*uy-5*ux} Z`;
}
function headOnRoute(points,radius,shared){
  const first=points[0],last=points.at(-1);
  if(shared&&first.x===last.x&&points.length===6){
    // Repeated vertical joins can share the last leg. Mark each incoming
    // branch once, close to its own tail and aligned with the common bus.
    const p=points[2],dy=points[3].y-p.y;
    return arrowhead([p,{x:p.x,y:p.y+Math.sign(dy)*Math.min(21,Math.abs(dy))}],1);
  }
  const join=shared&&first.x!==last.x&&points.length>=3&&
    Math.hypot(points.at(-2).x-points.at(-3).x,points.at(-2).y-points.at(-3).y)>18;
  return arrowhead(join?points.slice(0,-1):points,join?2:radius+1);
}
module.exports={drawingRoutes,routePoints,polyline,strokes,arrowhead,headOnRoute};
