import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createStartingInputs} from '../server/starting-inputs.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,mockGtmClient,strategy} from './fixtures/gtm.mjs';
import {marketingMock} from './fixtures/marketing.mjs';
const origin='https://starting.test',scope='/api/businesses/starting-project';
async function fixture({step=3,readDocument,client}={}){
 const db=openSqliteDatabase(':memory:'),calls=[];
 const gtm=mockGtmClient({calls}),marketing=marketingMock({calls});
 const model=client||{ready:true,request:options=>{
  if(options.kind.startsWith('gtm_'))return gtm.request(options);
  if(options.kind==='marketing_import_catalogue')return (async()=>{calls.push({kind:options.kind,input:JSON.parse(options.input[1].content)});const reservationId=await options.beforeRequest({estimatedInputTokens:100,maxOutputTokens:200});await options.onUsage({reservationId,inputTokens:100,outputTokens:200,totalTokens:300});return {data:{catalogue:strategy().catalogue.map(({variableCost,...item})=>item)},model:'test-model'};})();
  return marketing.request(options);
 }};
 const runtime=createRuntimeEngine({db,simulation,client:model,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},documentVersion:0,livePmf:{run:()=>{throw new Error('PMF must not run for supplied plans');}}});
 const startingInputs=createStartingInputs({db,...(readDocument?{readDocument}:{})});
 const api=createApi({db,engine:runtime,startingInputs,durations:[1,1,1,1]});
 const raw=(path,method='GET',body,owner='owner',headers={})=>api.fetch(new Request(origin+path,{method,headers:{Origin:origin,...(body instanceof Uint8Array?{'Content-Type':'application/octet-stream'}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:body instanceof Uint8Array?body:JSON.stringify(body)})}),owner);
 const call=async(...args)=>{const r=await raw(...args);return {status:r.status,body:await r.json()};};
 const project=async()=>(await call('/api/workspace')).body.businesses[0];
 await call('/api/businesses','POST',{record:{id:'starting-project',created:false,params:{...brief,startStep:step,planCount:50,website:step===5?'https://myrobots.com/':''}}});
 async function upload(kind,text=kind==='gtm'?'UNIQUE_GTM_INPUT: Offer an inspection pilot for EUR 5000 via LinkedIn and direct sales.':'UNIQUE_PLAN_INPUT: A customer-provided drone inspection business plan.'){
  const p=await project();return call(scope+'/starting-documents?'+new URLSearchParams({kind,filename:kind+'.txt',revision:p.revision}),'POST',new TextEncoder().encode(text));
 }
 async function configure(){
  const plan=await upload('business-plan');assert.equal(plan.status,201,JSON.stringify(plan.body));let g;
  if(step>=4){g=await upload('gtm');assert.equal(g.status,201,JSON.stringify(g.body));}
  const p=await project();p.params.businessPlanId=plan.body.document.id;if(g)p.params.gtmDocumentId=g.body.document.id;
  const updated=await call(scope,'PUT',{expectedRevision:p.revision,record:p});assert.equal(updated.status,200);return {plan:plan.body.document,gtm:g?.body.document};
 }
 async function activate(){const p=await project();return call(scope+'/starting-point','POST',{expectedRevision:p.revision});}
 return {db,runtime,api,calls,raw,call,project,upload,configure,activate,async close(){await runtime.close();db.close();}};
}

test('starting steps require the correct owner-scoped documents and never invent previous ratings',async t=>{
 for(const step of [3,4,5]){
  const f=await fixture({step});t.after(()=>f.close());assert.equal((await f.activate()).status,422);
  const docs=await f.configure();assert.equal((await f.activate()).status,200);const p=await f.project();assert.equal(p.activeStep,step-1);assert.equal(p.params.planCount,1);
  for(let stage=1;stage<step-1;stage++){assert.equal(p.phases[stage-1].status,'complete');assert.equal(p.results[stage].provider,'uploaded');assert.equal(p.results[stage].provided,true);assert.deepEqual(p.results[stage].selectedIds,[1]);}
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM idea_evaluations').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM pmf_runs').first()).n,0);
  assert.equal((await f.call(scope+'/stages/1/start','POST',{})).status,409);assert.equal((await f.activate()).body.revision,p.revision);
  assert.equal((await f.raw(scope+'/starting-documents/'+docs.plan.id,'GET',undefined,'other-owner')).status,404);
  const downloaded=await f.raw(scope+'/starting-documents/'+docs.plan.id+'/download');assert.equal(downloaded.status,200);assert.match(await downloaded.text(),/UNIQUE_PLAN_INPUT/);
  if(step===5)assert.equal(p.results[3].sourceWebsite,'https://myrobots.com/');
 }
});
test('GTM starts from the uploaded plan, performs real GTM work and never reruns PMF',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.configure();await f.activate();assert.equal((await f.call(scope+'/stages/2/start','POST',{})).status,200);assert.equal((await f.api.processDue()).completed,1);
 const p=await f.project();assert.equal(p.phases[1].status,'complete');assert.equal(p.results[2].provider,'openai');assert.match(f.calls.find(c=>c.kind==='gtm_research').input.plan.sourceDocument.text,/UNIQUE_PLAN_INPUT/);assert.equal((await f.db.prepare('SELECT stage FROM pmf_runs').first()).stage,2);assert.equal(p.results[1].provided,true);
});

