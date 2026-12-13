import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createApi} from '../server/api.mjs';
import * as simulation from '../server/engine.mjs';
import {createProjectPitches,PITCH_TYPES,PITCH_SECTIONS} from '../server/project-pitches.mjs';
import {extractText,getDocumentProxy} from 'unpdf';

import {pitchData,pitchMock} from './fixtures/pitches.mjs';
async function fixture(options={}){
 const db=options.db||openSqliteDatabase(':memory:'),calls=[];let time=Date.UTC(2026,11,10,10),settings={ready:true,provider:'openai',model:'test-model',tokenLimit:100000,client:pitchMock({calls,...options})};
 const service=createProjectPitches({db,websiteResearch:options.websiteResearch,configuration:()=>settings,now:()=>time}),api=createApi({db,engine:simulation,pitches:service,now:()=>time});
 const raw=(path='',method='GET',body,owner='owner',origin='https://pitch.test')=>api.fetch(new Request('https://pitch.test/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
 const call=async(...args)=>{const r=await raw(...args);return {status:r.status,body:await r.json()};};
 if(!options.db)assert.equal((await call('/businesses','POST',{record:{id:'pitch-project',created:false,params:{name:'Robot inspection pilot',industry:'Robotics',region:'Europe',capital:100000,roi:18,notes:'Validate customer demand',advantages:'Engineering team',website:'https://myrobotcompany.com'}}})).status,201);
 const project=async()=>(await call('/workspace')).body.businesses[0];
 const request=async(kind='marketing',extra={})=>call('/businesses/pitch-project/pitches/'+kind+'/requests','POST',{requestId:randomUUID(),expectedRevision:(await project()).revision,...extra});
 const finish=async()=>{await service.processDue();await service.drain();};
 return {db,service,api,calls,raw,call,project,request,finish,get settings(){return settings;},set settings(value){settings=value;},advance:ms=>time+=ms,async close(){await service.close();if(!options.db)db.close();}};
}

test('project allowance includes earlier research and atomically admits only one of two concurrent pitches',async t=>{
 const f=await fixture();t.after(()=>f.close());
 await f.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,requests,tokens,request_limit,token_limit,created_at,updated_at) VALUES('earlier-work','owner','pitch-project','old','old','superseded',1,500,100,100000,1,1)").run();
 await f.db.prepare("INSERT INTO project_limits(owner_id,business_id,request_limit,updated_at) VALUES('owner','pitch-project',2,1)").run();
 await f.request('marketing');await f.request('investor');await f.finish();
 const pitches=(await f.call('/businesses/pitch-project/pitches')).body.pitches;
 assert.equal(pitches.filter(p=>p.status==='ready').length,1);assert.equal(pitches.filter(p=>p.status==='failed').length,1);
 assert.equal((await f.db.prepare('SELECT SUM(requests) n FROM project_pitches').first()).n,1);
 assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM ai_communication_logs WHERE event='request_started'").first()).n,1);
 const failed=pitches.find(p=>p.status==='failed');assert.match(failed.error,/project-wide/);
 await f.db.prepare("UPDATE project_limits SET request_limit=3").run();await f.request(failed.kind);await f.finish();assert.equal((await f.db.prepare('SELECT SUM(requests) n FROM project_pitches').first()).n,2);
});

test('each pitch can be requested before PMF, saved as a real PDF, read and exported without running a wizard stage',async t=>{
 const f=await fixture();t.after(()=>f.close());const before=await f.project();
 for(const kind of PITCH_TYPES){const r=await f.request(kind);assert.equal(r.status,202,JSON.stringify(r.body));await f.finish();const id=r.body.pitch.id,detail=await f.call('/businesses/pitch-project/pitches/'+id);assert.equal(detail.status,200);assert.equal(detail.body.pitch.status,'ready');assert.equal(detail.body.content.kind,kind);
 const download=await f.raw('/businesses/pitch-project/pitches/'+id+'/pdf');assert.equal(download.status,200);assert.match(download.headers.get('content-disposition'),/attachment/);const bytes=new Uint8Array(await download.arrayBuffer());assert.equal(Buffer.from(bytes.subarray(0,5)).toString(),'%PDF-');const pdf=await getDocumentProxy(bytes);const text=await extractText(pdf,{mergePages:true});assert.match(text.text,new RegExp(kind,'i'));assert.match(text.text,/No verified customers/);await pdf.loadingTask.destroy();
 const exported=await f.call('/ai-logs/export?runId='+id);assert.equal(exported.status,200,JSON.stringify(exported.body));assert.equal(exported.body.callCount,1);assert.equal(exported.body.runs[0].operation,'pitch');assert.equal(exported.body.runs[0].pitchType,kind);
 }
 assert.equal(f.calls.length,3);assert.deepEqual((await f.project()).phases,before.phases);assert.equal((await f.project()).revision,before.revision);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM pmf_runs').first()).n,0);
 await f.call('/businesses/pitch-project/pitches');assert.equal(f.calls.length,3);
});

test('regeneration preserves earlier versions and uses an immutable snapshot from the time of each request',async t=>{
 const f=await fixture();t.after(()=>f.close());const first=await f.request('investor',{instructions:'Focus on manufacturing pilots'});const p=await f.project();p.params.notes='Newer founder notes';await f.call('/businesses/pitch-project','PUT',{record:p,expectedRevision:p.revision});await f.finish();
 assert.doesNotMatch(f.calls[0].input[1].content,/Newer founder notes/);const second=await f.request('investor');await f.finish();assert.equal(second.body.pitch.version,2);assert.match(f.calls[1].input[1].content,/Newer founder notes/);
 for(const id of [first.body.pitch.id,second.body.pitch.id])assert.equal((await f.raw('/businesses/pitch-project/pitches/'+id+'/pdf')).status,200);
 assert.equal((await f.call('/businesses/pitch-project/pitches')).body.pitches.length,2);
});

test('retries and simultaneous clicks do not create duplicate pitch versions or model calls',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=randomUUID(),responses=await Promise.all([f.request('sales',{requestId:id}),f.request('sales',{requestId:id}),f.request('sales')]);assert.ok(responses.every(r=>[200,202].includes(r.status)),JSON.stringify(responses));assert.equal(new Set(responses.map(r=>r.body.pitch.id)).size,1);await f.finish();
 const again=await f.request('sales',{requestId:id});assert.equal(again.body.pitch.id,id);assert.equal(f.calls.length,1);assert.equal((await f.call('/businesses/pitch-project/pitches')).body.pitches.length,1);
});

