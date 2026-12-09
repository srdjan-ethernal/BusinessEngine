import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {createAiLogStore} from '../server/ai-log-store.mjs';

test('the HTTP server downloads a complete large JSON attachment without starting AI work',async t=>{
  let generated=0;const server=await startServer({port:0,database:':memory:',backgroundInterval:100000,stageEngine:{generateStage(){generated++;throw new Error('Export must not generate work');}}});
  t.after(()=>server.close());
  const record={id:'export-http',created:true,params:{name:'HTTP export project',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineers',notes:'',website:'',linkedin:''}};
  assert.equal((await fetch(server.url+'/api/businesses',{method:'POST',headers:{Origin:server.url,'Content-Type':'application/json'},body:JSON.stringify({record})})).status,201);
  await server.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES ('export-run','local-owner','export-http','brief','job','paused',1000,12000000,1,1)").run();
  const store=createAiLogStore({db:server.db,secrets:['synthetic-export-secret-key']}),payload={text:'A detailed stored model answer. '.repeat(6000),apiKey:'synthetic-export-secret-key'};
  for(let index=0;index<14;index++)for(const event of ['request_started','response_received'])await store.record({ownerId:'local-owner',businessId:'export-http',runId:'export-run',taskKey:'research:3',callId:'http-call-'+index,provider:'gemini',model:'test-model',event,payload,createdAt:1000+index,httpStatus:event==='response_received'?400:null,details:{diagnostic:'Stored provider details'}});
  const response=await fetch(server.url+'/api/ai-logs/export');assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/^attachment; filename="BusinessEngine-ai-logs-[0-9]{8}-[0-9]{6}\.json"$/);assert.match(response.headers.get('content-type'),/^application\/json/);assert.match(response.headers.get('cache-control'),/no-store/);
  const text=await response.text();assert.ok(Buffer.byteLength(text)>2*1024*1024,'The export must not be clipped at the request body limit');assert.equal(text.includes('synthetic-export-secret-key'),false);
  const exported=JSON.parse(text);assert.equal(exported.callCount,14);assert.equal(exported.eventCount,28);assert.equal(exported.calls[0].callId,'http-call-13');assert.ok(exported.calls.every(call=>call.events.length===2&&call.events[1].payload.text===payload.text));assert.equal(generated,0);
});
