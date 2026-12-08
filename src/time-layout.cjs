'use strict';
const {routePoints,polyline,strokes,arrowhead}=require('./network-route.cjs');

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const measure=text=>[...text].reduce((sum,char)=>sum+(char.charCodeAt(0)>255?13:7.2),0);
function wrap(text,width){
  const lines=[];let line='';
  for(const char of text){if(line&&measure(line+char)>width){lines.push(line);line='';}line+=char;}
  if(line)lines.push(line);return lines;
}
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function candidate(network,scale,viewport,view='time'){
  const clock=event=>view==='time'?event.early:event.layer;
  const axis=Math.max(...network.events.map(clock));
  const margin=160,width=Math.ceil(Math.max(viewport.width,axis*scale+2*margin));
  const eventById=new Map(network.events.map(event=>[event.id,event]));
  const routes=new Map(),preferred=new Map(),ranges=[],labels=new Map();
  const sorted=network.arrows.slice().sort((a,b)=>Number(b.critical)-Number(a.critical)||a.earlyStart-b.earlyStart||a.from-b.from||a.to-b.to);
  for(const arrow of sorted){
    const a=margin+clock(eventById.get(arrow.from))*scale,b=margin+clock(eventById.get(arrow.to))*scale;
    // A same-time dummy has no horizontal segment: reserving another full row
    // for it creates a large empty tail near common energization milestones.
    if(arrow.kind==='dummy'&&a===b){routes.set(arrow.id,preferred.get(arrow.from)??0);continue;}
    let label;
    if(arrow.activityId||arrow.kind==='lag'){
      const lines=wrap(arrow.label,210),boxWidth=Math.max(70,...lines.map(measure))+12,height=lines.length*18;
      const end=view==='time'?a+arrow.duration*scale:b;
      const x=clamp((a+end)/2,boxWidth/2+14,width-boxWidth/2-14);
      label={x,left:x-boxWidth/2,width:boxWidth,height,lines,duration:arrow.duration};
    }
    // Reserve the name AND the arrow, including short work. Sequential arrows
    // may share a lane only if their labels remain readable at this scale.
    const left=Math.min(a,label?label.left-12:a),right=Math.max(a+2,b,label?label.left+label.width+12:b);
    const fits=row=>!(ranges[row]??[]).some(([l,r])=>l<right&&r>left);
    let lane=preferred.get(arrow.from)??0;
    if(!fits(lane)){lane=0;while(!fits(lane))lane++;}
    (ranges[lane]??=[]).push([left,right]);routes.set(arrow.id,lane);
    if(label){label.lane=lane;labels.set(arrow.id,label);}
    if(!preferred.has(arrow.from))preferred.set(arrow.from,lane);
    if(!preferred.has(arrow.to))preferred.set(arrow.to,lane);
  }
  const positions=new Map(),occupied=[];
  for(const event of network.events){
    const x=margin+clock(event)*scale,prefer=preferred.get(event.id)??0;
    let lane=prefer;
    const fits=row=>!(occupied[row]??[]).some(other=>Math.abs(x-other)<38);
    if(!fits(lane)){
      const candidates=Array.from({length:network.events.length+ranges.length+1},(_,i)=>i).sort((a,b)=>Math.abs(a-prefer)-Math.abs(b-prefer)||a-b);
      lane=candidates.find(fits);
    }
    (occupied[lane]??=[]).push(x);positions.set(event.id,{x,lane});
  }
  const count=1+Math.max(0,...routes.values(),...[...positions.values()].map(p=>p.lane));
  const titleLines=wrap(network.title,(width-56)/1.62),rulerTop=84+(titleLines.length-1)*24;
  const baseline=[];let cursor=rulerTop+44;
  for(let lane=0;lane<count;lane++){
    const height=Math.max(0,...[...labels.values()].filter(box=>box.lane===lane).map(box=>box.height));
    baseline[lane]=cursor+height+18;cursor=baseline[lane]+(height?48:26);
  }
  for(const box of labels.values()){box.top=baseline[box.lane]-box.height-16;box.durationY=baseline[box.lane]+23;}
  for(const p of positions.values())p.y=baseline[p.lane];
  const height=Math.ceil(Math.max(380,cursor+72));
  const target=clamp(viewport.width/viewport.height,1.35,2.4);
  const score=Math.abs(Math.log((width/height)/target))+.12*Math.log(width*height/1e6);
  return {width,height,scale,margin,locations:positions,routeY:new Map([...routes].map(([id,lane])=>[id,baseline[lane]])),labels,score,axis,titleLines,rulerTop};
}

