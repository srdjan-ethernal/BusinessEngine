import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createAiLogStore} from '../server/ai-log-store.mjs';

const secret='opaque-private-api-key-for-export-tests';
const timestamp=Date.UTC(2026,11,9,12);
const lifecycle=['request_started','response_received','usage_recorded','response_validated','request_failed','task_failed'];
async function fixture(){
  const db=openSqliteDatabase(':memory:'),store=createAiLogStore({db,secrets:[secret],now:()=>1000});let generations=0;
  const api=createApi({db,now:()=>timestamp,engine:{generateStage(){generations++;throw new Error('Exports cannot start research.');}}});
  const call=(path,owner='owner',method='GET')=>api.fetch(new Request('https://export.test'+path,{method}),owner);
  async function seed({ownerId='owner',businessId='project',runId='run'}={}){
    const record={id:businessId,created:true,params:{name:'Robot factory',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Engineers',notes:'',website:'',linkedin:''}};
    const response=await api.fetch(new Request('https://export.test/api/businesses',{method:'POST',headers:{Origin:'https://export.test','Content-Type':'application/json'},body:JSON.stringify({record})}),ownerId);assert.equal(response.status,201);
    await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,config_json,progress_json,request_limit,token_limit,created_at,updated_at) VALUES (?,?,?,?,?,'paused',?,?,1000,12000000,1,1)").bind(runId,ownerId,businessId,'private-brief-hash','private-job-token',JSON.stringify({provider:'gemini',apiKey:'private-config-key'}),JSON.stringify({phase:'research',completed:3,total:749,researchCompleted:3,privatePrompt:'private-progress-prompt'})).run();
    return {ownerId,businessId,runId};
  }
  async function attempt(authority,id,{provider='gemini',taskKey='test-task:'+id,createdAt=1000,payloadSize=0}={}){
    const base={...authority,callId:'call-'+id,taskKey,provider,model:provider+'-test-model',createdAt,endpoint:'https://provider.example/generate'};
    for(const event of lifecycle)await store.record({...base,event,httpStatus:event==='request_started'?null:400,durationMs:25,inputTokens:event==='usage_recorded'?100:null,outputTokens:event==='usage_recorded'?50:null,totalTokens:event==='usage_recorded'?150:null,details:{kind:'research',attempt:1,errorCode:event.endsWith('failed')?'validation':null},payload:['request_started','response_received'].includes(event)?{id,event,text:payloadSize?'x'.repeat(payloadSize):'Full original payload '+id,apiKey:secret,unicode:'Evropsko tržište robota 🤖'}:null});
    return base;
  }
  return {db,store,seed,attempt,call,get generations(){return generations;},close:()=>db.close()};
}

test('export contains the last 100 real calls and every stored detail, not just 100 event rows',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();
  for(let id=1;id<=105;id++){
    const base=await f.attempt(authority,id);
    await f.store.record({...base,callId:null,event:'task_started',payload:{context:'Task input '+id}});
    await f.store.record({...base,callId:null,event:'checkpoint_saved',payload:{context:'Task saved '+id}});
  }
  // Repeated preparation metadata is still one call; old checkpoint UUIDs
  // and orphan responses without request_started are not external attempts.
  await f.store.record({...authority,callId:'call-105',taskKey:'test-task:105',provider:'gemini',event:'request_started',createdAt:2000,payload:{duplicate:true}});
  await f.store.record({...authority,callId:'synthetic-checkpoint',taskKey:'test-task:105',provider:'tavily',event:'search_checkpoint_reused',createdAt:3000});
  await f.store.record({...authority,callId:'orphan-response',taskKey:'test-task:105',provider:'gemini',event:'response_received',createdAt:4000});
  const before=(await f.db.prepare('SELECT COUNT(*) AS count FROM ai_communication_logs').first()).count;
  const response=await f.call('/api/ai-logs/export');assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/json; charset=utf-8');assert.match(response.headers.get('cache-control'),/no-store/);assert.match(response.headers.get('content-disposition'),/attachment; filename="BusinessEngine-ai-logs-20261209-120000\.json"/);
  const file=await response.json();assert.equal(file.format,'businessengine-ai-log-export');assert.equal(file.version,1);assert.equal(file.exportedAt,'2026-12-09T12:00:00.000Z');assert.equal(file.requestedCallLimit,100);assert.equal(file.callCount,100);
  assert.deepEqual(file.calls.map(call=>call.callId),Array.from({length:100},(_,index)=>'call-'+(105-index)));
  assert.equal(file.calls[0].events.length,7);assert.ok(file.calls.slice(1).every(call=>call.events.length===6));
  assert.ok(file.calls.every(call=>call.events.every(event=>event.callId===call.callId&&event.runId===call.runId)));
  assert.ok(file.calls.every(call=>call.events.every((event,index,list)=>index===0||event.sequence>list[index-1].sequence)));
  const request=file.calls[0].events.find(event=>event.event==='request_started');assert.equal(request.payload.text,'Full original payload 105');assert.equal(request.payload.apiKey,'[REDACTED]');assert.equal(request.payload.unicode,'Evropsko tržište robota 🤖');assert.equal(request.payloadTruncated,false);assert.equal(request.details.attempt,1);
  assert.equal(file.taskEvents.length,200);assert.ok(file.taskEvents.every(event=>event.callId===null));assert.equal(file.eventCount,801);
  const exportedEvents=[...file.calls.flatMap(call=>call.events),...file.taskEvents];assert.equal(new Set(exportedEvents.map(event=>event.id)).size,file.eventCount);assert.ok(exportedEvents.every(event=>event.sequence<=file.snapshotSequence));
  assert.equal(file.runs.length,1);assert.equal(file.runs[0].progress.researchCompleted,3);assert.equal(file.runs[0].requestLimit,1000);
  const text=JSON.stringify(file);for(const privateValue of [secret,'private-config-key','private-job-token','private-brief-hash','private-progress-prompt'])assert.equal(text.includes(privateValue),false,privateValue);
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM ai_communication_logs').first()).count,before);assert.equal(f.generations,0);
});

