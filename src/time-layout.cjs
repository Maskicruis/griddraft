'use strict';
const {routePoints,polyline,strokes,arrowhead}=require('./network-route.cjs');

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const measure=text=>[...text].reduce((sum,char)=>sum+(char.charCodeAt(0)>255?17.5:/[MW@%]/.test(char)?17:11.5),0);
function wrap(text,width){
  const lines=[];let line='';
  for(const char of text){if(line&&measure(line+char)>width){lines.push(line);line='';}line+=char;}
  if(line)lines.push(line);return lines;
}
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const activityText=a=>a.duration===undefined?'待填写':a.duration+'天';
function lettering(arrow,maxWidth=238){
  let lines=wrap(arrow.label,maxWidth);
  if(lines.length>1){
    const balanced=wrap(arrow.label,Math.min(maxWidth,measure(arrow.label)/lines.length+16));
    if(balanced.length===lines.length)lines=balanced;
    if(lines.length===2){
      // Break at a phrase boundary before splitting words such as 混凝土 or 验收.
      const split=arrow.label.search(/[与及和（]/u);
      const parts=[arrow.label.slice(0,split),arrow.label.slice(split)];
      if(split>1&&parts.every(part=>measure(part)<=maxWidth&&part.length>=2))lines=parts;
    }
  }
  return {lines,width:Math.ceil(Math.max(62,measure(activityText(arrow)),...lines.map(measure)))+10,height:lines.length*24};
}

// Only fold a proven, unbranched chain. The continuation tag references the
// existing end event on the previous line; it never creates a second event.
function serialGeometry(network,viewport){
  const sequence=network.arrows.slice().sort((a,b)=>a.from-b.from);
  if(sequence.length<6||sequence.length+1!==network.events.length||
    !sequence.every((a,i)=>a.kind==='activity'&&a.from===i+1&&a.to===i+2))return null;
  const width=Math.max(800,viewport.width-42),margin=78,radius=network.events.length>=1000?25:20;
  const maxColumns=Math.floor((width-2*margin)/199);
  if(maxColumns>=sequence.length)return null;
  const columns=Math.ceil(sequence.length/Math.ceil(sequence.length/maxColumns));
  const scale=(width-2*margin)/columns;
  const titleLines=wrap(network.title,(width-68)/1.5),rulerTop=94+(titleLines.length-1)*32;
  const locations=new Map(),routeY=new Map(),labels=new Map(),resume=new Map();
  let cursor=rulerTop+22;
  for(let start=0;start<sequence.length;start+=columns){
    const row=sequence.slice(start,start+columns),lane=start/columns;
    const boxes=row.map(a=>lettering(a,Math.min(238,scale-74)));
    const y=cursor+Math.max(...boxes.map(b=>b.height))+18;
    if(!start)locations.set(network.start,{x:margin,y,lane});
    else resume.set(row[0].id,{x:margin,y,lane,event:row[0].from});
    row.forEach((arrow,i)=>{
      const box=boxes[i],x=margin+scale*(i+.5);
      locations.set(arrow.to,{x:margin+scale*(i+1),y,lane});
      labels.set(arrow.id,{...box,lane,x,left:x-box.width/2,top:y-13-box.height,duration:arrow.duration,durationY:y+29});
      routeY.set(arrow.id,y);
    });
    cursor=y+59;
  }
  return {width,height:cursor+56,scale,margin,radius,locations,routeY,labels,resume,score:0,axis:sequence.length,titleLines,rulerTop};
}

