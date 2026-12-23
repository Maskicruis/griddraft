'use strict';
const {polyline,strokes,headOnRoute}=require('./network-route.cjs');
const {wrap,activityText}=require('./sheet-layout.cjs');
const {planSheet}=require('./sheet-check.cjs');

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const timeGeometry=(network,options)=>planSheet(network,{...options,view:'time'}).layout;
const logicGeometry=(network,options)=>planSheet(network,{...options,view:'logic'}).layout;

const motionStyle='<style>@keyframes grid-flow{to{stroke-dashoffset:-32}}.network-flow{animation:grid-flow 1.8s linear infinite;pointer-events:none;stroke-linecap:round;fill:none;stroke-dasharray:4 28;stroke-width:3.6;opacity:.8}@media(prefers-reduced-motion:reduce){.network-flow{animation:none;display:none}}</style>';

function partitions(lines,layout,timed){
  const {bands,width,gutter,rulerTop,bottom}=layout;
  const top=rulerTop+(timed?34:0);
  for(const [index,b] of bands.entries()){
    const h=b.bottom-b.top,cy=(b.top+b.bottom)/2;
    lines.push(`<rect x="10" y="${b.top}" width="${width-20}" height="${h}" fill="${index%2?'#f3f8fc':'#ffffff'}"/><g data-band="${escape(b.title)}" data-first="${escape(b.first??'')}" pointer-events="none">`);
    if(gutter){
      lines.push(`<rect x="10" y="${b.top}" width="${gutter-10}" height="${h}" fill="${index%2?'#dfedf5':'#e9f3f8'}" stroke="#bfd4df"/>`);
      if(b.face){
        const f=b.face;
        const range=f.range.length>15?f.units[0]+' 等'+f.quantity:f.range;
        const shared=f.units.length>1,offset=shared?12:0;
        lines.push(`<title>${escape(f.label+'　'+f.units.join('、'))}</title>`,
          `<text x="24" y="${cy-12-offset}" font-size="${f.label.length>14?12:14}" font-weight="600" fill="#067184">${escape(f.label)}</text>`,
          `<text x="24" y="${cy+16-offset}" font-size="17" font-weight="700" fill="#173751">${escape(range)}</text>`);
        if(shared)lines.push(`<text x="24" y="${cy+28}" font-size="14" fill="#406582">${escape(f.quantity+' · 单'+f.measure+'工期')}</text>`);
      }else if(b.title){
        let words=wrap(b.title,(gutter-29)*20/17);
        if(words.length>1){
          const cut=b.title.search(/(吊装|工程施工|工程|及|与|安装|试运行|施工|调试)/);
          if(cut>1&&b.title.length-cut<=7)words=[b.title.slice(0,cut),b.title.slice(cut)];
          else if(b.title.length<=12)words=wrap(b.title,Math.ceil(b.title.length/2)*20.5);
        }
        const y=cy+17-(words.length-1)*11;
        const section=b.first?'阶段 '+String(b.number).padStart(2,'0')+(b.parts>1?'  /  '+b.part+'·'+b.parts:''):'单位工程';
        lines.push(`<text x="26" y="${y-29}" font-size="14" font-weight="600" fill="#067184">${section}</text>`);
        words.forEach((word,j)=>lines.push(`<text x="26" y="${y+j*22}" font-size="17" font-weight="700" fill="#173751">${escape(word)}</text>`));
      }
    }
    lines.push(`</g><path d="M10 ${b.top} H${width-10}" stroke="${gutter?'#b6cbd9':'#d6e2ea'}"/>`);
  }
  lines.push(`<path d="M10 ${bottom} H${width-10}${gutter?' M'+gutter+' '+top+' V'+bottom:''}" stroke="#b6cbd9"/>`);
}