test('owner isolation, same-origin writes and server revision validation protect requests and downloads',async t=>{
 const f=await fixture();t.after(()=>f.close());const p=await f.project(),path='/businesses/pitch-project/pitches/marketing/requests',body={requestId:randomUUID(),expectedRevision:p.revision};assert.equal((await f.call(path,'POST',body,'owner','https://evil.test')).status,403);assert.equal((await f.call(path,'POST',body,'other')).status,404);assert.equal((await f.request('marketing',{expectedRevision:99})).status,409);assert.equal((await f.request('marketing',{instructions:'x'.repeat(2001)})).status,400);
 const r=await f.request();await f.finish();for(const suffix of ['', '/pdf','/json'])assert.equal((await f.raw('/businesses/pitch-project/pitches/'+r.body.pitch.id+suffix,'GET',undefined,'other')).status,404);
 assert.equal((await f.call('/ai-logs?runId='+r.body.pitch.id,'GET',undefined,'other')).status,404);
});

test('failed regeneration retains a prior downloadable pitch, conservatively accounts usage and exposes a safe error',async t=>{
 const f=await fixture();t.after(()=>f.close());const first=await f.request();await f.finish();f.settings={...f.settings,client:pitchMock({fail:true})};const failed=await f.request();await f.finish();const list=(await f.call('/businesses/pitch-project/pitches')).body.pitches;assert.equal(list.find(p=>p.id===failed.body.pitch.id).status,'failed');assert.doesNotMatch(JSON.stringify(list),/private account details/);assert.equal(list.find(p=>p.id===failed.body.pitch.id).inputTokens,1000);assert.equal((await f.raw('/businesses/pitch-project/pitches/'+first.body.pitch.id+'/pdf')).status,200);
});