function geometry(network,{pixelsPerDay,viewport={width:1200,height:720},view='time'}={}){
  viewport={width:clamp(Number(viewport?.width)||1200,650,2200),height:clamp(Number(viewport?.height)||720,400,1400)};
  if(pixelsPerDay&&view==='time')return candidate(network,Math.min(pixelsPerDay,150000/Math.max(1,network.duration)),viewport);
  const axis=Math.max(1,view==='time'?network.duration:Math.max(...network.events.map(e=>e.layer)));
  // A manual pixels/day setting is deliberately bounded by the public API.
  // Auto layout must be able to grow past that bound: one-day template work
  // otherwise forces names onto dozens of extra rows, making a vertical strip.
  const target=clamp(viewport.width/viewport.height,1.35,2.4),area=network.arrows.length*220*96;
  const estimate=clamp(Math.sqrt(area*target),viewport.width,24000);
  const widths=[viewport.width,viewport.width*1.5,2200,3200,4800,7200,10800,16000,estimate*.8,estimate*1.15];
  const candidates=[...new Set(widths.map(w=>Math.round(w/40)*40))].map(width=>candidate(network,clamp((width-320)/axis,.001,150000/axis),viewport,view));
  // Refine near the best width, after lane packing has accounted for actual
  // labels and the logical clock. Text and engineering time remain unscaled.
  const best=candidates.slice().sort((a,b)=>a.score-b.score)[0];
  for(const factor of [.85,1.15])candidates.push(candidate(network,Math.min(best.scale*factor,150000/axis),viewport,view));
  return candidates.sort((a,b)=>a.score-b.score)[0];
}
const timeGeometry=(network,options)=>geometry(network,{...options,view:'time'});
const logicGeometry=(network,options)=>geometry(network,{...options,view:'logic'});
const motionStyle='<style>@keyframes grid-flow{to{stroke-dashoffset:-32}}.network-flow{animation:grid-flow 1.8s linear infinite;pointer-events:none;stroke-linecap:round;fill:none;stroke-dasharray:4 28;stroke-width:3.6;opacity:.8}@media(prefers-reduced-motion:reduce){.network-flow{animation:none;display:none}}</style>';

