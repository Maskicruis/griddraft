'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Excel=require('exceljs'),x=require('../src/schedule-export.cjs'),read=require('../src/excel.cjs'),engine=require('../src/engine.cjs');
test('the EPC seven-column workbook retains original IDs, hierarchy, critical marks, dates and CPM on reimport',async()=>{
 const graph=require('../examples/workfaces-demo.json'),result=await x.createScheduleWorkbook(graph,{title:'中车扶余二号EPC项目进度计划0825',startDate:'2027-04-01'}),book=new Excel.Workbook();await book.xlsx.load(result.bytes);const sheet=book.worksheets[0];
 assert.deepEqual(sheet.getRow(2).values.slice(1),x.columns);assert.equal(sheet.getCell('C3').value,'中车扶余二号EPC项目进度计划0825');assert.equal(sheet.getCell('D3').value,engine.cpm(graph).duration);
 assert.ok(sheet.getCell('F3').value instanceof Date);assert.equal(book.getWorksheet('_GridDraft映射').state,'hidden');
 assert.equal(sheet.getCell('E3').value,null);for(let r=3;r<=sheet.rowCount;r++)assert.ok([null,'*'].includes(sheet.getCell('B'+r).value));
 const parsed=await read.readExcel(result.bytes,'中车扶余二号EPC项目进度计划0825.xlsx'),imported=read.analyzeExcel(parsed.sheets[0]);assert.deepEqual(imported.issues,[]);
 assert.equal(engine.cpm(imported.graph).duration,engine.cpm(graph).duration);assert.deepEqual(new Set(imported.graph.nodes.map(n=>n.id)),new Set(graph.nodes.map(n=>n.id)));
 assert.equal(imported.graph.nodes.filter(n=>n.unit).length,graph.nodes.filter(n=>n.unit).length);assert.equal(imported.graph.edges.length,graph.edges.length);
});
test('half days keep their time of day and a five-day calendar skips weekends without rounding durations',async()=>{
 const graph={version:1,title:'半天导出',nodes:[{id:'A',label:'测量',duration:.5},{id:'B',label:'施工',duration:1.5}],edges:[{id:'AB',from:'A',to:'B',lag:0}]};
 const result=await x.createScheduleWorkbook(graph,{title:'半天',startDate:'2027-04-02',calendar:'weekdays'}),book=new Excel.Workbook();await book.xlsx.load(result.bytes);const sheet=book.worksheets[0];
 assert.equal(sheet.getCell('D4').value,.5);assert.equal(sheet.getCell('G4').value.toISOString(),'2027-04-02T12:00:00.000Z');assert.equal(sheet.getCell('G5').value.toISOString(),'2027-04-05T16:00:00.000Z');
 const parsed=await read.readExcel(result.bytes,'half.xlsx'),imported=read.analyzeExcel(parsed.sheets[0]);assert.deepEqual(imported.issues,[]);assert.equal(engine.cpm(imported.graph).duration,2);
 assert.throws(()=>x.exportOptions({title:'test',startDate:'2027-04-03',calendar:'weekdays'}),/周一至周五/);
});
test('invalid dates and missing procedure durations cannot be exported as a complete schedule',async()=>{
 assert.throws(()=>x.exportOptions({startDate:'2027-02-30'}),/日期无效/);
 await assert.rejects(()=>x.createScheduleWorkbook({version:1,title:'待填写',nodes:[{id:'A',label:'未填工期'}],edges:[]},{startDate:'2027-04-01'}),e=>e.code==='MISSING_DURATION');
  const draft=await x.createScheduleWorkbook({version:1,title:'待填写',nodes:[{id:'A',label:'未填工期'},{id:'B',label:'已知工期',duration:.5}],edges:[{id:'AB',from:'A',to:'B'}]},{mode:'checklist'}),book=new Excel.Workbook();await book.xlsx.load(draft.bytes);
  const sheet=book.worksheets[0];assert.equal(draft.days,null);assert.equal(sheet.getCell('D4').value,null);assert.equal(sheet.getCell('D5').value,.5);
  for(let r=3;r<=5;r++){assert.equal(sheet.getCell('F'+r).value,null);assert.equal(sheet.getCell('G'+r).value,null);}
});
