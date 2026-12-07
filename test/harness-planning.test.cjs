'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
test('Harness invokes resource comparison and TXT lookup with full plan context and a reviewable constraint draft',async t=>{
  const config=structuredClone(require('../examples/workfaces-constraints.json'));config.faces=[2,3];
  const graph=require('../examples/workfaces-demo.json'),before=JSON.stringify(graph),calls=[];
  const server=http.createServer(async(req,res)=>{
    try{
      const payload=JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());
      const last=payload.messages.findLastIndex(m=>m.role==='user'),prompt=String(payload.messages[last]?.content);
      const outputs=payload.messages.slice(last+1).filter(m=>m.role==='tool');let command=null;
      if(prompt.includes('工期TXT')){
        if(!outputs.length)command={name:'list_duration_defaults',arguments:'{"query":"垫层"}'};
        else assert.match(JSON.stringify(outputs),/垫层/);
      }else if(!outputs.length)command={name:'set_planning_constraints',arguments:JSON.stringify({config})};
      else if(outputs.length===1)command={name:'compare_workfaces',arguments:'{}'};
      else{assert.match(JSON.stringify(outputs),/147/);assert.match(JSON.stringify(outputs),/103/);assert.match(JSON.stringify(outputs),/best-found/);}
      if(command)calls.push(command.name);
      const delta=command?{role:'assistant',tool_calls:[{index:0,id:'call-'+calls.length,type:'function',function:command}]}:{role:'assistant',content:prompt.includes('工期TXT')?'垫层默认3工日，按TXT来源核对。':'2个面147天，3个面103天，均为示例试算。'};
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      res.write('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason:command?'tool_calls':'stop'}]})+'\n\n');res.end('data: [DONE]\n\n');
    }catch(e){res.writeHead(500);res.end(e.message);}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
  const {createHarnessSession}=await import('../src/harness.mjs');
  const session=await createHarnessSession({provider:'compatible',endpoint:'http://127.0.0.1:'+server.address().port+'/v1',model:'fixture',key:'test-resource-key'},
    {getDurationCatalog:async()=>require('../src/durations.cjs').parseDurations('[wind.blinding]\n名称=垫层\n工期=3\n来源=测试TXT')});
  t.after(()=>session.dispose());
  const result=await session.run({graph,question:'按已提供的演示配置比较工作面。'});
  assert.match(result.answer,/147天/);assert.ok(result.draft.changes.some(c=>c.id==='planning'));
  const next=await session.run({graph,question:'查询工期TXT中的垫层。'});assert.match(next.answer,/3工日/);
  assert.deepEqual(calls,['set_planning_constraints','compare_workfaces','list_duration_defaults']);
  assert.equal(JSON.stringify(graph),before);
});
