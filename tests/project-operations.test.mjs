import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createProjectOperations} from '../server/project-operations.mjs';
import {createAiLogStore} from '../server/ai-log-store.mjs';
import {projectBudgetGuard} from '../server/project-budget.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput} from './fixtures/gtm.mjs';

function fixture(path=':memory:'){
  const db=openSqliteDatabase(path);let reads=0,time=Date.UTC(2026,11,13,12);
  const engine={...simulation,capabilities:()=>({pmf:{provider:'openai',ready:true},gtm:{provider:'openai',ready:true},marketing:{provider:'openai',ready:true}})};
  const operations=createProjectOperations({db,engine,now:()=>time,marketing:{async readiness(){reads++;return {connected:false,campaigns:[],accountCount:0,imageEnabled:true,videoEnabled:true};}},email:{readiness:()=>({ready:false,reason:'Configure Resend on the server.'})}});
  const api=createApi({db,engine,operations});
  const call=async(path='',method='GET',body,owner='owner')=>{const r=await api.fetch(new Request('https://app.test/api'+path,{method,headers:{Origin:'https://app.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,'trusted-actor');return {status:r.status,data:await r.json()};};
  async function seed(owner='owner'){assert.equal((await call('/businesses','POST',{record:{id:'operations-project',created:true,params:{...brief,planCount:1}}},owner)).status,201);}
  const op=(suffix='',method='GET',body,owner)=>call('/businesses/operations-project/operations'+suffix,method,body,owner);
  async function run(id='research-run',stage=1){await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,config_json,request_limit,token_limit,created_at,updated_at,stage) VALUES(?,'owner','operations-project','brief','token','paused',?,100,100000,?,?,?)").bind(id,JSON.stringify({provider:'openai',research:'test-model'}),time,time,stage).run();}
  return {db,call,op,seed,run,get reads(){return reads;},advance(){time++;}};
}
test('readiness checks only locally required services and never treat missing social/email accounts as a research blocker',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();let result=await f.op();assert.equal(result.status,200,JSON.stringify(result.data));
  const actions=result.data.readiness.actions;assert.equal(actions.find(a=>a.id==='research-1').state,'ready');assert.equal(actions.find(a=>a.id==='research-2').state,'blocked');
  for(const id of ['generate-image','generate-video','publish-social','send-email'])assert.equal(actions.find(a=>a.id===id).state,'blocked');
  assert.match(result.data.readiness.verification,/No remote health/);assert.equal(result.data.usage.cost.estimatedUsd,null);assert.equal(result.data.usage.cost.confirmedBilledUsd,null);assert.equal(result.data.usage.limits.revision,0);
  assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM pmf_requests').first()).n,0);
  assert.equal((await f.op('','GET',undefined,'another-company')).status,404);
  await f.seed('another-company');assert.equal((await f.op('','GET',undefined,'another-company')).data.usage.totals.requests,0);
  await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',123) WHERE owner_id='owner'").run();
  result=await f.op();assert.ok(result.data.readiness.actions.every(a=>a.state==='blocked'));assert.equal((await f.op('/limits','PUT',{requestLimit:1,tokenLimit:null,mediaLimit:null,expectedRevision:0})).status,409);
});
test('project limits require a current revision, valid numbers and trusted actor; updates persist without starting work',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'project-operations-'));let f=fixture(join(dir,'db.sqlite'));t.after(async()=>{f.db.close();await rm(dir,{recursive:true,force:true});});await f.seed();
  const limits={requestLimit:5,tokenLimit:10000,mediaLimit:3,expectedRevision:0};let result=await f.op('/limits','PUT',limits);assert.equal(result.status,200);assert.equal(result.data.limits.revision,1);
  assert.equal((await f.op('/limits','PUT',limits)).status,409);assert.equal((await f.op('/limits','PUT',{...limits,expectedRevision:1,actorId:'forged'})).status,400);
  for(const value of [-1,0,1.5,'20'])assert.equal((await f.op('/limits','PUT',{...limits,expectedRevision:1,requestLimit:value})).status,400);
  assert.equal((await f.db.prepare('SELECT actor_id FROM project_limits').first()).actor_id,'trusted-actor');f.db.close();f=fixture(join(dir,'db.sqlite'));
  result=await f.op();assert.equal(result.data.usage.limits.tokenLimit,10000);assert.equal(result.data.usage.totals.requests,0);
  assert.equal((await f.op('/limits','PUT',{requestLimit:null,tokenLimit:null,mediaLimit:null,expectedRevision:1})).status,200);
});
test('usage deduplicates call outcomes, prices exact models with sourced manual rates and leaves search/unknown billing unpriced',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();await f.run();const logs=createAiLogStore({db:f.db});
  await f.db.prepare("UPDATE pmf_runs SET requests=1,tokens=150,input_tokens=100,output_tokens=50 WHERE id='research-run'").run();
  const base={ownerId:'owner',businessId:'operations-project',runId:'research-run',provider:'openai',model:'test-model',callId:'test-call',details:{stage:1,usageKnown:true}};
  await logs.record({...base,event:'request_started'});await logs.record({...base,event:'usage_recorded',inputTokens:100,outputTokens:50,totalTokens:150});await logs.record({...base,event:'usage_recorded',inputTokens:100,outputTokens:50,totalTokens:150});await logs.record({...base,event:'request_failed',httpStatus:429});
  let r=(await f.op()).data;assert.equal(r.usage.totals.tokens,150);assert.equal(r.usage.runs[0].requestLimit,100);assert.deepEqual(r.usage.runs[0].models,['test-model']);assert.equal(r.usage.callGroups[0].attempts,1);assert.equal(r.usage.callGroups[0].failedAttempts,1);assert.equal(r.usage.cost.estimatedUsd,null);
  const rate={provider:'openai',model:'test-model',inputUsdPerMillion:1,outputUsdPerMillion:2,source:'Synthetic test price agreement',asOf:'2026-12-13'};
  assert.equal((await f.op('/rates','POST',{...rate,asOf:'2026-02-31'})).status,400);assert.equal((await f.op('/rates','POST',{...rate,inputUsdPerMillion:-1})).status,400);
  assert.equal((await f.op('/rates','POST',rate)).status,200);r=(await f.op()).data;assert.equal(r.usage.cost.estimatedUsd,0.0002);assert.equal(r.usage.cost.confirmedBilledUsd,null);assert.equal(r.usage.callGroups[0].rate.source,rate.source);
  f.advance();assert.equal((await f.op('/rates','POST',{...rate,inputUsdPerMillion:2})).status,200);r=(await f.op()).data;assert.equal(r.usage.cost.estimatedUsd,0.0003);assert.equal(r.usage.rates.length,2);
  await logs.record({...base,event:'usage_recorded',inputTokens:100,outputTokens:50,totalTokens:150,details:{usageKnown:true,stage:1,webSearchCalls:1,actualModel:'test-model'}});r=(await f.op()).data;assert.equal(r.usage.cost.estimatedUsd,null);assert.equal(r.usage.cost.pricedSubtotalUsd,0.0003);
  const search={...base,callId:'search-call',provider:'tavily',model:'tavily-basic'};await logs.record({...search,event:'request_started'});await logs.record({...search,event:'usage_recorded',inputTokens:0,outputTokens:0,totalTokens:0,details:{usageKnown:true,stage:1,searchCredits:1}});
  await f.db.prepare("UPDATE pmf_runs SET requests=2 WHERE id='research-run'").run();r=(await f.op('/export')).data;assert.equal(r.usage.cost.estimatedUsd,null);assert.equal(r.usage.cost.pricedSubtotalUsd,0.0003);assert.equal(r.usage.callGroups.find(g=>g.provider==='tavily').searchCredits,1);assert.doesNotMatch(JSON.stringify(r),/payload_json|secret_cipher|email_id/);
});
test('atomic project allowance counts retained research, pitch and Sales reservations and cannot be exceeded by concurrent reservations',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();await f.run();await f.run('second-run',2);
  await f.op('/limits','PUT',{requestLimit:1,tokenLimit:10000,mediaLimit:null,expectedRevision:0});
  const reserve=async id=>{const guard=projectBudgetGuard('owner','operations-project',6000);return f.db.batch([f.db.prepare(`UPDATE pmf_runs SET requests=requests+1,reserved_tokens=reserved_tokens+6000 WHERE id=? AND ${guard.sql}`).bind(id,...guard.args)]);};
  const results=await Promise.all([reserve('research-run'),reserve('second-run')]);assert.equal(results.reduce((n,r)=>n+r[0].meta.changes,0),1);
  let u=(await f.op()).data.usage;assert.equal(u.totals.requests,1);assert.equal(u.totals.reservedTokens,6000);
  await f.db.prepare("UPDATE pmf_runs SET status='superseded'").run();assert.equal((await reserve('second-run'))[0].meta.changes,0);
  await f.op('/limits','PUT',{requestLimit:null,tokenLimit:10000,mediaLimit:null,expectedRevision:1});assert.equal((await reserve('second-run'))[0].meta.changes,0,'Unknown reservations remain charged against the token cap');
  await f.op('/limits','PUT',{requestLimit:null,tokenLimit:20000,mediaLimit:null,expectedRevision:2});assert.equal((await reserve('second-run'))[0].meta.changes,1);
});
test('real research reservation hook preserves checkpoints and blocks manual/automatic retry from exceeding a project cap',async t=>{
  const db=openSqliteDatabase(':memory:');let paid=0,time=Date.UTC(2026,11,13,12);
  const engine=createRuntimeEngine({db,simulation,now:()=>time,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:{ready:true},documentVersion:0,livePmf:{async run(record,ctx){if(!await ctx.load('research:0')){const reservationId=await ctx.reserveRequest({estimatedInputTokens:20,maxOutputTokens:40});paid++;await ctx.recordUsage({reservationId,inputTokens:20,outputTokens:40,totalTokens:60});await ctx.save('research:0',{version:1,data:{saved:true}});}const reservationId=await ctx.reserveRequest({estimatedInputTokens:20,maxOutputTokens:40});paid++;await ctx.recordUsage({reservationId,inputTokens:20,outputTokens:40,totalTokens:60});return pmfOutput(1);}}});
  t.after(async()=>{await engine.close();db.close();});const operations=createProjectOperations({db,engine,now:()=>time}),api=createApi({db,engine,operations,now:()=>time});
  const call=(path,method='GET',body)=>api.fetch(new Request('https://app.test/api'+path,{method,headers:{Origin:'https://app.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),'owner');
  await call('/businesses','POST',{record:{id:'operations-project',created:true,params:brief}});await call('/businesses/operations-project/operations/limits','PUT',{requestLimit:1,tokenLimit:null,mediaLimit:null,expectedRevision:0});
  await call('/businesses/operations-project/stages/1/start','POST',{});await api.processDue();assert.equal(paid,1);
  let p=(await (await call('/workspace')).json()).businesses[0];assert.equal(p.phases[0].status,'paused');assert.match(p.phases[0].error,/budget/);
  await call('/businesses/operations-project/stages/1/start','POST',{});await api.processDue();assert.equal(paid,1);
  time+=1200001;await api.processDue();assert.equal(paid,1,'A scheduled retry cannot exceed the shared cap');
  await call('/businesses/operations-project/operations/limits','PUT',{requestLimit:2,tokenLimit:null,mediaLimit:null,expectedRevision:1});await call('/businesses/operations-project/stages/1/start','POST',{});await api.processDue();assert.equal(paid,2);
  p=(await (await call('/workspace')).json()).businesses[0];assert.equal(p.phases[0].status,'complete');assert.equal((await db.prepare('SELECT COUNT(*) n FROM pmf_checkpoints').first()).n,1);
});