test('export scope selects calls but retains their complete timelines and related task context',async t=>{
  const f=await fixture();t.after(()=>f.close());const first=await f.seed(),second=await f.seed({businessId:'second',runId:'second-run'}),foreign=await f.seed({ownerId:'other',businessId:'foreign',runId:'foreign-run'});
  await f.attempt(first,1,{provider:'gemini',taskKey:'research:3'});await f.attempt(first,2,{provider:'munito',taskKey:'research:4'});await f.attempt(second,3,{provider:'gemini',taskKey:'research:3'});await f.attempt(foreign,4,{provider:'gemini',taskKey:'research:3'});
  await f.store.record({...first,callId:null,taskKey:'research:3',provider:'tavily',event:'search_checkpoint_reused',payload:{queries:['Robotics Europe pricing']}});
  const response=await f.call('/api/ai-logs/export?businessId=project&provider=gemini&runId=run&taskKey=research%3A3');assert.equal(response.status,200);const file=await response.json();
  assert.equal(file.callCount,1);assert.equal(file.calls[0].callId,'call-1');assert.equal(file.calls[0].events.length,6);assert.equal(file.taskEvents.length,1);assert.equal(file.taskEvents[0].provider,'tavily');assert.equal(file.eventCount,7);assert.deepEqual(file.filters,{businessId:'project',runId:'run',provider:'gemini',taskKey:'research:3'});
  assert.deepEqual(file.runs.map(run=>run.id),['run']);assert.equal(JSON.stringify(file).includes('foreign'),false);
  const selected=await (await f.call('/api/ai-logs/export?callId=call-2')).json();assert.equal(selected.callCount,1);assert.equal(selected.calls[0].provider,'munito');assert.equal(selected.calls[0].events.length,6);
  const isolated=await (await f.call('/api/ai-logs/export','other')).json();assert.equal(isolated.callCount,1);assert.equal(isolated.calls[0].callId,'call-4');assert.deepEqual(isolated.runs.map(run=>run.id),['foreign-run']);assert.equal(f.generations,0);
});

test('snapshot excludes responses and calls appended while the attachment is being read',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();await f.attempt(authority,1);
  const response=await f.call('/api/ai-logs/export');
  await f.store.record({...authority,callId:'call-1',taskKey:'test-task:1',provider:'gemini',event:'response_received',createdAt:0,payload:{late:'Not part of the captured export'}});
  await f.attempt(authority,2,{createdAt:0});
  const file=await response.json();assert.equal(file.callCount,1);assert.equal(file.calls[0].events.length,6);assert.equal(file.eventCount,6);assert.equal(JSON.stringify(file).includes('Not part of the captured export'),false);
  const fresh=await (await f.call('/api/ai-logs/export')).json();assert.equal(fresh.callCount,2);assert.equal(fresh.eventCount,13);assert.ok(fresh.snapshotSequence>file.snapshotSequence);
});

