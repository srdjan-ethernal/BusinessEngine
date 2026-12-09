import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {generateStage,agentDefinitions} from '../server/engine.mjs';

const origin='https://businessengine.test';
const geminiEnv={BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:'private-gemini-test-key',TAVILY_API_KEY:'tvly-private-search-test-key'};
const openaiEnv={BUSINESS_ENGINE_PMF_PROVIDER:'openai',OPENAI_API_KEY:'private-openai-test-key'};
const record=()=>({id:'gemini-business',created:true,activeStep:1,params:{name:'Robotics pilot',industry:'Robotics and automation',capital:100000,roi:18,region:'Serbia',advantages:'Integration team',linkedin:'',website:'',notes:''}});
const output=(provider='gemini')=>({stage:1,provider,ideas:[{id:1,name:'Actual proposed robotic pilot',score:80,price:1000,investment:10000,monthlyCash:1000,plan:{executiveSummary:'A saved source-grounded plan',provenance:{provider},sourceIds:['S001','S002']}}],selectedIds:[1],evaluations:{1:[{id:'technical',provider,score:80,reasoning:'Saved specialist assessment'}]},research:{sources:[{id:'S001',url:'https://example.com/source'}]},usage:{totalTokens:80}});
const requestMeta={estimatedInputTokens:100,maxOutputTokens:100};
async function settled(ctx){const reservationId=await ctx.reserveRequest(requestMeta);await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80,webSearchCalls:0});}
function fixture({env=geminiEnv,client={ready:true},pmf,db:sharedDb}={}){
  const db=sharedDb||openSqliteDatabase(':memory:');let calls=0,simulated=0;
  const runtime=createRuntimeEngine({db,env,client,documentVersion:0,simulation:{agentDefinitions,generateStage(){simulated++;return output('simulation');}},livePmf:{async run(...args){calls++;return pmf?pmf(...args):output(env.BUSINESS_ENGINE_PMF_PROVIDER);}},heartbeatMs:100000});
  const api=createApi({db,engine:runtime,durations:[10,10,10,10]});
  return {db,runtime,api,get calls(){return calls;},get simulated(){return simulated;},async close(){await runtime.close();if(!sharedDb)db.close();},async call(path,method='GET',body){const response=await api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');return {status:response.status,body:await response.json()};},async create(){const response=await this.call('/api/businesses','POST',{record:record()});assert.equal(response.status,201);return response.body.business;},async start(){return this.call('/api/businesses/gemini-business/stages/1/start','POST',{});},async project(){return (await this.call('/api/workspace')).body.businesses[0];}};
}

test('Gemini readiness requires both Gemini and Tavily keys',async t=>{
  const missing=fixture({env:{BUSINESS_ENGINE_PMF_PROVIDER:'gemini'},client:{ready:false}});t.after(()=>missing.close());await missing.create();
  const config=(await missing.call('/api/config')).body.capabilities.pmf;assert.equal(config.provider,'gemini');assert.equal(config.displayName,'Gemini');assert.equal(config.keyEnv,'GEMINI_API_KEY');assert.equal(config.ready,false);assert.equal(config.models.research,'gemini-3.5-flash-lite');assert.equal(config.concurrency,1);assert.equal(config.requestLimit,1000);assert.equal(config.tokenLimit,12000000);
  const start=await missing.start();assert.equal(start.status,422);assert.match(start.body.error,/GEMINI_API_KEY/);assert.equal(missing.calls,0);assert.equal(missing.simulated,0);
  const disabled=fixture({env:{...geminiEnv,TAVILY_API_KEY:''}});t.after(()=>disabled.close());await disabled.create();assert.equal((await disabled.start()).status,422);const capability=(await disabled.call('/api/config')).body.capabilities.pmf;assert.equal(capability.searchProvider,'tavily');assert.equal(capability.searchKeyEnv,'TAVILY_API_KEY');assert.match(capability.reason,/TAVILY_API_KEY/);assert.match(capability.searchNotice,/limited free quotas/);assert.equal(disabled.calls,0);assert.equal(disabled.simulated,0);
  const unsupported=fixture({env:{...geminiEnv,GEMINI_SEARCH_PROVIDER:'google'}});t.after(()=>unsupported.close());await unsupported.create();assert.equal((await unsupported.start()).status,422);assert.equal((await unsupported.call('/api/config')).body.capabilities.pmf.searchProvider,'unavailable');assert.equal(unsupported.simulated,0);
});

test('unknown explicit providers fail closed without exposing the configured value',async t=>{
  const f=fixture({env:{BUSINESS_ENGINE_PMF_PROVIDER:'private-invalid-provider'}});t.after(()=>f.close());await f.create();const response=await f.start();assert.equal(response.status,422);const config=await f.call('/api/config');assert.equal(config.body.capabilities.pmf.provider,'unavailable');assert.equal(config.body.capabilities.pmf.ready,false);assert.equal(JSON.stringify(config).includes('private-invalid-provider'),false);assert.equal(JSON.stringify(response).includes('private-invalid-provider'),false);assert.equal(f.calls,0);assert.equal(f.simulated,0);
  const empty=fixture({env:{BUSINESS_ENGINE_PMF_PROVIDER:''}});t.after(()=>empty.close());await empty.create();assert.equal((await empty.start()).status,422);assert.equal(empty.simulated,0);
});

test('credentials or invalid values in model settings never reach public capabilities or workspace',async t=>{
  for(const [base,setting,value] of [[geminiEnv,'GEMINI_RESEARCH_MODEL','AIza-private-accidental-key'],[geminiEnv,'GEMINI_PLANNING_MODEL','sk-private-accidental-key'],[geminiEnv,'GEMINI_EVALUATION_MODEL','invalid/model/path'],[openaiEnv,'OPENAI_RESEARCH_MODEL','AIza-private-accidental-key'],[openaiEnv,'OPENAI_PLANNING_MODEL','sk-private-accidental-key'],[openaiEnv,'OPENAI_EVALUATION_MODEL','tvly-private-accidental-key'],[openaiEnv,'OPENAI_EVALUATION_MODEL','invalid model name']]){
    const f=fixture({env:{...base,[setting]:value}});t.after(()=>f.close());await f.create();const config=await f.call('/api/config');assert.equal(config.body.capabilities.pmf.ready,false);assert.equal(config.body.capabilities.pmf.models,null);assert.match(config.body.capabilities.pmf.reason,/valid .* model IDs/);const start=await f.start();assert.equal(start.status,422);assert.equal(JSON.stringify([config,start,await f.call('/api/workspace')]).includes(value),false);assert.equal(f.calls,0);assert.equal(f.simulated,0);
  }
});

test('Gemini jobs expose configured models, real progress and immutable saved provenance without work on reads',async t=>{
  const f=fixture({env:{...geminiEnv,GEMINI_PMF_MODEL:'gemini-test-model',GEMINI_RESEARCH_MODEL:'gemini-research-model',GEMINI_PMF_MAX_REQUESTS:'400',GEMINI_PMF_MAX_TOKENS:'9000000',GEMINI_PMF_CONCURRENCY:'2'},pmf:async(_,ctx)=>{await settled(ctx);await ctx.save('research:0:search',{version:2,provider:'tavily',generatedAt:'2026-12-01T00:00:00Z'});await ctx.report({phase:'research',provider:'gemini',completed:1,researchCompleted:1});return output();}});t.after(()=>f.close());
  await f.create();assert.equal((await f.start()).status,200);await f.call('/api/workspace');assert.equal(f.calls,0);assert.equal((await f.api.processDue()).completed,1);const project=await f.project();assert.equal(project.results[1].provider,'gemini');assert.equal(project.phases[0].provider,'gemini');assert.equal(project.phases[0].live,true);assert.equal(project.phases[0].usage.requests,1);assert.equal(project.results[1].usage.totalTokens,80);
  const config=(await f.call('/api/config')).body.capabilities.pmf;assert.equal(config.models.planning,'gemini-test-model');assert.equal(config.models.research,'gemini-research-model');assert.equal(config.concurrency,2);assert.equal(config.requestLimit,400);assert.equal(config.tokenLimit,9000000);assert.equal(config.searchProvider,'tavily');assert.equal(JSON.stringify(project).includes('private-gemini-test-key'),false);assert.equal(JSON.stringify(project).includes('tvly-private-search-test-key'),false);
  const snapshot=JSON.parse((await f.db.prepare('SELECT config_json FROM pmf_runs').first()).config_json);assert.equal(snapshot.provider,'gemini');assert.equal(snapshot.searchProvider,'tavily');
});

test('changing configured providers never relabels completed historical results',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());const original=fixture({db});await original.create();await original.start();await original.api.processDue();await original.runtime.close();
  const changed=fixture({db,env:openaiEnv});t.after(()=>changed.runtime.close());const project=await changed.project();assert.equal(project.results[1].provider,'gemini');assert.equal(project.phases[0].provider,'gemini');assert.equal(project.phases[0].live,true);assert.equal(changed.calls,0);
  const restart=await changed.call('/api/businesses/gemini-business/stages/1/restart','POST',{expectedRevision:project.revision});assert.equal(restart.status,200);await changed.api.processDue();assert.equal((await changed.project()).results[1].provider,'openai');
});