// Strong labeled divisions, light subdivisions. The last labeled tick is
// always the exact end, including a fractional day. Never round to a date.
function scaleMarks(layout,days){
  const unit=layout.scale;
  const min=Math.max(.5,(days>=1000?104:days>=100?86:64)/unit,days/300);
  const magnitude=10**Math.floor(Math.log10(min));
  const step=[1,2,5,10].map(n=>n*magnitude).find(n=>n>=min);
  const values=Array.from({length:Math.floor(days/step)+1},(_,i)=>i*step);
  if(values.at(-1)!==days){
    if((days-values.at(-1))*unit<70&&values.length>1)values.pop();
    values.push(days);
  }
  return {step,values};
}
function scaleLines(lines,layout,days){
  const {width,margin,gutter,rulerTop,bottom,scale}=layout;
  const {step,values}=scaleMarks(layout,days);
  const spacing=step<=1&&scale>=50?.5:step>5?step/5:1;
  if(spacing*scale>13&&days/spacing<1500){
    for(let j=0;j<=days/spacing;j++){
      const day=j*spacing;if(values.includes(day))continue;
      const x=margin+day*scale;
      lines.push(`<path d="M${x} ${rulerTop+34} V${bottom}" stroke="#deebf3" stroke-dasharray="3 4"/>`);
    }
  }
  for(const day of values){
    const x=margin+day*scale;
    lines.push(`<path d="M${x} ${rulerTop+34} V${bottom}" stroke="#c7d8e4"/>`);
  }
  for(const y of [rulerTop,bottom]){
    lines.push(`<g data-ruler="${y===bottom?'bottom':'top'}" data-base="${y}"><rect x="10" y="${y}" width="${width-20}" height="34" fill="#e4eff6" stroke="#b8cedc"/>`);
    if(gutter)lines.push(`<text x="24" y="${y+23}" font-size="16" font-weight="600" fill="#20465c">逻辑日</text>`);
    for(const day of values){
      const x=margin+day*scale;
      // Schedules shorter than one day can have both labels very close.
      const anchor=days*scale<70&&days>0?(day===0?'end':'start'):'middle';
      lines.push(`<path d="M${x} ${y+27} v7" stroke="#59829e"/><text x="${x}" y="${y+22}" text-anchor="${anchor}" font-size="16" font-weight="600" fill="#264c66">D${day}</text>`);
    }
    lines.push('</g>');
  }
}