function renderEngineeringNetwork(network,options={}){
  const view=options.view??'time',timed=view==='time';
  const layout=geometry(network,{...options,view}),{width,height,scale,locations,routeY,labels,margin,titleLines,rulerTop}=layout;
  const animated=options.animated===true,caption=timed?'双代号时标网络图':'双代号网络图';
  const lines=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-layout="adaptive-${timed?'time':'logic'}" data-pixels-per-day="${timed?scale:''}" role="img" font-family="Microsoft YaHei UI, Segoe UI, sans-serif"><title>${escape(network.title)} — ${caption}</title>`,
    `<rect width="${width}" height="${height}" fill="#fff"/><rect x="12" y="12" width="${width-24}" height="${height-24}" fill="none" stroke="#667085"/>`,animated&&options.embedMotionStyle!==false?motionStyle:'',
    ...titleLines.map((line,i)=>`<text x="28" y="${39+i*24}" font-size="21" font-weight="700" fill="#17212e">${escape(line)}</text>`),
    `<text x="28" y="${rulerTop-18}" font-size="13" fill="#4b5563">${caption} · ${timed?'最早时间方案 / 等比例逻辑日':'逻辑结构 / 箭长不表示时间'} · ${network.estimatedCount?'占位工期计算':'计算工期'} ${network.duration} 天${network.estimatedCount?' · '+network.estimatedCount+' 道工期待估算':''}</text>`];
  if(timed){
    const minimum=Math.max(1,Math.ceil(60/scale),Math.ceil(network.duration/60));
    const magnitude=10**Math.floor(Math.log10(minimum));
    const tick=[1,2,5,10].map(n=>n*magnitude).find(n=>n>=minimum);
    const ticks=Array.from({length:Math.floor(network.duration/tick)+1},(_,i)=>i*tick);
    if(ticks.at(-1)!==network.duration){if(network.duration-ticks.at(-1)<tick/2&&ticks.length>1)ticks.pop();ticks.push(network.duration);}
    for(const y of [rulerTop,height-68])lines.push(`<rect x="${margin}" y="${y}" width="${network.duration*scale}" height="24" fill="#f9fafb" stroke="#9ca3af"/>`);
    for(const day of ticks){
      const x=margin+day*scale;
      lines.push(`<path d="M${x} ${rulerTop+24} V${height-68}" stroke="#e5e7eb"/><path d="M${x} ${rulerTop} v24 M${x} ${height-68} v24" stroke="#9ca3af"/>`);
      for(const y of [rulerTop+17,height-51])lines.push(`<text x="${x}" y="${y}" font-size="12" text-anchor="middle" fill="#344054" stroke="#f9fafb" stroke-width="3" paint-order="stroke">D${day}</text>`);
    }
  }else lines.push(`<path d="M24 ${rulerTop} H${width-24}" stroke="#d1d5db"/>`);
  function path(d,color,dashed=false,critical=false){return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${critical?3:1.6}"${dashed?' stroke-dasharray="6 4"':''}/>`;}
  const deferredLabels=[];
  for(const arrow of network.arrows){
    const from=locations.get(arrow.from),to=locations.get(arrow.to),y=routeY.get(arrow.id),endWork=timed?margin+arrow.earlyFinish*scale:to.x;
    const color=arrow.kind==='lag'?'#96570a':arrow.critical?'#c4262e':'#202a36';
    const points=routePoints(from,to,y),hit=polyline(points),dummy=arrow.kind==='dummy';
    let content=`<path d="${hit}" fill="none" stroke="transparent" stroke-width="16" pointer-events="stroke"/>`;
    for(const segment of strokes(points,endWork,timed))content+=path(segment.d,color,dummy&&!segment.wave,arrow.critical);
    if(animated)content+=`<path d="${hit}" class="network-flow" stroke="${color}"/>`;
    content+=`<path d="${arrowhead(points)}" fill="${color}"/>`;
    lines.push(`<g data-activity="${escape(arrow.activityId??'')}" data-kind="${arrow.kind}" data-critical="${arrow.critical}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}｜${arrow.from}→${arrow.to}｜ES D${arrow.earlyStart} EF D${arrow.earlyFinish}｜TF ${arrow.totalFloat} FF ${arrow.freeFloat}</title>${content}</g>`);
    const box=labels.get(arrow.id);
    if(box)deferredLabels.push(`<g data-activity="${escape(arrow.activityId??'')}" data-label-for="${escape(arrow.id)}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}</title>`+
      box.lines.map((line,index)=>`<text x="${box.x}" y="${box.top+14+index*18}" text-anchor="middle" font-size="13" font-weight="600" fill="${color}" stroke="#fff" stroke-width="4" paint-order="stroke">${escape(line)}</text>`).join('')+
      `<text data-duration-for="${escape(arrow.id)}" x="${box.x}" y="${box.durationY}" text-anchor="middle" font-size="13" fill="${color}" stroke="#fff" stroke-width="4" paint-order="stroke">${box.duration}天</text></g>`);
  }
  lines.push(...deferredLabels);
  for(const event of network.events){
    const p=locations.get(event.id),boundary=event.id===network.start||event.id===network.finish;
    lines.push(`<g data-event="${event.id}"><title>事件 ${event.id}｜最早 D${event.early}｜最迟 D${event.late}${event.milestones.length?'｜'+escape(event.milestones.map(row=>row.label).join(' / ')):''}</title><circle cx="${p.x}" cy="${p.y}" r="13" fill="#fff" stroke="#202a36" stroke-width="1.6"/><text x="${p.x}" y="${p.y+4}" text-anchor="middle" font-size="12" font-weight="700" fill="#17212e">${event.id}</text>${boundary?`<text x="${p.x}" y="${p.y+40}" text-anchor="middle" font-size="12" fill="#4b5563">${event.id===network.start?'开始':'完成'}</text>`:''}</g>`);
  }
  lines.push(`<text x="28" y="${height-26}" font-size="12" fill="#4b5563">粗红线 关键工作 · 虚线 虚工作（0天） · 橙线 显式等待 · 名称在上 / 工期在下${timed?' · 波形 自由时差（FF）':''}${animated?' · 动画仅表示依赖方向':''}</text></svg>`);
  return lines.join('\n');
}
const renderTimeNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'time'});
const renderLogicNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'logic'});
module.exports={timeGeometry,logicGeometry,renderTimeNetwork,renderLogicNetwork,motionStyle};
