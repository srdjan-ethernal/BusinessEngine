import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createProjectKnowledge} from '../server/project-knowledge.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createApi} from '../server/api.mjs';
import {createProjectPitches} from '../server/project-pitches.mjs';
import {pitchMock} from './fixtures/pitches.mjs';
import {salesFixture} from './fixtures/sales.mjs';
import {salesDraftMock} from './fixtures/sales-ai.mjs';
import {brief,pmfOutput} from './fixtures/gtm.mjs';
import * as simulation from '../server/engine.mjs';
const data={problem:'Pilot scope is uncertain.',customer:'Plant managers.',offer:'A supervised pilot.',market:'Europe.',pricing:'Founder hypothesis only.',assumptions:'No proven customer demand.'};

test('research resume retains its captured thesis and claims after a new version without replacing checkpoints or repeating accepted work',async t=>{
 const db=openSqliteDatabase(':memory:'),knowledge=createProjectKnowledge({db}),seen=[];let failure=true;
 const livePmf={async run(record,context){seen.push(record.params.businessContext);if(!await context.load('research:0'))await context.save('research:0',{version:1,data:{accepted:'Preserve this checkpoint.'}});if(failure)throw Object.assign(new Error('Controlled capacity pause'),{code:'capacity'});return pmfOutput(1);}};
 const runtime=createRuntimeEngine({db,knowledge,simulation,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:{ready:true},livePmf,documentVersion:0});
 const api=createApi({db,knowledge,engine:runtime,durations:[1,1,1,1]});t.after(async()=>{await runtime.close();db.close();});
 const call=async(path,body)=>{const r=await api.fetch(new Request('https://context.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://context.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),'owner');assert.ok(r.ok,await r.clone().text());return r.json();};
 await call('/businesses',{record:{id:'context-project',created:true,params:{...brief,planCount:1}}});const scope='/businesses/context-project';
 const v1=await call(scope+'/knowledge/theses',{requestId:randomUUID(),expectedRevision:0,data,changeReason:'Initial context.'});
 const claimInput={thesisId:v1.id,kind:'model_estimate',statement:'Controlled original demand estimate.',rationale:'Unvalidated model estimate requiring interviews.',risks:'Unknown demand.',decisionNotes:'',evidence:[],outputRefs:[],changeReason:'Initial estimate for capture.'};
 const claim=await call(scope+'/knowledge/claims',{requestId:randomUUID(),expectedRevision:1,...claimInput});
 await call(scope+'/stages/1/start',{});await api.processDue();const run=await db.prepare('SELECT * FROM pmf_runs').first(),checkpoint=await db.prepare('SELECT value_json FROM pmf_checkpoints').first();
 await call(scope+'/knowledge/claims/'+claim.id+'/versions',{requestId:randomUUID(),expectedRevision:2,...claimInput,statement:'A corrected estimate saved after the run paused.',changeReason:'Correction must not alter the captured run.'});
 await call(scope+'/knowledge/theses',{requestId:randomUUID(),expectedRevision:3,data:{...data,customer:'A different buyer.'},changeReason:'New buyer hypothesis.'});
 failure=false;await call(scope+'/stages/1/start',{});await api.processDue();const after=await db.prepare('SELECT * FROM pmf_runs').first();
 assert.deepEqual(seen.map(c=>c.claims[0].version),[1,1]);assert.ok(seen.every(c=>c.claims[0].statement===claimInput.statement));
 assert.equal(after.id,run.id);assert.equal(after.status,'complete');assert.deepEqual(seen.map(c=>c.id),[v1.id,v1.id]);assert.equal((await db.prepare('SELECT value_json FROM pmf_checkpoints').first()).value_json,checkpoint.value_json);
 const project=(await call('/workspace')).businesses[0];assert.equal(project.results[1].businessContextRef.version,1);const artifacts=(await call(scope+'/knowledge')).artifacts;assert.ok(artifacts.some(a=>a.id.startsWith('stage:')&&a.thesis.id===v1.id));
});

test('a pre-upgrade run without captured context remains unlinked on resume rather than inheriting the latest thesis',async t=>{
 const db=openSqliteDatabase(':memory:'),knowledge=createProjectKnowledge({db}),seen=[];let fail=true;
 const runtime=createRuntimeEngine({db,knowledge,simulation,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:{ready:true},documentVersion:0,livePmf:{async run(record){seen.push(record.params.businessContext);if(fail)throw Object.assign(new Error('Pause'),{code:'capacity'});return pmfOutput(1);}}});
 const api=createApi({db,knowledge,engine:runtime,durations:[1,1,1,1]});t.after(async()=>{await runtime.close();db.close();});
 const call=async(path,body)=>{const r=await api.fetch(new Request('https://legacy.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://legacy.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),'owner');assert.ok(r.ok,await r.clone().text());return r.json();};
 await call('/businesses',{record:{id:'legacy-context',created:true,params:{...brief,planCount:1}}});await call('/businesses/legacy-context/stages/1/start',{});await api.processDue();
 await db.prepare("UPDATE pmf_runs SET config_json=json_remove(config_json,'$.businessContext')").run();await call('/businesses/legacy-context/knowledge/theses',{requestId:randomUUID(),expectedRevision:0,data,changeReason:'New thesis after the old run.'});
 fail=false;await call('/businesses/legacy-context/stages/1/start',{});await api.processDue();assert.deepEqual(seen,[undefined,undefined]);assert.equal((await call('/businesses/legacy-context/knowledge')).artifacts[0].thesis,null);
});

test('pitch jobs capture thesis at request time; later versions do not alter the queued input or ready document',async t=>{
 const db=openSqliteDatabase(':memory:'),knowledge=createProjectKnowledge({db}),calls=[],client=pitchMock({calls});
 const pitches=createProjectPitches({db,knowledge,configuration:()=>({ready:true,provider:'openai',model:'test-model',client})}),api=createApi({db,knowledge,pitches,engine:simulation});t.after(async()=>{await pitches.close();db.close();});
 const call=async(path,body)=>{const r=await api.fetch(new Request('https://pitch-context.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://pitch-context.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),'owner');assert.ok(r.ok,await r.clone().text());return r.json();};
 await call('/businesses',{record:{id:'pitch-context',created:true,params:{...brief,planCount:1}}});const scope='/businesses/pitch-context';await call(scope+'/knowledge/theses',{requestId:randomUUID(),expectedRevision:0,data,changeReason:'Initial pitch context.'});
 const project=(await call('/workspace')).businesses[0],job=await call(scope+'/pitches/investor/requests',{requestId:randomUUID(),expectedRevision:project.revision});
 await call(scope+'/knowledge/theses',{requestId:randomUUID(),expectedRevision:1,data:{...data,offer:'A changed service.'},changeReason:'Changed offer after request.'});await pitches.processDue();await pitches.drain();
 assert.equal(JSON.parse(calls[0].input[1].content).project.businessContext.version,1);const detail=await call(scope+'/pitches/'+job.pitch.id);assert.equal(detail.pitch.status,'ready');assert.equal(detail.content.businessContextRef.version,1);
 assert.ok((await call(scope+'/knowledge')).artifacts.some(a=>a.id==='pitch:'+job.pitch.id&&a.thesis.version===1));
});

test('Sales input checks keep a queued thesis snapshot while retaining catalogue and enquiry fences',async t=>{
 const calls=[],client=salesDraftMock({calls});const f=await salesFixture({knowledge:true,configuration:()=>({ready:true,provider:'openai',model:'test-model',client})});t.after(async()=>{await f.automation.close();f.close();});
 const save=async(revision,customer)=>{const r=await f.call(f.scope+'/knowledge/theses','POST',{requestId:randomUUID(),expectedRevision:revision,data:{...data,customer},changeReason:'Controlled Sales context.'});assert.equal(r.status,201,JSON.stringify(r.body));};
 await save(0,'Original buyer.');await f.start();await f.action('opportunities',{candidateId:f.snapshot.workspace.candidates[0].id,name:'Controlled buyer',email:'buyer@example.test',company:'Controlled factory',notes:'Please scope a pilot.'});const opportunity=f.snapshot.workspace.opportunities[0];
 assert.equal((await f.action('opportunities/'+opportunity.id+'/prepare')).status,200);await save(1,'Changed buyer after queue.');await f.automation.processDue();await f.automation.drain();await f.start();
 assert.equal(f.snapshot.workspace.draftJobs[0].status,'ready',JSON.stringify(f.snapshot.workspace.draftJobs));assert.equal(calls[0].input.businessContext.version,1);assert.equal(calls[0].input.recipient,undefined);
});
