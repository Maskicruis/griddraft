'use strict';

// Coordinates are logical SVG pixels. Always lay out at reading size first.
// Only a user-requested overview is allowed to scale a large sheet to the window.
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const measure=text=>[...text].reduce((sum,c)=>sum+(c.charCodeAt(0)>255?20.5:/[MW@%]/.test(c)?19:12),0);
const activityText=a=>a.duration===undefined?'待填写':a.duration+'天';
function wrap(text,width){
  const lines=[];let line='',w=0;
  for(const c of text){
    const size=measure(c);
    if(line&&w+size>width){lines.push(line);line='';w=0;}
    line+=c;w+=size;
  }
  if(line)lines.push(line);return lines;
}
function displayNetwork(network,scope){
  const grouped=new Set(network.arrows.map(a=>a.unit).filter(Boolean)).size>1;
  return {...network,arrows:network.arrows.map(a=>{
    // Explicit lag arrows already show their length below the line.
    if(a.kind==='lag')return {...a,label:'等待'};
    const unit=scope??(grouped||network.faces?a.unit:null);
    return unit&&a.label.startsWith(unit+' ')?{...a,label:a.label.slice(unit.length+1)}:a;
  })};
}
function lettering(arrow,limit=234){
  const maxWidth=clamp(limit,60,260);
  let lines=wrap(arrow.label,maxWidth);
  if(lines.length>1){
    const balanced=wrap(arrow.label,Math.min(maxWidth,measure(arrow.label)/lines.length+20));
    if(balanced.length===lines.length)lines=balanced;
    if(lines.length===2){
      const split=arrow.label.search(/[与及和（]/u);
      const parts=[arrow.label.slice(0,split),arrow.label.slice(split)];
      if(split>1&&parts.every(part=>measure(part)<=maxWidth&&part.length>=2))lines=parts;
      else {
        const end=arrow.label.match(/(灌注桩|吊装|施工|安装|试验|检测|浇筑|验收|准备|调试|移交)$/u);
        if(end&&end.index>=2&&measure(arrow.label.slice(0,end.index))<=maxWidth)lines=[arrow.label.slice(0,end.index),end[0]];
      }
    }
  }
  return {lines,width:Math.ceil(Math.max(48,measure(activityText(arrow))*.9,...lines.map(measure)))+8,height:lines.length*26};
}
function header(network,width){
  const titleLines=wrap(network.title,(width-84)*.82);
  return {titleLines,rulerTop:84+(titleLines.length-1)*31};
}
function annotate(box,x,y,lane,arrow){
  return {...box,x,lane,left:x-box.width/2,top:y-(box.lift?28:10)-box.height,duration:arrow.duration,durationY:y+28};
}

// Break only a pure sequential structure, at source WBS sections if available.
// The first event of a continuation remains the preceding row's actual event.
function serialGeometry(network,viewport){
  const sequence=network.arrows.slice().sort((a,b)=>a.from-b.from);
  if(sequence.length<6||sequence.length+1!==network.events.length||
    !sequence.every((a,i)=>a.kind==='activity'&&a.from===i+1&&a.to===i+2))return null;
  const width=Math.max(800,viewport.width-32),radius=network.events.length>=1000?25:20;
  const sections=sequence.some(a=>a.stage);
  const margin=sections?224:66,right=62;
  const capacity=Math.max(2,Math.floor((width-margin-right)/198));
  if(!sections&&capacity>=sequence.length)return null;
  const groups=[];
  for(const a of sequence){
    if(!groups.length||a.stage!==groups.at(-1).stage)groups.push({stage:a.stage,rows:[]});
    groups.at(-1).rows.push(a);
  }
  const head=header(network,width),locations=new Map(),routeY=new Map(),labels=new Map(),resume=new Map(),bands=[];
  let cursor=head.rulerTop;
  for(const [i,group] of groups.entries()){
    const rows=Math.ceil(group.rows.length/capacity),size=group.rows.length/rows;
    for(let j=0;j<rows;j++){
      const row=group.rows.slice(Math.ceil(j*size),Math.ceil((j+1)*size)),lane=bands.length;
      const step=(width-margin-right)/row.length;
      const boxes=row.map(a=>lettering(a,step-76));
      const y=cursor+Math.max(...boxes.map(b=>b.height))+28;
      const p={x:margin,y,lane};
      if(!lane)locations.set(network.start,p);
      else resume.set(row[0].id,{...p,event:row[0].from});
      row.forEach((arrow,ix)=>{
        locations.set(arrow.to,{x:margin+step*(ix+1),y,lane});
        labels.set(arrow.id,annotate(boxes[ix],margin+step*(ix+.5),y,lane,arrow));
        routeY.set(arrow.id,y);
      });
      const bottom=y+52;
      bands.push({top:cursor,bottom,y,title:group.stage||'',part:j+1,parts:rows,number:i+1,first:row[0].activityId});
      cursor=bottom;
    }
  }
  return {width,height:cursor+52,scale:(width-margin-right)/capacity,margin,radius,locations,routeY,labels,resume,
    score:0,axis:sequence.length,...head,bands,gutter:sections?158:0,bottom:cursor};
}