test('provider changes fence paused runs even when all configured model strings are identical',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());const original=fixture({db,pmf:async(_,ctx)=>{await settled(ctx);await ctx.save('concepts',{version:1,provider:'gemini',data:{saved:true}});throw new Error('Interrupted');}});await original.create();await original.start();await original.api.processDue();await original.runtime.close();
  const changed=fixture({db,env:{...openaiEnv,OPENAI_PMF_MODEL:'gemini-3.5-flash-lite'}});t.after(()=>changed.runtime.close());assert.equal((await changed.start()).status,200);await changed.api.processDue();const project=await changed.project();assert.equal(project.phases[0].status,'paused');assert.equal(project.phases[0].provider,'gemini');assert.match(project.phases[0].error,/provider, model or agent team changed/);assert.equal(changed.calls,0);assert.equal((await db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
});

test('legacy OpenAI snapshots lacking an agent roster require explicit restart before using the current team',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());const original=fixture({db,env:openaiEnv,pmf:async(_,ctx)=>{await settled(ctx);await ctx.save('concepts',{version:1,data:{saved:true}});throw new Error('Interrupted');}});await original.create();await original.start();await original.api.processDue();await original.runtime.close();
  await db.prepare('UPDATE pmf_runs SET config_json=?').bind(JSON.stringify({research:'gpt-6.1-terra',planning:'gpt-6.1-terra',evaluation:'gpt-6.1-terra'})).run();
  const resumed=fixture({db,env:openaiEnv,pmf:async(_,ctx)=>{assert.equal(await ctx.load('concepts'),null,'An explicit restart must not reuse the old team’s work');return output('openai');}});t.after(()=>resumed.runtime.close());await resumed.start();assert.equal((await resumed.api.processDue()).completed,0);assert.equal(resumed.calls,0);assert.equal((await db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
  const paused=await resumed.project();assert.equal(paused.phases[0].status,'paused');assert.match(paused.phases[0].error,/Restart|restart/);assert.equal((await db.prepare("SELECT count(*) AS count FROM pmf_checkpoints WHERE task_key='concepts'").first()).count,1,'A rejected resume preserves historical checkpoints');
  assert.equal((await resumed.call('/api/businesses/gemini-business/stages/1/restart','POST',{expectedRevision:paused.revision})).status,200);assert.equal((await resumed.api.processDue()).completed,1);assert.equal(resumed.calls,1);assert.equal((await resumed.project()).phases[0].provider,'openai');
});