test('Marketing requires the GTM document and Sales requires a public website in addition to both documents',async t=>{
 const f=await fixture({step:4});t.after(()=>f.close());
 const plan=await f.upload('business-plan');let p=await f.project();p.params.businessPlanId=plan.body.document.id;await f.call(scope,'PUT',{record:p,expectedRevision:p.revision});
 assert.match((await f.activate()).body.error,/GTM strategy/);
 const g=await fixture({step:5});t.after(()=>g.close());await g.configure();p=await g.project();p.params.website='';await g.call(scope,'PUT',{record:p,expectedRevision:p.revision});
 assert.match((await g.activate()).body.error,/HTTPS website/);assert.equal((await g.db.prepare('SELECT COUNT(*) AS n FROM stage_outputs').first()).n,0);
});
test('Marketing consumes both uploaded documents and an extracted catalogue without claiming GTM validation',async t=>{
 const f=await fixture({step:4});t.after(()=>f.close());await f.configure();await f.activate();assert.equal((await f.call(scope+'/stages/3/start','POST',{})).status,200);assert.equal((await f.api.processDue()).completed,1,JSON.stringify({phase:(await f.project()).phases[2],calls:f.calls.map(c=>c.kind),events:(await f.db.prepare("SELECT details_json FROM ai_communication_logs WHERE event='task_failed'").all()).results}));
 const p=await f.project();assert.equal(p.phases[2].status,'paused');assert.equal(p.results[3].marketingPrepared,true);assert.equal(p.results[2].provided,true);
 const request=f.calls.find(c=>c.kind==='marketing_assets');assert.match(request.input.plan.sourceDocument.text,/UNIQUE_PLAN_INPUT/);assert.match(request.input.gtm.sourceDocument.text,/UNIQUE_GTM_INPUT/);assert.equal(request.input.gtm.catalogue[0].price,5000);
 assert.ok(!f.calls.some(c=>c.kind.startsWith('gtm_')));assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM marketing_campaigns').first()).n,1);
});
test('Sales starts with the entered site and supplied documents using the existing Sales simulation',async t=>{
 const f=await fixture({step:5});t.after(()=>f.close());await f.configure();await f.activate();assert.equal((await f.call(scope+'/stages/4/start','POST',{})).status,200);assert.equal((await f.api.processDue()).completed,1);const p=await f.project();assert.equal(p.results[4].provider,'simulation');assert.equal(p.results[4].ideas[0].sourceWebsite,'https://myrobots.com/');assert.equal(f.calls.length,0);
});
test('replacing supplied inputs resets later output while original attachments remain owner-private',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.configure();await f.activate();const uploaded=await f.upload('business-plan','Replacement plan with different input assumptions.');assert.equal(uploaded.status,201);
 const p=await f.project();p.params.businessPlanId=uploaded.body.document.id;assert.equal((await f.call(scope,'PUT',{record:p,expectedRevision:p.revision})).status,200);assert.deepEqual((await f.project()).results,{});assert.equal((await f.activate()).status,200);assert.match((await f.project()).results[1].ideas[0].plan.sourceDocument.text,/Replacement plan/);
});
test('upload conflicts and cross-origin writes leave no orphaned document',async t=>{
 let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 const f=await fixture({readDocument:async()=>{entered();await gate;return {text:'Supplied text',pages:null};}});t.after(()=>f.close());const pending=f.upload('business-plan');await ready;const p=await f.project();p.params.notes='Newer edit';await f.call(scope,'PUT',{record:p,expectedRevision:p.revision});release();assert.equal((await pending).status,409);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM starting_documents').first()).n,0);
 assert.equal((await f.call(scope+'/starting-documents?kind=business-plan&filename=plan.txt&revision=1','POST',new TextEncoder().encode('text'),'owner',{Origin:'https://other.test'})).status,403);
});
