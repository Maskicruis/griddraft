'use strict';
function registerAgentOperations(tool,workspace,services,emit){
  const need=name=>{if(!services[name])throw Error('当前环境未提供此软件能力：'+name);return services[name];};
  tool('software_status','查看软件版本、项目文件夹、模型是否已配置及当前可操作的功能，不返回API密钥。',{},()=>need('softwareStatus')());
  tool('list_project_files','列出项目文件夹中的项目、示例及导入资料，返回受控文件id。后续通过id读取，不猜测电脑路径。',{},()=>need('listProjectFiles')());
  tool('load_material','导入并读取本地资料。type为graph/excel/project/duration/constraints。可用list_project_files返回的fileId，未提供时由用户在本地文件选择器选择。图和项目输入进入草稿；Excel先校验再生成；工期TXT导入会备份原文本。',{
    type:{type:'string',required:true},fileId:{type:'string'}
  },async({type,fileId})=>{
    if(!['graph','excel','project','duration','constraints'].includes(type))throw Error('不支持的资料类型。');
    const loaded=await need('loadMaterial')(type,fileId);if(!loaded)return {cancelled:true};
    if(type==='graph'){const result=workspace.replace(loaded.graph);workspace.actions.push({action:'adopt_file',token:loaded.token});return {...result,file:loaded.name};}
    if(type==='project'){const result=workspace.replace(loaded.graph);workspace.actions.push({action:'clear_file'});return {...result,file:loaded.name,assumptions:loaded.assumptions};}
    if(type==='constraints')return workspace.replace({...workspace.graph,planning:{version:1,config:require('./planner.cjs').normalizeConfig(loaded.config)}});
    if(type==='duration')emit({kind:'notice',text:'工期TXT已导入并生成原值备份。'});
    return loaded;
  });
  tool('inspect_excel_import','分页查看最近一次Excel导入的工作表、字段、原始记录和校验问题。缺少原工作编号或关系不完整时不能猜测映射。',{
    sheet:{type:'string'},offset:{type:'integer'},limit:{type:'integer'}
  },args=>need('inspectExcel')(args));
  tool('configure_excel_import','设置Excel导入工作表和字段映射。mapping键为id/name/duration/before/after/start/finish/role/parent，值为原列名；空值表示不使用该字段。返回完整校验结果。',{
    sheet:{type:'string',required:true},mapping:{type:'json',required:true}
  },args=>need('configureExcel')(args));
  tool('generate_from_excel','仅在Excel工作编号、工期及依赖校验通过后生成网络草稿。不会把Excel行号当成原工作编号。',{},async()=>{
    const graph=await need('generateExcel')();const result=workspace.replace(graph);workspace.actions.push({action:'clear_file'});return result;
  });
  tool('update_duration_defaults','修改本地工期默认TXT并自动备份。先查询list_duration_defaults取得当前hash作为expectedHash。patches每项包含key及days（0.5工日的倍数或null待填），可带label/scope/source/ref/delete。新增条目必须有label和scope。REF基准不可改，使用普通模板/项目覆盖条目。只更新默认文件，不自动覆盖当前图。',{
    expectedHash:{type:'string',required:true},patches:{type:'array',required:true,items:{type:'json'}}
  },async({patches,expectedHash})=>{const result=await need('patchDurations')(patches,expectedHash);emit({kind:'notice',text:'工期默认值已写入；历史备份 '+result.historyId+'。'});return result;});
  tool('apply_duration_defaults','将最新TXT中的有效默认工期应用到当前网络草稿，保留已经手改的项目工期；未填和范围不符的条目不会猜测。',{},async()=>{
    const c=await need('getDurationCatalog')(),result=require('./durations.cjs').applyGraphDefaults(workspace.graph,c);
    return {...workspace.replace(result.graph),updated:result.used,manualPreserved:result.skipped,unfilled:result.unfilled};
  });
  tool('duration_history','列出工期默认文件的最近修改备份编号。',{},()=>need('durationHistory')());
  tool('restore_duration_defaults','按历史备份id恢复TXT，并备份当前文件。expectedHash须来自最近查询。恢复默认值后可另行应用到当前图。',{
    id:{type:'string',required:true},expectedHash:{type:'string',required:true}
  },async({id,expectedHash})=>{const result=await need('restoreDurations')(id,expectedHash);emit({kind:'notice',text:'工期TXT已恢复，恢复前的内容已备份。'});return result;});
  tool('check_diagram_rules','校核当前完整草稿的双代号编号、起终点、工作覆盖、时间参数及依赖等价性。仅检查已实现规则，不是整部标准符合性鉴定。',{},()=>require('./network-audit.cjs').auditNetwork(workspace.graph));
}
module.exports={registerAgentOperations};