test('Gemini search, quota and model failures pause safely without simulation fallback',async t=>{
  for(const [code,match,provider] of [['search_configuration',/source search/],['search_unavailable',/source search/],['quota',/quota or rate limit/],['model_configuration',/model is unavailable/],['search_configuration',/TAVILY_API_KEY/,'tavily'],['rate_limit',/Tavily search quota/,'tavily'],['http',/Tavily source search/,'tavily']]){
    const f=fixture({pmf:async()=>{const error=new Error('PRIVATE_RESPONSE private-gemini-test-key');error.code=code;error.provider=provider;throw error;}});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();const project=await f.project();assert.equal(project.phases[0].status,'paused');assert.match(project.phases[0].error,match);assert.equal(JSON.stringify(project).includes('PRIVATE_RESPONSE'),false);assert.equal(JSON.stringify(project).includes('private-gemini-test-key'),false);assert.equal(f.simulated,0);
  }
});

test('later simulated stages retain Gemini PMF plans and selected IDs',()=>{
  const ideas=Array.from({length:100},(_,index)=>({...output().ideas[0],id:index+1,name:'Gemini plan '+(index+1)}));const project={params:record().params,results:{1:{provider:'gemini',ideas,selectedIds:ideas.slice(50).map(idea=>idea.id)}}};
  for(const stage of [2,3,4]){const accepted=new Set(project.results[stage-1].selectedIds);const result=generateStage(project,stage);assert.equal(result.provider,'simulation');assert.ok(result.ideas.every(idea=>accepted.has(idea.id)&&idea.name==='Gemini plan '+idea.id&&idea.plan.provenance.provider==='gemini'));assert.equal(result.selectedIds.length,stage===4?accepted.size:Math.max(1,Math.ceil(accepted.size/2)));project.results[stage]=result;}
});
