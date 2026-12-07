'use strict';
// Give each event a short horizontal departure/arrival before changing lanes.
// A vertical bus on the event column can otherwise pass through unrelated
// event circles and visually invent a dependency that is absent in the data.
function routePoints(from,to,y){
  if(from.x===to.x)return [{x:from.x,y:from.y},{x:to.x,y:to.y}];
  const stub=Math.min(28,(to.x-from.x)/3);
  const points=[from,{x:from.x+stub,y:from.y},{x:from.x+stub,y},
    {x:to.x-stub,y},{x:to.x-stub,y:to.y},to];
  return points.filter((p,i)=>i===0||p.x!==points[i-1].x||p.y!==points[i-1].y).map(({x,y})=>({x,y}));
}
const polyline=points=>points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ');
function wave(x1,x2,y){
  const gap=x2-x1,count=Math.max(1,Math.min(800,Math.ceil(gap/10)));let d=`M${x1} ${y}`;
  for(let i=1;i<=count;i++)d+=` Q${x1+gap*(i-.5)/count} ${y+(i%2?4:-4)} ${x1+gap*i/count} ${y}`;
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
  return `M${tip.x} ${tip.y} L${tip.x-7*ux-4*uy} ${tip.y-7*uy+4*ux} L${tip.x-7*ux+4*uy} ${tip.y-7*uy-4*ux} Z`;
}
module.exports={routePoints,polyline,strokes,arrowhead};
