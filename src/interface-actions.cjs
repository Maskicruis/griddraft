'use strict';
const actions=new Set(['view','focus','layout','undo','redo','open','save','save_as','export_svg','export_events','new','project_info','import_project','import_excel','import_durations',
  'show_planning','show_durations','show_settings','configure_model','test_model','save_model','check_updates','download_update','install_update','open_project_folder','project_setup',
  'zoom','fit','readable','present','export_html','actual_size','motion','select_unit','show_audit','show_reference','show_demo','export_comparison','export_project_info','export_xlsx']);
function validateAction(args,graph){
  if(!actions.has(args.action))throw Error('不支持的界面操作。');const a={action:args.action};
  if(a.action==='view'){if(!['summary','time','logic','flow','timeline','table'].includes(args.view))throw Error('视图无效。');a.view=args.view;}
  if(a.action==='focus'){if(!['node','edge'].includes(args.kind)||(args.kind==='node'?graph.nodes:graph.edges).every(n=>n.id!==args.id))throw Error('定位对象不存在。');a.kind=args.kind;a.id=args.id;}
  if(a.action==='layout'){if(!['RIGHT','DOWN','LEFT','UP'].includes(args.direction??'RIGHT'))throw Error('排版方向无效。');a.direction=args.direction??'RIGHT';}
  if(a.action==='show_settings'){if(!['model','updates','plugins'].includes(args.section??'model'))throw Error('设置分类无效。');a.section=args.section??'model';}
  if(a.action==='configure_model')Object.assign(a,require('./settings.cjs').modelSettings(args));
  if(a.action==='zoom'){if(typeof args.scale!=='number'||args.scale<.05||args.scale>4)throw Error('缩放比例须为0.05至4。');a.scale=args.scale;}
  if(a.action==='motion'){if(typeof args.enabled!=='boolean')throw Error('请指定动画开启或关闭。');a.enabled=args.enabled;}
  if(a.action==='select_unit'){if(args.unit&&!graph.nodes.some(n=>n.unit===args.unit))throw Error('单位工程不存在。');a.unit=args.unit||null;}
  if(a.action==='export_xlsx'){
    a.mode=args.mode??'plan';if(!['plan','checklist'].includes(a.mode))throw Error('导出方式无效。');
    if(args.startDate!==undefined||a.mode==='checklist')Object.assign(a,require('./schedule-export.cjs').exportOptions({mode:a.mode,title:args.title??graph.project?.name??graph.title,startDate:args.startDate,calendar:args.calendar,includeSummary:args.includeSummary}));
    else{if(args.title!==undefined){if(typeof args.title!=='string'||!args.title.trim()||args.title.length>120)throw Error('计划名称无效。');a.title=args.title;}if(args.calendar!==undefined){if(!['continuous','weekdays'].includes(args.calendar))throw Error('工作日历无效。');a.calendar=args.calendar;}}
  }
  if(args.filename!==undefined){const ext=a.action==='export_svg'?'.svg':a.action==='export_html'?'.html':a.action==='export_xlsx'?'.xlsx':'.json';a.filename=require('./project-home.cjs').projectFileName(args.filename,ext);}
  return a;
}
module.exports={validateAction};