function design(network,view){
  const timed=view==='time',clock=new Map(network.events.map(e=>[e.id,timed?e.early:e.layer]));
  const axis=Math.max(...clock.values());
  const units=[...new Set(network.arrows.map(a=>a.unit).filter(Boolean))];
  const grouped=units.length>1;
  const gutter=grouped?(network.faces?184:111):0;
  const radius=network.events.length>=1000?26:network.events.length>=100?22:19;
  const unitsIndex=new Map(units.map((unit,i)=>[unit,i]));
  // Keep each unit's operations together. Within each unit long, controlling
  // runs take a horizontal lane first. Dummies never steal real-work lanes.
  const sorted=network.arrows.slice().sort((a,b)=>
    Number(a.kind==='dummy')-Number(b.kind==='dummy')||
    (unitsIndex.get(a.unit)??units.length)-(unitsIndex.get(b.unit)??units.length)||
    clock.get(a.from)-clock.get(b.from)||Number(!!b.critical)-Number(!!a.critical)||
    clock.get(b.to)-clock.get(a.to)||a.from-b.from||a.to-b.to);
  const margin=gutter+60;
  return {axis,clock,timed,sorted,grouped,gutter,margin,radius,units};
}
function candidate(network,scale,viewport,plan){
  const {axis,clock,timed,sorted,grouped,gutter,margin,radius}=plan;
  const width=Math.ceil(Math.max(800,margin+axis*scale+60));
  const x=id=>margin+clock.get(id)*scale;
  const routes=new Map(),preferred=new Map(),ranges=[],labels=new Map(),owners=[],starts=new Map(),channels=new Map();
  const gap=radius+(network.arrows.length>12?17:7);
  const horizontal=new Map();
  for(const arrow of sorted){
    const a=x(arrow.from),b=x(arrow.to),dummy=arrow.kind==='dummy';
    if(dummy&&a===b)continue;
    const end=timed?a+arrow.duration*scale:b;
    const available=Math.max(0,b-a);
    // Short spans can use the space above both event circles. On very
    // narrow 3-day tasks use pairs of characters instead of a clipped line.
    const label=dummy?null:lettering(arrow,Math.max(available<81?60:92,Math.min(248,available-2*gap-6)));
    const lift=label&&available<label.width+gap*2;
    const pad=lift?clamp((available-label.width)/2,-5,2):gap;
    const center=label?clamp((a+end)/2,Math.max(gutter+20+label.width/2,Math.min((a+b)/2,a+pad+label.width/2)),
      Math.min(width-18-label.width/2,Math.max((a+b)/2,b-pad-label.width/2))):0;
    const left=label?Math.min(a,center-label.width/2-pad):a;
    const right=label?Math.max(b,center+label.width/2+pad):b;
    const unit=grouped?arrow.unit:undefined;
    const fits=lane=>lane!==undefined&&(!unit||!owners[lane]||unit===owners[lane])&&
      !(ranges[lane]??[]).some(r=>!(r.hi<left-.01||r.lo>right+.01||
        (r.hi<=left+.01&&r.end===arrow.from)||(r.lo>=right-.01&&r.start===arrow.to)));
    const prefs=[starts.get(unit),preferred.get(arrow.from),preferred.get(arrow.to)];
    if(!unit)prefs.shift();
    let lane=prefs.find(fits);
    if(lane===undefined&&dummy){
      const u=preferred.get(arrow.from),v=preferred.get(arrow.to);
      if(u!==undefined&&v!==undefined&&u!==v){
        const channel=u+(u<v?0:-1);
        const rows=channels.get(channel)||[];
        if(!rows.some(r=>r.a<b&&r.b>a)){
          rows.push({a,b,id:arrow.id});channels.set(channel,rows);continue;
        }
      }
    }
    if(lane===undefined){
      lane=unit?(starts.get(unit)??ranges.length):0;
      while(!fits(lane))lane++;
    }
    if(unit){
      owners[lane]=unit;
      if(!starts.has(unit))starts.set(unit,lane);
    }
    (ranges[lane]??=[]).push({lo:left,hi:right,start:arrow.from,end:arrow.to});
    routes.set(arrow.id,lane);
    if(label)labels.set(arrow.id,{...label,x:center,lane,arrow,lift,lower:lift&&available<radius*2+62});
    for(const id of [arrow.from,arrow.to]){
      if(!preferred.has(id))preferred.set(id,lane);
      if(!horizontal.has(id))horizontal.set(id,new Set());
      horizontal.get(id).add(lane);
    }
  }
  const positions=new Map(),occupied=[];
  for(const event of network.events){
    const px=x(event.id),prefer=preferred.get(event.id)??0;
    const fits=row=>!(occupied[row]??[]).some(other=>Math.abs(px-other)<radius*2+13)&&
      !(ranges[row]??[]).some(r=>r.start!==event.id&&r.end!==event.id&&r.lo<px+radius+4&&r.hi>px-radius-4);
    let lane=prefer;
    if(!fits(lane)){
      lane=[...(horizontal.get(event.id)||[])].find(fits);
      if(lane===undefined){
        for(let d=1;;d++){
          if(prefer>=d&&fits(prefer-d)){lane=prefer-d;break;}
          if(fits(prefer+d)){lane=prefer+d;break;}
        }
      }
    }
    (occupied[lane]??=[]).push(px);
    positions.set(event.id,{x:px,lane});
  }
  for(const arrow of sorted)if(!routes.has(arrow.id))routes.set(arrow.id,positions.get(arrow.from).lane);
  const count=1+Math.max(0,...routes.values(),...[...positions.values()].map(p=>p.lane));
  const head=header(network,width),heights=[],baseline=[],bands=[],low=new Set();
  let cursor=head.rulerTop+(timed?34:0);
  for(const box of labels.values()){
    if(box.lower)low.add(box.lane);
    heights[box.lane]=Math.max(heights[box.lane]??0,box.height+(box.lift?18:0));
  }
  const mids=new Map();
  for(let lane=0;lane<count;lane++){
    const height=heights[lane]??0;
    const y=cursor+(height?height+29:38);
    const bottom=y+(height?48:37)+(channels.has(lane)?16:0)+(low.has(lane)?radius-8:0);
    for(const row of channels.get(lane)??[])mids.set(row.id,bottom-8);
    const last=bands.at(-1);
    if(owners[lane]&&last?.title===owners[lane])last.bottom=bottom;
    else bands.push({top:cursor,bottom,y,title:owners[lane]??'',number:bands.length+1,
      face:network.faces?.find(f=>f.units[0]===owners[lane])});
    baseline[lane]=y;cursor=bottom;
  }
  for(const [id,box] of labels){
    const {x,lane,arrow,lines,width,height,lift}=box;
    const lettering=annotate({lines,width,height,lift},x,baseline[lane],lane,arrow);
    if(box.lower)lettering.durationY+=radius-8;
    labels.set(id,lettering);
  }
  for(const p of positions.values())p.y=baseline[p.lane];
  const height=Math.ceil(cursor+(timed?86:52));
  // A clear screen is preferable to either a long empty ruler or excessive rows.
  // On a genuinely big network retain the chosen view's landscape proportions.
  const target=clamp(viewport.width/viewport.height,1.35,2.3);
  const small=network.arrows.length<32;
  const overflow=Math.max(0,width/(viewport.width-28)-1)+Math.max(0,height/(viewport.height-26)-1);
  const tallLabels=small?[...labels.values()].filter(b=>b.lines.length>2).length:0;
  const score=Math.abs(Math.log((width/height)/target))+(small?2*overflow+.075*count+.16*tallLabels+.45*Math.abs(Math.log(width/Math.max(800,viewport.width-38))):.10*Math.log(width*height/1e6));
  return {width,height,scale,margin,radius,locations:positions,labels,bands,gutter,bottom:cursor,axis,...head,score,
    routeY:new Map([...routes].map(([id,lane])=>[id,mids.get(id)??baseline[lane]]))};
}