test('deleting selected history during an export fails the download instead of returning partial JSON',async()=>{
  for(const removed of ['project','call-event','task-context']){
    const f=await fixture();
    try{
      const authority=await f.seed();await f.attempt(authority,1);
      await f.store.record({...authority,callId:null,taskKey:'test-task:1',provider:'gemini',event:'task_started',payload:{context:'Must not disappear silently'}});
      const response=await f.call('/api/ai-logs/export');assert.equal(response.status,200);
      if(removed==='project')await f.db.prepare('DELETE FROM businesses WHERE owner_id=? AND id=?').bind('owner','project').run();
      else if(removed==='call-event')await f.db.prepare("DELETE FROM ai_communication_logs WHERE owner_id=? AND event='response_received'").bind('owner').run();
      else await f.db.prepare('DELETE FROM ai_communication_logs WHERE owner_id=? AND call_id IS NULL').bind('owner').run();
      await assert.rejects(response.json(),/AI log export could not be completed/,removed);assert.equal(f.generations,0);
    }finally{f.close();}
  }
});

test('exports stream complete stored payloads beyond the ordinary API request size limit',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();
  for(let id=1;id<=10;id++)await f.attempt(authority,id,{payloadSize:120000});
  const response=await f.call('/api/ai-logs/export');const text=await response.text();assert.ok(Buffer.byteLength(text)>2*1024*1024);const file=JSON.parse(text);assert.equal(file.callCount,10);assert.equal(file.eventCount,60);
  for(const call of file.calls){const request=call.events.find(event=>event.event==='request_started');assert.equal(request.payload.text.length,120000);assert.equal(request.payloadTruncated,false);}
  assert.equal(f.generations,0);
});

test('export retains existing truncation flags rather than claiming missing payload bytes are complete',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();
  await f.store.record({...authority,callId:'large-call',taskKey:'research:3',provider:'gemini',event:'request_started',payload:{text:'x'.repeat(400000)}});
  const file=await (await f.call('/api/ai-logs/export')).json();assert.equal(file.callCount,1);assert.equal(file.calls[0].events[0].payloadTruncated,true);assert.equal(file.storedPayloadLimitBytes,262144);
});

test('export requires authentication, validates filters, isolates missing resources and supports empty history',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.seed();await f.seed({ownerId:'other',businessId:'foreign',runId:'foreign-run'});
  assert.equal((await f.call('/api/ai-logs/export','')).status,401);
  for(const query of ['ownerId=other','event=request_failed','limit=10','cursor=100~1','provider=invalid','provider=gemini&provider=munito','businessId=../private','callId=invalid/path','taskKey=%3Cscript%3E'])assert.equal((await f.call('/api/ai-logs/export?'+query)).status,400,query);
  for(const query of ['businessId=foreign','runId=foreign-run','businessId=missing'])assert.equal((await f.call('/api/ai-logs/export?'+query)).status,404,query);
  assert.equal((await f.call('/api/ai-logs/export','owner','POST')).status,404);
  const response=await f.call('/api/ai-logs/export');assert.equal(response.status,200);const file=await response.json();assert.deepEqual(file.calls,[]);assert.deepEqual(file.taskEvents,[]);assert.deepEqual(file.runs,[]);assert.equal(file.callCount,0);assert.equal(file.eventCount,0);assert.equal(file.snapshotSequence,0);assert.equal(f.generations,0);
});

test('last-call export includes PDF failures recorded after the final model chapter completed',async t=>{
 const f=await fixture();t.after(()=>f.close());const authority=await f.seed();await f.attempt(authority,'pdf-final-part',{taskKey:'dossier:1:3'});
 await f.store.record({...authority,provider:'gemini',model:'test-model',taskKey:'dossier:1:3',event:'artifact_failed',details:{kind:'dossier_pdf',artifactTaskKey:'dossier:1:pdf',errorCode:'dossier_pdf',errorReason:'pdf_source'}});
 const exported=await (await f.call('/api/ai-logs/export')).json();assert.equal(exported.callCount,1);assert.ok(exported.taskEvents.some(event=>event.event==='artifact_failed'&&event.details.artifactTaskKey==='dossier:1:pdf'));
});
