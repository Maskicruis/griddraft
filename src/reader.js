'use strict';

// Shared by the desktop dialog and the exported, offline HTML file.
const GridReader=(()=>{
  // Move the original SVG headings to the visible edge. Only the displayed
  // copy is changed, so the printed and exported sheet keeps its coordinates.
  function freeze(svg,pane){
    if(!svg?.dataset.layout)return ()=>{};
    const ruler=svg.querySelector('[data-ruler="top"]');
    const bands=Number(svg.dataset.gutter)?[...svg.querySelectorAll('[data-band]')]:[];
    for(const g of bands)svg.append(g);
    if(ruler)svg.append(ruler);
    let left,top;
    return ()=>{
      const v=svg.viewBox.baseVal,b=svg.getBoundingClientRect(),c=pane.getBoundingClientRect();
      if(!b.width)return;
      const scale=b.width/v.width;
      const x=Math.max(0,(c.left-b.left)/scale-10);
      const y=ruler?Math.max(0,(c.top-b.top)/scale+v.y-Number(ruler.dataset.base)):0;
      if(left!==x)for(const g of bands)g.setAttribute('transform','translate('+x+' 0)');
      if(ruler&&top!==y)ruler.setAttribute('transform','translate(0 '+y+')');
      left=x;top=y;
    };
  }
  function sections(svg,select,choose){
    const list=new Map();
    for(const b of svg?.querySelectorAll('[data-band]')||[]){
      const {band,first}=b.dataset;
      if(first&&band&&!list.has(band))list.set(band,first);
    }
    select.hidden=list.size<2;
    select.replaceChildren(new Option('定位施工阶段',''),...[...list].map(([name,id],i)=>new Option((i+1)+'  '+name,id)));
    select.onchange=()=>{if(select.value)choose(select.value);};
  }
  // Walk through dummy links and explicit waits, but stop at the first
  // real activities. The chronological list alone cannot show a fork/join.
  function connections(svg,id,jump){
    if(!svg||!id)return null;
    const arcs=[...svg.querySelectorAll('[data-kind][data-from][data-to]')].map(n=>n.dataset);
    const work=arcs.find(a=>a.activity===id);
    if(!work)return null;
    const labels=new Map([...svg.querySelectorAll('[data-label-for][data-activity]')].map(n=>[n.dataset.activity,n.querySelector('title')?.textContent]));
    const picker=document.createElement('select');
    picker.className='gd-links';
    picker.setAttribute('aria-label','沿箭线查找紧前或紧后工作');
    const counts=[];
    for(const [side,other,name] of [['from','to','紧前'],['to','from','紧后']]){
      const group=document.createElement('optgroup'),events=new Set([work[side]]);
      group.label=name+'工作';
      for(const event of events)for(const a of arcs)if(a[other]===event){
        if(!a.activity){events.add(a[side]);continue;}
        group.append(new Option(a.from+'–'+a.to+'  '+(labels.get(a.activity)||a.activity),a.activity));
      }
      counts.push(name+' '+group.children.length);
      if(group.children.length)picker.append(group);
    }
    if(!picker.children.length)return null;
    picker.prepend(new Option(counts.join('  /  '),'',true,true));
    picker.onchange=()=>{if(picker.value)jump(picker.value);};
    return picker;
  }
  function mount(root,deck,{close,save,selected}={}){
    root.innerHTML=
      '<header class="gd-head"><div class="gd-brand"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 16L15 6H27M5 16L15 26H27" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="5" cy="16" r="3.5"/><circle cx="27" cy="6" r="3.5"/><circle cx="27" cy="26" r="3.5"/></g></svg>GridDraft</div>'+
      '<strong class="gd-title"></strong><span class="gd-state"></span><button class="gd-save">导出演示 HTML</button><button class="gd-full">全屏</button><button class="gd-exit">退出演示</button></header>'+
      '<nav class="gd-tools"><button class="gd-home">‹ 总览</button><select class="gd-scope" aria-label="查看工程"></select>'+
      '<button class="gd-fold" hidden>逐台展开</button><div class="gd-switch"><button class="gd-logic">双代号结构</button><button class="gd-time">双代号时标</button></div>'+
      '<select class="gd-section" aria-label="定位施工阶段" hidden></select><select class="gd-filter" aria-label="讲解范围"></select><input class="gd-find" type="search" placeholder="查找工序或编号" aria-label="查找工序或编号">'+
      '<div class="gd-space"></div><button class="gd-fit" title="缩略浏览整张图（0）">全图</button><button class="gd-read" title="恢复阅读大小（1）">阅读</button><button class="gd-large" title="放大工序并跟随选中项（2）">大字</button>'+
      '<div class="gd-switch"><button class="gd-minus" aria-label="缩小">−</button><output class="gd-percent"></output><button class="gd-plus" aria-label="放大">＋</button></div></nav>'+
      '<div class="gd-pane" tabindex="0" aria-label="拖拽平移，滚轮缩放"><div class="gd-sheet"></div></div>'+
      '<footer class="gd-foot"><div class="gd-pager"><button class="gd-prev" aria-label="上一项" title="上一项（←）">‹</button><span class="gd-count"></span><button class="gd-next" aria-label="下一项" title="下一项（→）">›</button></div>'+
      '<div class="gd-info" aria-live="polite"><div><span class="gd-badge"></span><strong class="gd-name"></strong></div><div class="gd-detail"></div></div>'+
      '<select class="gd-member" aria-label="定位到具体机位" hidden></select><div class="gd-relations" hidden></div><button class="gd-open">查看工序 ›</button><span class="gd-hint">← → 逐项讲解　·　拖动平移　·　滚轮缩放</span>'+
      '<div class="gd-map" title="点击或拖动定位图纸"><canvas width="420" height="120"></canvas><i></i></div></footer>';
    const get=name=>root.querySelector('.gd-'+name);
    const scope=get('scope'),pane=get('pane'),sheet=get('sheet'),find=get('find'),filter=get('filter'),map=get('map');
    const frame=map.querySelector('i'),preview=map.querySelector('canvas');
    const abort=new AbortController(),listen=(target,type,fn,options)=>target.addEventListener(type,fn,{...options,signal:abort.signal});
    let page,svg,width,height,zoom=1,mode='read',timed=deck.timed,matches=[],current=null,drag=null,pin=()=>{},fold=true;
    const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
    const text=(key,value)=>{get(key).textContent=value;};
    text('title',deck.title);get('title').title=deck.title;
    get('save').hidden=!save;get('exit').hidden=!close;
    get('save').title=deck.pages.length>1?'导出本次演示的全部工程和视图':'导出本次演示的全部视图';
    get('full').hidden=!document.fullscreenEnabled;
    get('save').onclick=async()=>{
      const b=get('save');b.disabled=true;
      try{
        const result=await save();
        if(result)text('save','已导出 ✓');
      }catch(error){text('save','导出失败');text('detail',error.message);}
      finally{b.disabled=false;setTimeout(()=>{if(!abort.signal.aborted)text('save','导出演示 HTML');},2600);}
    };
    get('exit').onclick=()=>close?.();
    get('full').onclick=async()=>{
      try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
      catch{text('detail','当前窗口不支持切换全屏，可使用系统最大化。');}
    };
    listen(document,'fullscreenchange',()=>text('full',document.fullscreenElement?'退出全屏':'全屏'));
    deck.pages.forEach((p,i)=>scope.add(new Option(p.face?p.unit+' · '+p.face.split(' · ')[0]:p.name,String(i))));
    scope.hidden=deck.pages.length<2;
    scope.onchange=()=>open(Number(scope.value));
    get('home').onclick=()=>open(0);
    const locate=item=>!item?null:svg.querySelector(page.summary?'[data-module="'+item.id+'"]':'[data-label-for][data-activity="'+item.id+'"]');

    // The minimap is schematic. Independent x/y scaling keeps very long
    // chains navigable without changing the engineering drawing or its ruler.
    function drawMap(){
      const ctx=preview.getContext('2d');
      ctx.clearRect(0,0,420,120);
      ctx.save();ctx.scale(420/width,120/height);ctx.translate(0,-svg.viewBox.baseVal.y);
      ctx.lineWidth=Math.max(5,height/55);
      for(const group of svg.querySelectorAll('[data-kind]')){
        const line=group.querySelector('path');
        ctx.strokeStyle=group.dataset.critical==='true'?'#bb484e':group.dataset.kind==='dummy'?'#b4c5d3':'#456982';
        ctx.stroke(new Path2D(line.getAttribute('d')));
      }
      for(const node of svg.querySelectorAll(svg.dataset.faceOverview?'[data-module]':'[data-module],[data-source]')){
        const t=node.transform.baseVal.getItem(0).matrix;
        ctx.fillStyle=node.dataset.module?'#5282a0':'#93adbf';
        ctx.fillRect(t.e+20,t.f+(svg.dataset.faceOverview?0:88),node.getBBox().width,node.getBBox().height);
      }
      ctx.restore();
    }
    function reflect(){
      pin();
      const r=sheet.getBoundingClientRect(),v=pane.getBoundingClientRect();
      const w=Math.min(1,pane.clientWidth/r.width),h=Math.min(1,pane.clientHeight/r.height);
      map.hidden=w>=1&&h>=1;
      if(map.hidden)return;
      frame.style.width=w*100+'%';frame.style.height=h*100+'%';
      frame.style.left=clamp((v.left-r.left)/r.width,0,1-w)*100+'%';
      frame.style.top=clamp((v.top-r.top)/r.height,0,1-h)*100+'%';
    }
    function panTo(x,y){
      const s=sheet.getBoundingClientRect(),v=pane.getBoundingClientRect();
      pane.scrollBy(s.left-v.left+x*zoom-pane.clientWidth/2,s.top-v.top+y*zoom-pane.clientHeight/2);
      reflect();
    }
    function mapMove(e){
      const box=map.getBoundingClientRect();
      panTo((e.clientX-box.left)/box.width*width,(e.clientY-box.top)/box.height*height);
    }
    map.onpointerdown=e=>{map.setPointerCapture(e.pointerId);mapMove(e);};
    map.onpointermove=e=>{if(map.hasPointerCapture(e.pointerId))mapMove(e);};
    pane.onscroll=reflect;
    function focus(){
      const target=locate(current);
      if(!target){pane.scrollTo(0,0);reflect();return;}
      const box=target.getBoundingClientRect(),area=sheet.getBoundingClientRect();
      panTo((box.left+box.width/2-area.left)/zoom-(Number(svg.dataset.gutter)||0)/2,(box.top+box.height/2-area.top)/zoom);
    }
    const fit=()=>Math.min((pane.clientWidth-32)/width,(pane.clientHeight-32)/height,1.65);
    function changeZoom(next,policy='custom',event){
      const before=sheet.getBoundingClientRect(),v=pane.getBoundingClientRect();
      const x=event?.clientX??v.left+pane.clientWidth/2,y=event?.clientY??v.top+pane.clientHeight/2;
      const prev=zoom;
      mode=policy;
      zoom=clamp(next,Math.min(.04,fit()),4);
      sheet.style.width=width*zoom+'px';sheet.style.height=height*zoom+'px';
      text('percent',(zoom<.01?(zoom*100).toFixed(2):Math.round(zoom*100))+'%');
      for(const b of ['fit','read','large'])get(b).setAttribute('aria-pressed',String(mode===b));
      if(mode==='fit')pane.scrollTo(0,0);
      else if(mode==='read'||mode==='large')focus();
      else{
        const after=sheet.getBoundingClientRect();
        pane.scrollBy(after.left-x+(x-before.left)*zoom/prev,after.top-y+(y-before.top)*zoom/prev);
      }
      reflect();
    }
    function read(){changeZoom(Math.max(1,fit()),'read');}
    function large(){changeZoom(Math.max(1.45,fit()*1.18),'large');}
    get('large').onclick=large;
    get('fit').onclick=()=>changeZoom(fit(),'fit');
    get('read').onclick=read;
    get('plus').onclick=()=>changeZoom(zoom*1.2);
    get('minus').onclick=()=>changeZoom(zoom/1.2);
    listen(pane,'wheel',e=>{
      e.preventDefault();if(e.deltaY)changeZoom(zoom*(e.deltaY<0?1.12:1/1.12),'custom',e);
    },{passive:false});
    pane.ondblclick=e=>{if(!e.target.closest('[data-module]'))changeZoom(zoom<1?1.15:zoom*1.3,'custom',e);};
    function enter(item){
      const unit=item.members?.find(id=>id.toLowerCase()===find.value.trim().toLowerCase())||item.unit;
      const index=deck.pages.findIndex(p=>p.unit===unit);
      if(index>=0)open(index,unit===item.unit?item.target:unit+item.target.slice(item.unit.length));
    }
    get('open').onclick=()=>{if(current)enter(current);};
    function describe(){
      const i=matches.indexOf(current);
      text('count',(i+1)+' / '+matches.length);
      get('prev').disabled=i<=0;get('next').disabled=i>=matches.length-1;
      get('open').hidden=!current||!page.summary;
      get('badge').className='gd-badge';
      if(!current){
        text('badge',matches.length?'导览':'查找');
        text('name',matches.length?(page.summary?'选择工作面，查看施工工序':'点击箭线或名称讲解工序'):page.items.length?'没有匹配项':'仅含里程碑');
        text('detail',matches.length?(page.summary?'可搜索工作面、专业或机组编号。':svg.querySelector('[data-resume]')?'↵ 转下一行，“接”沿用上行末事件编号。':(page.missing?'棕色为待填工期':'红色为关键工作')+'　·　虚线为虚工作　·　'+(timed&&page.time?'波形为自由时差':'箭长不表示工期')):'');
      }else if(page.summary){
        text('badge','工作面');text('name',current.name+'　'+current.range);text('detail',current.info);
      }else{
        const a=current;
        get('badge').classList.toggle('gd-hot',!!a.critical);
        text('badge',a.critical?'关键工作':a.days===undefined?'待填写':'工作 '+a.from+'–'+a.to);
        text('name',a.name);
        text('detail',(a.stage?a.stage+'　·　':'')+a.id+'　·　事件 '+a.from+' → '+a.to+'　·　'+(a.days===undefined?'工期待填写':a.days+' 天')+
          (a.es===undefined?'　·　仅显示依赖关系':'　·　最早 D'+a.es+' – D'+a.ef+'　·　总时差 '+a.tf+' 天'));
      }
      get('hint').hidden=!!current;
      const face=page.summary?current:page.face?page:fold&&deck.pages[0]?.summary&&deck.pages[0].items.find(f=>f.members?.includes(current?.unit));
      const member=get('member');
      member.hidden=!(face?.members?.length>1);
      if(!member.hidden){
        member.replaceChildren(...face.members.map(id=>new Option(id,id)));
        member.value=page.unit||current?.unit||face.unit;
        member.onchange=()=>{
          const unit=member.value,id=page.summary?current.target:current?.id;
          const at=deck.pages.findIndex(p=>p.unit===unit);
          if(at>=0)open(at,id?unit+id.slice((page.unit||current.unit).length):null);
        };
      }
      const picker=!page.summary&&current&&connections(svg,current.id,id=>{
        const item=page.items.find(a=>a.id===id);
        if(!matches.includes(item)){find.value='';filter.value='all';matches=page.items;}
        choose(matches.indexOf(item));pane.focus({preventScroll:true});
      });
      get('relations').hidden=!picker;
      get('relations').replaceChildren(...(picker?[picker]:[]));
      get('name').title=get('name').textContent;get('detail').title=get('detail').textContent;
    }
    function highlight(){
      for(const n of svg.querySelectorAll('.gd-active'))n.classList.remove('gd-active');
      if(!current)return;
      locate(current)?.classList.add('gd-active');
      if(!page.summary)for(const n of svg.querySelectorAll('[data-kind][data-activity="'+current.id+'"],[data-event="'+current.from+'"],[data-resume="'+current.from+'"],[data-event="'+current.to+'"]'))n.classList.add('gd-active');
    }
    function choose(i){
      current=matches[i]||null;
      highlight();describe();
      if(current){if(zoom<1)read();else focus();}
    }
    function step(delta){
      const i=matches.indexOf(current)+delta;
      if(i>=0&&i<matches.length)choose(i);
    }
    get('prev').onclick=()=>step(-1);get('next').onclick=()=>step(1);
    function search(auto=true){
      const q=find.value.trim().toLowerCase();
      matches=page.items.filter(a=>(filter.value==='all'||(filter.value==='critical'?a.critical:a.days===undefined))&&
        [a.id,a.name,a.range,a.info,...(a.members||[])].some(str=>str?.toLowerCase().includes(q)));
      choose(auto?0:-1);
    }
    find.oninput=()=>search();filter.onchange=()=>{search();pane.focus({preventScroll:true});};
    function paint(){
      const time=timed&&!!page.time;
      const drawing=new DOMParser().parseFromString(time?page.time:page.svg,'image/svg+xml').documentElement;
      if(drawing.localName!=='svg')throw Error('无法显示演示图。');
      svg=document.importNode(drawing,true);
      sheet.replaceChildren(svg);
      pin=freeze(svg,pane);
      sections(svg,get('section'),id=>{
        find.value='';filter.value='all';matches=page.items;choose(matches.findIndex(a=>a.id===id));pane.focus({preventScroll:true});
      });
      width=svg.viewBox.baseVal.width;height=svg.viewBox.baseVal.height;
      get('logic').setAttribute('aria-pressed',String(!time));get('time').setAttribute('aria-pressed',String(time));
      get('time').disabled=!page.time;get('time').title=page.time?'等比例逻辑日':'工期待填写，暂不能计算时标';
      get('logic').parentElement.hidden=!!page.summary;
      drawMap();highlight();describe();if(mode==='large')large();else read();
    }
    get('logic').onclick=()=>{timed=false;paint();};
    get('time').onclick=()=>{timed=true;paint();};
    get('fold').onclick=()=>{
      fold=!fold;
      const face=fold&&deck.pages[0].items.find(f=>f.members?.includes(current?.unit));
      open(Number(scope.value),face?face.unit+current.id.slice(current.unit.length):current?.id);
    };
    function open(index,target){
      const full=deck.pages[index];
      if(full.compact&&target&&!full.compact.items.some(it=>it.id===target))fold=false;
      page=fold&&full.compact||full;scope.value=String(index);
      get('fold').hidden=!full.compact;get('fold').textContent=fold?'逐台展开':'合并同工序';
      text('title',page.face?page.face+'　'+page.range+(page.members.length>1?' · 共用工序':''):full.compact&&fold?'工作面合并读图 · '+page.items.length+' 道，展开 '+full.items.length+' 道':deck.title);
      get('home').hidden=!deck.pages[0].summary||index===0;
      filter.replaceChildren(new Option(page.summary?'全部工作面':'全部工序','all'));
      if(!page.summary){
        if(page.missing)filter.add(new Option('工期待填','missing'));
        else if(page.items.some(a=>a.critical))filter.add(new Option('关键工作','critical'));
      }
      filter.hidden=filter.options.length===1;
      find.placeholder=page.summary?'查找工作面、机组或专业':'查找工序或编号';
      find.value='';matches=page.items;current=matches.find(a=>a.id===target)||null;
      text('state',page.missing?'结构初稿 · '+page.missing+' 道工期待填':(page.unit?'单位工程内部 · ':'')+(page.estimated?'占位工期':'计算工期')+'　'+page.duration+' 天');
      paint();pane.focus({preventScroll:true});
      const marker=page.markers?.find(m=>m.id===target);
      if(marker){
        const node=svg.querySelector('[data-event="'+marker.event+'"]');
        node.classList.add('gd-active');node.scrollIntoView({block:'center',inline:'center'});
        text('badge','里程碑');text('name',marker.label);text('detail',marker.id+'　·　事件 '+marker.event);
      }
    }
    pane.onpointerdown=e=>{
      if(e.button!==0)return;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:pane.scrollLeft,top:pane.scrollTop,hit:e.target.closest('[data-module],[data-activity]')};
      pane.setPointerCapture(e.pointerId);
    };
    pane.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const x=drag.x-e.clientX,y=drag.y-e.clientY;
      if(Math.hypot(x,y)>4)drag.moved=true;
      if(drag.moved)pane.scrollTo(drag.left+x,drag.top+y);
    };
    pane.onpointercancel=()=>{drag=null;};
    pane.onpointerup=e=>{
      const d=drag;drag=null;
      if(!d||d.moved||!d.hit||d.id!==e.pointerId)return;
      const item=page.items.find(a=>a.id===(d.hit.dataset.module||d.hit.dataset.activity));
      if(!item)return;
      if(page.summary){enter(item);return;}
      if(!matches.includes(item)){find.value='';filter.value='all';matches=page.items;}
      choose(matches.indexOf(item));
    };
    listen(document,'keydown',e=>{
      if(e.target===find){if(e.key==='Enter'){e.preventDefault();step(1);}return;}
      if(e.target.tagName==='SELECT'||e.metaKey||e.ctrlKey||e.altKey)return;
      const node=e.target.closest('[data-module]');
      if(node&&['Enter',' '].includes(e.key)){e.preventDefault();enter(page.items.find(a=>a.id===node.dataset.module));return;}
      const keys={ArrowLeft:()=>step(-1),ArrowRight:()=>step(1),Home:()=>choose(0),End:()=>choose(matches.length-1),
        '0':()=>get('fit').click(),'1':read,'2':large,'+':()=>get('plus').click(),'=':()=>get('plus').click(),'-':()=>get('minus').click()};
      if(Object.hasOwn(keys,e.key)){e.preventDefault();keys[e.key]();}
    });
    open(deck.initial,selected);
    const resize=new ResizeObserver(()=>{if(mode==='read')read();else if(mode==='fit')changeZoom(fit(),'fit');else if(mode==='large')large();else reflect();});
    resize.observe(pane);
    return ()=>{abort.abort();resize.disconnect();root.replaceChildren();if(close&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});};
  }
  return {mount,freeze,sections,connections};
})();