function geometry(network,{pixelsPerDay,viewport={},view='time',retryScale}={}){
  viewport={width:clamp(Number(viewport?.width)||1280,650,2400),height:clamp(Number(viewport?.height)||720,400,1400)};
  if(view==='logic'){
    const serial=serialGeometry(network,viewport);
    if(serial)return serial;
  }
  const plan=design(network,view),axis=Math.max(1,plan.axis);
  if(retryScale)return candidate(network,Math.min(retryScale,150000/axis),viewport,plan);
  if(pixelsPerDay&&plan.timed)return candidate(network,Math.min(pixelsPerDay,150000/axis),viewport,plan);
  const target=clamp(viewport.width/viewport.height,1.35,2.3);
  const area=network.arrows.length*236*110;
  const estimate=clamp(Math.sqrt(area*target),viewport.width,28000);
  const works=network.arrows.filter(a=>a.kind!=='dummy');
  const need=works.map(a=>({d:a.duration,w:Math.min(238,lettering(a).width+65)}));
  const unit=Math.max(165,...need.map(n=>Math.min(network.arrows.length<32?184:238,n.w)));
  let minimum=unit;
  if(plan.timed){
    // A two-day work with four days of float has room for the annotation.
    // Do not force all 34 days to inherit the scale of this one work.
    const ratios=works.map((a,i)=>Math.min(154,need[i].w)/Math.max(.5,a.duration+a.freeFloat)).sort((a,b)=>a-b);
    const spans=works.map(a=>a.duration+a.freeFloat).filter(v=>v>0);
    const small=network.arrows.length<32;
    const floor=Math.max(Math.min(136,Math.max(0,...spans.map(d=>66/d))),ratios[Math.floor(.62*ratios.length)]||1);
    minimum=Math.min(Math.max(floor,small?1:Math.min(154,Math.max(...ratios))),Math.max(10000,estimate*2)/axis);
  }
  minimum=Math.min(minimum,150000/axis);
  const widths=[viewport.width-40,viewport.width-76,viewport.width*.88,viewport.width*1.2,viewport.width*1.6,2200,3200,4800,7200,10800,16000,estimate*.82,estimate,estimate*1.16];
  const scales=new Set([minimum,...widths.map(w=>clamp((w-plan.margin-60)/axis,minimum,150000/axis))]);
  if(plan.timed&&network.arrows.length<32){
    const shortest=Math.min(...works.map(a=>a.duration+a.freeFloat).filter(d=>d>0));
    if(Number.isFinite(shortest))scales.add(clamp(85/shortest,minimum,150000/axis));
  }
  const best=[...scales].map(s=>candidate(network,s,viewport,plan)).sort((a,b)=>a.score-b.score)[0];
  return [best,...[.9,1.1].map(f=>candidate(network,clamp(best.scale*f,minimum,150000/axis),viewport,plan))].sort((a,b)=>a.score-b.score)[0];
}
module.exports={geometry,displayNetwork,measure,wrap,activityText};
