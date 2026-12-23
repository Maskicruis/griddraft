'use strict';
const {trades}=require('./face-view.cjs');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const colors={wind:'#057b83',substation:'#955e0e',collector:'#3a60ac',road:'#6854a4'};
const symbol={
  wind:'M16 13 L16 3 M16 13 L5 20 M16 13 L27 20 M15 17 L14 29 H18 L17 17 M13.5 13 A2.5 2.5 0 1 0 18.5 13 A2.5 2.5 0 1 0 13.5 13',
  substation:'M3 12 L16 4 L29 12 H3 M6 13 V28 H26 V13 M17 15 L13 20 H19 L15 25',
  collector:'M12 7 A4 4 0 1 0 20 7 A4 4 0 1 0 12 7 M2 24 A4 4 0 1 0 10 24 A4 4 0 1 0 2 24 M22 24 A4 4 0 1 0 30 24 A4 4 0 1 0 22 24 M14 11 L8 20 M18 11 L24 20 M10 24 H22',
  road:'M11 4 L4 28 M21 4 L28 28 M16 5 V10 M16 14 V19 M16 23 V28'
};
const shorten=(s,n)=>[...s].length>n?[...s].slice(0,n-1).join('')+'…':s;
function overview(summary,{present}){
  const rows=summary.faces;
  const gates=['PROJECT.START','PROJECT.ENERGIZE','PROJECT.FINISH'].map(id=>summary.nodes.find(n=>n.sourceIds.length===1&&n.sourceIds[0]===id)).filter(Boolean);
  const width=1020,top=present?0:70,head=top+(gates.length?62:0),y0=head+40;
  const height=y0+rows.length*68+44;
  const text=(x,y,v,size=16,color='#183750',weight=500)=>`<text x="${x}" y="${y}" font-weight="${weight}" font-size="${size}" fill="${color}">${esc(v)}</text>`;
  const rect=(x,y,w,h,fill,rx=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
  const schedule=summary.draft?'全场 '+summary.missing+' 处工期待填，暂未计算总工期':'源网络'+(summary.estimatedCount?'占位':'')+'工期 '+summary.duration+' 天';
  const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" data-face-overview="true" font-family="Microsoft YaHei UI,Segoe UI,sans-serif">`,
    '<title>'+esc(summary.title)+' · 工作面总览 · '+schedule+'</title>',
    rect(0,0,width,height,'white')];
  if(!present)parts.push(text(22,33,'工作面总览',24,'#12364c',700),text(182,32,shorten(summary.title,32),17,'#45657a'),
    text(22,58,schedule+'　·　点击工作面查看共用工序，选择机组可对照单台数据',15,'#506f82'));
  if(gates.length){
    parts.push(rect(16,top+9,988,44,'#eaf4f8',7),text(31,top+37,'全场控制点',16,'#375c70',700));
    gates.forEach((m,i)=>{
      const x=162+i*281;
      parts.push(`<g data-source="${esc(m.sourceIds[0])}" transform="translate(${x} ${top+31})"><title>${esc(m.label)}</title><path d="M0 -6 L6 0 L0 6 L-6 0 Z" fill="#0d8392"/>`+
        text(15,6,shorten(m.label,14),16,'#173850',600)+'</g>');
    });
  }
  for(const [x,name] of [[30,'工作面与专业'],[344,'施工范围'],[572,'共用工序'],[710,'工期状态'],[900,'查看']])parts.push(text(x,head+26,name,15,'#537086',600));
  rows.forEach((r,i)=>{
    const accent=colors[r.type],measure=trades[r.type].measure,repeat=r.units.length>1;
    const count=r.stepCount+' 道'+(repeat?' / '+measure:'');
    const state=r.missing?r.missing+' 道待填'+(repeat?' / '+measure:''):r.estimated?'含占位工期':'已填写';
    const detail=r.range.length>20?r.units[0]+' 等'+r.quantity:r.range+'  ·  '+r.quantity;
    const scope=shorten(detail,19);
    parts.push(`<g data-module="${r.id}" data-unit="${esc(r.units[0])}" role="link" tabindex="0" aria-label="${esc(r.label+' '+r.range+' 查看工序')}" transform="translate(0 ${y0+i*68})" style="cursor:pointer">`,
      '<title>'+esc(r.label+'　'+r.units.join('、')+'　'+count+'　'+state)+'</title>',
      rect(16,0,988,62,i%2?'#f6f9fc':'#edf5f9',7),rect(16,9,4,44,accent,2),
      `<path transform="translate(32 15)" stroke="${accent}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" fill="none" d="${symbol[r.type]}"/>`,
      text(78,38,r.label,r.label.length>13?17:20,'#153750',700),text(344,37,scope,scope.length>15?15:17,'#315069',600),
      text(572,37,count,17,'#193c55',600),text(710,37,state,16,r.missing||r.estimated?'#945310':'#08705d',600),
      text(896,37,repeat?'共用工序':'查看工序',16,'#076e85',600),'<path d="M976 25 l6 6 -6 6" fill="none" stroke="#08778d" stroke-width="2"/></g>');
  });
  parts.push(text(22,height-16,'各专业独立编号。相同工作面中，工序、工期及前后关系一致的单位合并显示，差异项分列。',15,'#506c80'),'</svg>');
  return parts.join('\n');
}
module.exports={overview};