function renderEngineeringNetwork(network,options={}){
  const view=options.view??'time',timed=view==='time';
  const {layout,routing,audit}=planSheet(network,{...options,view});
  const {width,height,scale,locations,labels,margin,radius,titleLines,rulerTop}=layout;
  if(options.inspect)options.inspect(audit);
  const animated=options.animated===true,caption=timed?'双代号时标网络图':'双代号网络图';
  const schedule=network.draft?`结构初稿 · ${network.originalMissing??network.missing} 道工期待填写 · 未计算总工期与关键线路`:
    `${network.estimatedCount?'占位工期计算':'计算工期'} ${network.duration} 天${network.estimatedCount?' · '+network.estimatedCount+' 道工期待估算':''}`;
  const crop=options.present?rulerTop-8:0,shownHeight=options.present?height-crop-44:height;
  const lines=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${shownHeight}" viewBox="0 ${crop} ${width} ${shownHeight}" data-layout="adaptive-${timed?'time':'logic'}" data-gutter="${layout.gutter}" data-pixels-per-day="${timed?scale:''}" role="img" font-family="Microsoft YaHei UI, Segoe UI, sans-serif"><title>${escape(network.title)} — ${caption}</title>`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,animated&&options.embedMotionStyle!==false?motionStyle:''];
  if(!options.present)lines.push(
    `<rect x="9" y="9" width="${width-18}" height="${height-18}" fill="none" stroke="#89aabe" stroke-width="1.6"/><path d="M24 24 v44" stroke="#047d8c" stroke-width="5"/>`,
    ...titleLines.map((line,i)=>`<text x="39" y="${39+i*31}" font-size="23" font-weight="700" fill="#14304a">${escape(line)}</text>`),
    `<text x="39" y="${rulerTop-18}" font-size="16" fill="#345673">${network.faces?'工作面合并读图 · ':''}${caption}　/　${timed?'等比例逻辑日':'箭长不表示时间'}　/　${schedule}</text>`);
  partitions(lines,layout,timed);
  if(timed)scaleLines(lines,layout,network.duration);
  const path=(d,color,dashed,critical)=>`<path d="${d}" fill="none" stroke="${color}" stroke-width="${critical?3:1.6}"${dashed?' stroke-dasharray="6 4"':''}/>`;
  const deferredLabels=[],colors=new Map(),arrivals=new Set();
  const shared=new Set();
  for(const a of network.arrows.slice().sort((a,b)=>Number(!!b.critical)-Number(!!a.critical))){
    const points=routing.routes.get(a.id),v=points.at(-1),p=points.at(-2);
    const key=[a.to,Math.sign(v.x-p.x),Math.sign(v.y-p.y)].join('/');
    if(arrivals.has(key))shared.add(a.id);
    arrivals.add(key);
  }
  for(const arrow of network.arrows.slice().sort((a,b)=>Number(!!a.critical)-Number(!!b.critical))){
    const endWork=timed?margin+arrow.earlyFinish*scale:locations.get(arrow.to).x;
    const color=arrow.critical?'#c4262e':arrow.kind==='lag'?'#96570a':'#202a36';
    colors.set(arrow.id,color);
    const points=routing.routes.get(arrow.id),hit=polyline(points),dummy=arrow.kind==='dummy';
    let content=`<path d="${hit}" fill="none" stroke="transparent" stroke-width="16" pointer-events="stroke"/>`;
    for(const segment of strokes(points,endWork,timed&&arrow.freeFloat>0))content+=path(segment.d,color,dummy&&!segment.wave,arrow.critical);
    if(animated&&!dummy)content+=`<path d="${hit}" class="network-flow" stroke="${color}"/>`;
    // Place a joining arrowhead at the bus when the end port is shared.
    content+=`<path d="${headOnRoute(points,radius,shared.has(arrow.id))}" fill="${color}"/>`;
    const timing=network.draft?activityText(arrow):`ES D${arrow.earlyStart} EF D${arrow.earlyFinish}｜TF ${arrow.totalFloat} FF ${arrow.freeFloat}`;
    lines.push(`<g data-activity="${escape(arrow.activityId??'')}" data-kind="${arrow.kind}" data-critical="${arrow.critical??'pending'}" data-from="${arrow.from}" data-to="${arrow.to}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}｜${arrow.from}→${arrow.to}｜${timing}</title>${content}</g>`);
    const box=labels.get(arrow.id);
    if(box)deferredLabels.push(`<g data-activity="${escape(arrow.activityId??'')}" data-label-for="${escape(arrow.id)}"><title>${escape((arrow.activityId??'')+' '+arrow.label)}</title>`+
      `<rect x="${box.left-3}" y="${box.top-3}" width="${box.width+6}" height="${box.height+6}" rx="5" fill="#d6f2f7" visibility="hidden"/>`+
      box.lines.map((line,index)=>`<text x="${box.x}" y="${box.top+20+index*26}" text-anchor="middle" font-size="20" font-weight="600" fill="${color}" stroke="#fff" stroke-width="4" paint-order="stroke">${escape(line)}</text>`).join('')+
      `<text data-duration-for="${escape(arrow.id)}" x="${box.x}" y="${box.durationY}" text-anchor="middle" font-size="17" font-weight="500" fill="${box.duration===undefined?'#9a5103':color}" stroke="#fff" stroke-width="4" paint-order="stroke">${activityText(arrow)}</text></g>`);
  }
  for(const {x,y,id} of routing.bridges){
    const d=`M${x} ${y-7}a7 7 0 0 1 0 14`;
    lines.push(`<g data-bridge="${id}" pointer-events="none"><path d="M${x} ${y-6} v12" stroke="white" stroke-width="5"/><path d="${d}" stroke="white" fill="none" stroke-width="7"/><path d="${d}" stroke="${colors.get(id)}" fill="none" stroke-width="2"/></g>`);
  }
  lines.push(...deferredLabels);
  for(const p of layout.resume?.values()??[]){
    const end=locations.get(p.event);
    lines.push(`<g data-resume="${p.event}"><title>接上一行事件 ${p.event}</title><rect x="${p.x-41}" y="${p.y-17}" width="75" height="34" rx="5" fill="#e6f1f5" stroke="#6194a7"/><text x="${p.x-4}" y="${p.y+6}" text-anchor="middle" font-size="16" font-weight="600" fill="#165d71">接 ${p.event}</text><text x="${end.x+28}" y="${end.y+6}" font-size="20" fill="#397c93">↵</text></g>`);
  }
  for(const event of network.events){
    const p=locations.get(event.id),boundary=event.id===network.start||event.id===network.finish;
    const time=network.draft?'':`｜最早 D${event.early}｜最迟 D${event.late}`;
    const marker=event.milestones.length>0;
    const symbol=boundary?(event.id===network.start?'开始':'完成'):marker?'里程碑':'';
    lines.push(`<g data-event="${event.id}"><title>事件 ${event.id}${time}${marker?'｜'+escape(event.milestones.map(row=>row.label).join(' / ')):''}</title><circle cx="${p.x}" cy="${p.y}" r="${radius}" fill="#fff" stroke="${marker?'#027689':'#243648'}" stroke-width="${marker?2.8:2}"/><text x="${p.x}" y="${p.y+6}" text-anchor="middle" font-size="${event.id>=100?16:17}" font-weight="700" fill="#17212e">${event.id}</text>${symbol?`<text x="${p.x+(boundary?(event.id===network.start?-21:21):0)}" y="${p.y+40}" text-anchor="middle" font-size="14" fill="#0b6879" stroke="white" stroke-width="4" paint-order="stroke">${symbol}</text>`:''}</g>`);
  }
  if(!options.present){
    const legend=layout.resume?'接续编号沿用上一行末事件  ·  上方为名称，下方为工期':'虚线  虚工作（0 天）  ·  等待  正时滞';
    lines.push(`<path d="M26 ${height-29}h30" stroke="${network.draft?'#96570a':'#c4262e'}" stroke-width="3"/><text x="65" y="${height-23}" font-size="15" fill="#36546a">${network.draft?'棕字  工期待填':'粗红线  关键工作'}　·　${legend}${timed?'　·　波形  自由时差（FF）':''}</text>`);
  }
  lines.push('</svg>');
  return lines.join('\n');
}
const renderTimeNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'time'});
const renderLogicNetwork=(network,options)=>renderEngineeringNetwork(network,{...options,view:'logic'});
module.exports={timeGeometry,logicGeometry,renderTimeNetwork,renderLogicNetwork,motionStyle};