function candidate(network,scale,viewport,view='time'){
  const clock=event=>view==='time'?event.early:event.layer;
  const axis=Math.max(...network.events.map(clock));
  const margin=86,width=Math.ceil(Math.max(800,axis*scale+2*margin));
  const radius=network.events.length>=1000?25:20;
  const eventById=new Map(network.events.map(event=>[event.id,event]));
  const routes=new Map(),preferred=new Map(),ranges=[],labels=new Map();
  const sorted=network.arrows.slice().sort((a,b)=>Number(!!b.critical)-Number(!!a.critical)||clock(eventById.get(a.from))-clock(eventById.get(b.from))||a.from-b.from||a.to-b.to);
  for(const arrow of sorted){
    const a=margin+clock(eventById.get(arrow.from))*scale,b=margin+clock(eventById.get(arrow.to))*scale;
    // A same-time dummy has no horizontal segment: reserving another full row
    // for it creates a large empty tail near common energization milestones.
    if(arrow.kind==='dummy'&&a===b){routes.set(arrow.id,preferred.get(arrow.from)??0);continue;}
    let label;
    if(arrow.activityId||arrow.kind==='lag'){
      const {lines,width:boxWidth,height}=lettering(arrow);
      const end=view==='time'?a+arrow.duration*scale:b;
      const x=clamp((a+end)/2,boxWidth/2+24,width-boxWidth/2-24);
      label={x,left:x-boxWidth/2,width:boxWidth,height,lines,duration:arrow.duration};
    }
    // Reserve the name AND the arrow, including short work. Sequential arrows
    // may share a lane only if their labels remain readable at this scale.
    const left=Math.min(a,label?label.left-radius-10:a),right=Math.max(a+2,b,label?label.left+label.width+radius+10:b);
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
    const fits=row=>!(occupied[row]??[]).some(other=>Math.abs(x-other)<radius*2+20);
    if(!fits(lane)){
      for(let d=1;;d++){
        if(prefer>=d&&fits(prefer-d)){lane=prefer-d;break;}
        if(fits(prefer+d)){lane=prefer+d;break;}
      }
    }
    (occupied[lane]??=[]).push(x);positions.set(event.id,{x,lane});
  }
  const count=1+Math.max(0,...routes.values(),...[...positions.values()].map(p=>p.lane));
  const titleLines=wrap(network.title,(width-68)/1.5),rulerTop=94+(titleLines.length-1)*32;
  const heights=[],baseline=[];let cursor=rulerTop+(view==='time'?51:28);
  for(const box of labels.values())heights[box.lane]=Math.max(heights[box.lane]??0,box.height);
  for(let lane=0;lane<count;lane++){
    const height=heights[lane]??0;
    baseline[lane]=cursor+height+20;cursor=baseline[lane]+(height?57:radius*2-6);
  }
  for(const box of labels.values()){box.top=baseline[box.lane]-box.height-13;box.durationY=baseline[box.lane]+29;}
  for(const p of positions.values())p.y=baseline[p.lane];
  const height=Math.ceil(Math.max(330,cursor+(view==='time'?84:57)));
  const target=clamp(viewport.width/viewport.height,1.35,2.4);
  const score=Math.abs(Math.log((width/height)/target))+.12*Math.log(width*height/1e6);
  return {width,height,scale,margin,radius,locations:positions,routeY:new Map([...routes].map(([id,lane])=>[id,baseline[lane]])),labels,score,axis,titleLines,rulerTop};
}

function geometry(network,{pixelsPerDay,viewport={width:1200,height:720},view='time'}={}){
  viewport={width:clamp(Number(viewport?.width)||1200,650,2200),height:clamp(Number(viewport?.height)||720,400,1400)};
  if(view==='logic'){
    const serial=serialGeometry(network,viewport);
    if(serial)return serial;
  }
  if(pixelsPerDay&&view==='time')return candidate(network,Math.min(pixelsPerDay,150000/Math.max(1,network.duration)),viewport);
  const axis=Math.max(1,view==='time'?network.duration:Math.max(...network.events.map(e=>e.layer)));
  // A manual pixels/day setting is deliberately bounded by the public API.
  // Auto layout must be able to grow past that bound: one-day template work
  // otherwise forces names onto dozens of extra rows, making a vertical strip.
  const target=clamp(viewport.width/viewport.height,1.35,2.4),area=network.arrows.length*255*115;
  // Preserve a single horizontal lane for a sequence whenever possible. A
  // balanced thumbnail must never force ordinary serial work into a staircase.
  const demands=network.arrows.filter(a=>a.activityId||a.kind==='lag')
    .map(a=>({span:lettering(a).width+82,days:a.duration}));
  let minimum=Math.max(164,...demands.map(d=>d.span));
  if(view==='time'){
    const positive=demands.filter(d=>d.days>0);
    const perDay=positive.map(d=>d.span/d.days).sort((a,b)=>a-b);
    const density=perDay[Math.floor(.6*perDay.length)]??1;
    const shortWork=Math.max(0,...positive.map(d=>Math.min(d.span,154)/d.days));
    minimum=Math.min(Math.max(density,shortWork),Math.max(12500,Math.sqrt(area*target)*2)/axis);
  }
  minimum=Math.min(minimum,150000/axis);
  const estimate=clamp(Math.sqrt(area*target),viewport.width,24000);
  const widths=[viewport.width,viewport.width*1.5,2200,3200,4800,7200,10800,16000,estimate*.8,estimate*1.15];
  const scales=new Set([minimum,...widths.map(w=>clamp((Math.round(w/40)*40-172)/axis,minimum,150000/axis))]);
  const candidates=[...scales].map(scale=>candidate(network,scale,viewport,view));
  // Refine near the best width, after lane packing has accounted for actual
  // labels and the logical clock. Text and engineering time remain unscaled.
  const best=candidates.slice().sort((a,b)=>a.score-b.score)[0];
  for(const factor of [.85,1.15])candidates.push(candidate(network,clamp(best.scale*factor,minimum,150000/axis),viewport,view));
  return candidates.sort((a,b)=>a.score-b.score)[0];
}
const timeGeometry=(network,options)=>geometry(network,{...options,view:'time'});
const logicGeometry=(network,options)=>geometry(network,{...options,view:'logic'});
const motionStyle='<style>@keyframes grid-flow{to{stroke-dashoffset:-32}}.network-flow{animation:grid-flow 1.8s linear infinite;pointer-events:none;stroke-linecap:round;fill:none;stroke-dasharray:4 28;stroke-width:3.6;opacity:.8}@media(prefers-reduced-motion:reduce){.network-flow{animation:none;display:none}}</style>';