test('missing credentials and exhausted budgets make no unreserved provider request',async t=>{
 const f=await fixture();t.after(()=>f.close());f.settings={...f.settings,ready:false,reason:'Configure the model key.'};assert.equal((await f.request()).status,422);assert.equal(f.calls.length,0);f.settings={...f.settings,ready:true,tokenLimit:1000};const r=await f.request();await f.finish();const saved=(await f.call('/businesses/pitch-project/pitches')).body.pitches[0];assert.equal(saved.id,r.body.pitch.id);assert.equal(saved.status,'failed');assert.equal(saved.requests,0);assert.match(saved.error,/budget/);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM pitch_model_requests').first()).n,0);
});

test('queued requests survive a service restart; an interrupted in-flight request never silently repeats',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.request();await f.service.close();const restored=await fixture({db:f.db});t.after(()=>restored.close());await restored.finish();assert.equal(restored.calls.length,1);
 const r=await restored.request('sales');await f.db.prepare("UPDATE project_pitches SET status='running',lease_expires=0 WHERE id=?").bind(r.body.pitch.id).run();await restored.finish();assert.equal(restored.calls.length,1);assert.equal((await restored.call('/businesses/pitch-project/pitches')).body.pitches.find(p=>p.id===r.body.pitch.id).status,'failed');
});

test('deleting a project cascades pitches, original PDFs, usage reservations and communication logs',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.request();await f.finish();assert.ok((await f.db.prepare('SELECT COUNT(*) AS n FROM ai_communication_logs').first()).n>0);const p=await f.project();assert.equal((await f.call('/businesses/pitch-project','DELETE',{expectedRevision:p.revision})).status,200);for(const table of ['project_pitches','pitch_model_requests','ai_communication_logs'])assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n,0);
});

test('pitch context uses selected candidates in rank order and the matching current detailed analysis',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES('analysis-run','owner','pitch-project','hash','job','complete',10,100000,1,1)").run();
 await f.db.prepare("INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES('owner','pitch-project',1,'openai','2026-12-10',?,'[2,1]')").bind(JSON.stringify([{id:1,name:'Second-ranked alternative'},{id:2,name:'Primary saved candidate'}])).run();
 await f.db.prepare("INSERT INTO stage_metadata(owner_id,business_id,stage,metadata_json) VALUES('owner','pitch-project',1,'{\"dossierRunId\":\"analysis-run\"}')").run();
 await f.db.prepare("INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) VALUES('analysis-run','owner','pitch-project',2,?,?,1,'2026-12-10','openai','test-model')").bind(JSON.stringify({sections:[{id:'executive_summary',body:'UNIQUE_RESEARCHED_ANALYSIS_INPUT'}]}),new Uint8Array([1])).run();
 await f.request('investor');await f.finish();const input=JSON.parse(f.calls[0].input[1].content).project;assert.equal(input.stages[0].consideredIdeas[0].id,2);assert.equal(input.primaryCandidateAnalysis.ideaId,2);assert.match(JSON.stringify(input),/UNIQUE_RESEARCHED_ANALYSIS_INPUT/);
});

test('deleting a project aborts a pending model request and late work cannot recreate its files or logs',async t=>{
 const f=await fixture();t.after(()=>f.close());let entered;const started=new Promise(resolve=>entered=resolve);
 f.settings={...f.settings,client:{ready:true,async request(options){await options.beforeRequest({estimatedInputTokens:100,maxOutputTokens:6500});entered();return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Deleted','AbortError')),{once:true}));}}};
 await f.request();await f.service.processDue();await started;const p=await f.project();assert.equal((await f.call('/businesses/pitch-project','DELETE',{expectedRevision:p.revision})).status,200);await f.service.drain();assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM project_pitches').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM ai_communication_logs').first()).n,0);
});

test('all three pitch audiences use the same retrieved website baseline without fetching on reads',async t=>{
 const seen=[],snapshot={url:'https://myrobotcompany.com',status:'ready',pages:[{id:'W001',text:'Published inspection service and existing customer audience.'}],gaps:[]};
 const f=await fixture({websiteResearch:{async get(...args){seen.push(args);return snapshot;}}});t.after(()=>f.close());
 await f.call('/businesses/pitch-project/pitches');assert.equal(seen.length,0);
 for(const kind of PITCH_TYPES){assert.equal((await f.request(kind)).status,202);await f.finish();}
 assert.equal(seen.length,3);assert.ok(f.calls.every(call=>JSON.parse(call.input[1].content).project.brief.existingWebsite.pages[0].text===snapshot.pages[0].text));
});