function renderEngineeringNetwork(network,options={}){
  const view=options.view??'time',timed=view==='time';
  const scope=options.unit;
  const drawing=scope?{...network,arrows:network.arrows.map(a=>a.label.startsWith(scope+' ')?{...a,label:a.label.slice(scope.length+1)}:a)}:network;
  const layout=geometry(drawing,{...options,view}),{width,height,scale,locations,routeY,labels,margin,radius,titleLines,rulerTop}=layout;
  const animated=options.animated===true,caption=timed?'双代号时标网络图':'双代号网络图';
  const schedule=network.draft?`结构初稿 · ${network.missing} 道工期待填写 · 未计算总工期与关键线路`:
    `${network.estimatedCount?'占位工期计算':'计算工期'} ${network.duration} 天${network.estimatedCount?' · '+network.estimatedCount+' 道工期待估算':''}`;
  const crop=options.present?rulerTop-(timed?16:0):0,shownHeight=options.present?height-crop-38:height;
  const lines=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${shownHeight}" viewBox="0 ${crop} ${width} ${shownHeight}" data-layout="adaptive-${timed?'time':'logic'}" data-pixels-per-day="${timed?scale:''}" role="img" font-family="Microsoft YaHei UI, Segoe UI, sans-serif"><title>${escape(network.title)} — ${caption}</title>`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,animated&&options.embedMotionStyle!==false?motionStyle:''];
  if(!options.present)lines.push(
    `<rect x="8" y="8" width="${width-16}" height="${height-16}" fill="none" stroke="#cddbe6"/><rect x="28" y="25" width="5" height="25" rx="2" fill="#087691"/>`,
    ...titleLines.map((line,i)=>`<text x="46" y="${46+i*32}" font-size="23" font-weight="700" fill="#14304a">${escape(line)}</text>`),
    `<text x="28" y="${rulerTop-18}" font-size="15" fill="#465f75">${caption} · ${timed?'最早时间方案 / 等比例逻辑日':'逻辑结构 / 箭长不表示时间'} · ${schedule}</text>`);
  if(timed){
    const minimum=Math.max(1,Math.ceil(82/scale),Math.ceil(network.duration/200));
    const magnitude=10**Math.floor(Math.log10(minimum));
    const tick=[1,2,5,10].map(n=>n*magnitude).find(n=>n>=minimum);
    const ticks=Array.from({length:Math.floor(network.duration/tick)+1},(_,i)=>i*tick);
    if(ticks.at(-1)!==network.duration){if(network.duration-ticks.at(-1)<tick/2&&ticks.length>1)ticks.pop();ticks.push(network.duration);}
    for(const y of [rulerTop,height-68])lines.push(`<rect x="${margin}" y="${y}" width="${network.duration*scale}" height="24" fill="#f9fafb" stroke="#9ca3af"/>`);
    for(const day of ticks){
      const x=margin+day*scale;
      lines.push(`<path d="M${x} ${rulerTop+24} V${height-68}" stroke="#e5e7eb"/><path d="M${x} ${rulerTop} v24 M${x} ${height-68} v24" stroke="#9ca3af"/>`);
      for(const y of [rulerTop+17,height-51])lines.push(`<text x="${x}" y="${y}" font-size="15" text-anchor="middle" fill="#344054" stroke="#f9fafb" stroke-width="3" paint-order="stroke">D${day}</text>`);
    }
  }else lines.push(`<path d="M24 ${rulerTop} H${width-24}" stroke="#d1d5db"/>`);
  function path(d,color,dashed=false,critical=false){return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${critical?3:1.6}"${dashed?' stroke-dasharray="6 4"':''}/>`;}
  const deferredLabels=[];
  for(const arrow of network.arrows){
    const from=layout.resume?.get(arrow.id)??locations.get(arrow.from),to=locations.get(arrow.to),y=routeY.get(arrow.id),endWork=timed?margin+arrow.earlyFinish*scale:to.x;
    const color=arrow.kind==='lag'?'#96570a':arrow.critical?'#c4262e':'#202a36';
    const points=routePoints(from,to,y),hit=polyline(points),dummy=arrow.kind==='dummy';
    let content=`<path d="${hit}" fill="none" stroke="transparent" stroke-width="16" pointer-events="stroke"/>`;
    for(const segment of strokes(points,endWork,timed))content+=path(segment.d,color,dummy&&!segment.wave,arrow.critical);
    if(animated)content+=`<path d="${hit}" class="network-flow" stroke="${color}"/>`;
    content+=`<path d="${arrowhead(points,radius+1)}" fill="${color}"/>`;
    const timing=network.draft?activityText(arrow):`ES D${arrow.earlyStart} EF D${arrow.earlyFinish}｜TF ${arrow.totalFloat} FF ${arrow.freeFloat}`;
    lines.push(`<g data-activity="${escape(arrow.activityId??'')}" data-kind="${arrow.kind}" data-critical="${arrow.critical??'pending'}" data-from="${arrow.from}" data-to="${arrow.to}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}｜${arrow.from}→${arrow.to}｜${timing}</title>${content}</g>`);
    const box=labels.get(arrow.id);
    if(box)deferredLabels.push(`<g data-activity="${escape(arrow.activityId??'')}" data-label-for="${escape(arrow.id)}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}</title>`+
      (options.present?`<rect x="${box.left-3}" y="${box.top-3}" width="${box.width+6}" height="${box.height+6}" rx="5" fill="#d6f2f7" visibility="hidden"/>`:'')+
      box.lines.map((line,index)=>`<text x="${box.x}" y="${box.top+18+index*24}" text-anchor="middle" font-size="17" font-weight="600" fill="${color}" stroke="#fff" stroke-width="5" paint-order="stroke">${escape(line)}</text>`).join('')+
      `<text data-duration-for="${escape(arrow.id)}" x="${box.x}" y="${box.durationY}" text-anchor="middle" font-size="16" fill="${box.duration===undefined?'#92540a':color}" stroke="#fff" stroke-width="5" paint-order="stroke">${activityText(arrow)}</text></g>`);
  }
  lines.push(...deferredLabels);
  for(const p of layout.resume?.values()??[]){
    const end=locations.get(p.event);
    lines.push(`<g data-resume="${p.event}"><title>接上一行事件 ${p.event}</title><rect x="${p.x-38}" y="${p.y-16}" width="68" height="32" rx="6" fill="#e8f3f8" stroke="#6999ad"/><text x="${p.x-4}" y="${p.y+5}" text-anchor="middle" font-size="15" font-weight="600" fill="#166082">接 ${p.event}</text><text x="${end.x+29}" y="${end.y+6}" font-size="19" fill="#397c93">↵</text></g>`);
  }
  for(const event of network.events){
    const p=locations.get(event.id),boundary=event.id===network.start||event.id===network.finish;
    const time=network.draft?'':`｜最早 D${event.early}｜最迟 D${event.late}`;
    lines.push(`<g data-event="${event.id}"><title>事件 ${event.id}${time}${event.milestones.length?'｜'+escape(event.milestones.map(row=>row.label).join(' / ')):''}</title><circle cx="${p.x}" cy="${p.y}" r="${radius}" fill="#fff" stroke="#202a36" stroke-width="1.8"/><text x="${p.x}" y="${p.y+5.5}" text-anchor="middle" font-size="${event.id>=100?15:16}" font-weight="700" fill="#17212e">${event.id}</text>${boundary?`<text x="${p.x}" y="${p.y+47}" text-anchor="middle" font-size="15" fill="#465f75">${event.id===network.start?'开始':'完成'}</text>`:''}</g>`);
  }
  const legend=layout.resume?'↵ 转下一行 · “接”沿用上行末事件编号 · 名称在上 / 工期在下':'虚线 虚工作（0天） · 橙线 显式等待 · 名称在上 / 工期在下';
  if(!options.present)lines.push(`<text x="28" y="${height-25}" font-size="14" fill="#465f75">${network.draft?'棕色 待填写':'粗红线 关键工作'} · ${legend}${timed?' · 波形 自由时差（FF）':''}</text>`);
  lines.push('</svg>');
  return lines.join('\n');
}
const renderTimeNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'time'});
const renderLogicNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'logic'});
module.exports={timeGeometry,logicGeometry,renderTimeNetwork,renderLogicNetwork,motionStyle};
