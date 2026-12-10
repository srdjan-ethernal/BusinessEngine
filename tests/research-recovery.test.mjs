import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {publicResearchError,researchFailure} from '../server/research-errors.mjs';
import * as simulation from '../server/engine.mjs';
import {createGeminiHttpMock} from './fixtures/gemini-http.mjs';

test('a Gemini stall at 3/8 keeps its cause through manual pause and restart, then resumes only unfinished work',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-stalled-research-')),filename=join(folder,'workspace.sqlite');
  const apiKey='private-test-gemini-key-never-live',searchApiKey='tvly-private-test-search-key';
  const env={BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey};
  const http=createGeminiHttpMock({apiKey,searchApiKey,industry:'Robotics',region:'Europe',year:2026});
  const allowances=[];let generation=0,timestamp=Date.UTC(2026,11,9,12);
  const fetchImpl=async(url,options)=>{
    const result=await http.fetchImpl(url,options);
    if(!url.startsWith('https://generativelanguage.googleapis.com/'))return result;
    allowances.push(JSON.parse(options.body).generationConfig.maxOutputTokens);
    if(++generation!==4)return result;
    const body=await result.json();body.candidates[0].finishReason='MAX_TOKENS';
    body.usageMetadata={promptTokenCount:100,candidatesTokenCount:30,thoughtsTokenCount:3870,totalTokenCount:4000};
    return new Response(JSON.stringify(body));
  };
  const client=createGeminiClient({apiKey,fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl})});
  let db=openSqliteDatabase(filename),runtime,api;
  const connect=()=>{runtime=createRuntimeEngine({db,env,simulation,client,documentVersion:0,now:()=>timestamp});api=createApi({db,engine:runtime,now:()=>timestamp});};connect();
  t.after(async()=>{await runtime.close();db.close();await rm(folder,{recursive:true,force:true});});
  const call=async(path,method='GET',body,owner='owner')=>{const response=await api.fetch(new Request('https://recovery.test'+path,{method,headers:{Origin:'https://recovery.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);return {status:response.status,body:await response.json()};};
  const project=async()=>(await call('/api/workspace')).body.businesses[0];
  const record={id:'stalled-research',created:true,params:{name:'Robotics pilot',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Experienced engineers',notes:'Pilot testing',linkedin:'',website:''}};
  assert.equal((await call('/api/businesses','POST',{record})).status,201);
  assert.equal((await call('/api/businesses/stalled-research/stages/1/start','POST',{})).status,200);
  assert.equal((await api.processDue()).completed,0);
  let saved=await project();const failure=saved.phases[0].lastFailure,run=await db.prepare('SELECT * FROM pmf_runs').first();
  assert.equal(saved.phases[0].status,'paused');assert.equal(saved.phases[0].stats.researchCompleted,3);
  assert.equal(failure.taskKey,'research:3');assert.match(failure.taskLabel,/Pricing and unit costs/);assert.equal(failure.code,'incomplete');assert.equal(failure.reason,'output_limit');assert.equal(failure.attempts,1);assert.equal(failure.occurredAt,timestamp);assert.match(saved.phases[0].error,/response length limit/);
  assert.equal(run.requests,8);assert.equal(run.search_calls,4);assert.equal(run.tokens,4450);assert.equal(run.reserved_tokens,0);
  const pause=await call('/api/businesses/stalled-research/stages/1/pause','POST',{expectedRevision:saved.revision});assert.equal(pause.status,200);
  assert.equal(pause.body.business.phases[0].error,undefined);assert.deepEqual(pause.body.business.phases[0].lastFailure,failure);assert.equal(pause.body.business.phases[0].autoResume.enabled,false);
  await runtime.close();db.close();db=openSqliteDatabase(filename);connect();saved=await project();assert.deepEqual(saved.phases[0].lastFailure,failure);
  await call('/api/workspace');assert.equal(generation,4,'Reading saved failure details must not run a model');
  assert.deepEqual((await call('/api/workspace','GET',undefined,'other-owner')).body.businesses,[]);
  timestamp+=1000;assert.equal((await call('/api/businesses/stalled-research/stages/1/start','POST',{})).status,200);assert.equal((await api.processDue()).completed,1);
  const ledger=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(ledger.id,run.id);assert.equal(ledger.requests,258);assert.equal(ledger.search_calls,8);assert.equal(ledger.token_limit,12000000);assert.equal(ledger.request_limit,1000);assert.equal(ledger.reserved_tokens,0);
  assert.deepEqual(allowances.slice(0,6),[4000,4000,4000,4000,8000,4000]);
  assert.equal(http.requests.filter(item=>item.kind==='search').length,8,'The fourth area must reuse its paid search');
  saved=await project();assert.equal(saved.results[1].ideas.length,100);assert.equal(saved.phases[0].status,'complete');assert.equal(saved.phases[0].lastFailure,null);
  assert.equal(JSON.stringify(saved).includes(apiKey),false);assert.equal(JSON.stringify(saved).includes(searchApiKey),false);
});

test('public diagnostics allowlist messages and task IDs instead of persisting exception text',()=>{
  const secret='PRIVATE_API_KEY_AND_PROMPT';
  const error=Object.assign(new Error(secret),{code:secret,reason:secret,researchTaskKey:secret,provider:secret});
  const result=researchFailure(error,{provider:'gemini',occurredAt:10});
  assert.equal(JSON.stringify(result).includes(secret),false);assert.equal(result.code,'unknown');assert.equal(result.reason,null);assert.equal(result.taskKey,null);
  for(const code of ['rate_limit','validation','incomplete','invalid_response','missing_sources','refusal','timeout','network','http'])assert.equal(publicResearchError({...error,code},{provider:'gemini'}).includes(secret),false);
  const repeated=researchFailure({code:'incomplete',reason:'output_limit',researchTaskKey:'research:3'},{provider:'gemini',occurredAt:20,previous:{taskKey:'research:3',code:'incomplete',reason:'output_limit',attempts:2}});assert.equal(repeated.attempts,3);
});

test('Gemini resumes 20 saved plans and corrects both risk and experiment counts without repeating completed work',async()=>{
  const apiKey='mock-plan-correction-key',searchApiKey='tvly-mock-plan-correction-key';
  const http=createGeminiHttpMock({apiKey,searchApiKey,industry:'Robotics',region:'Europe',year:2026});
  let planCalls=0,firstPlanFailed=false;
  const fetchImpl=async(url,options)=>{
    const response=await http.fetchImpl(url,options);
    if(url.startsWith('https://generativelanguage.googleapis.com/')&&JSON.parse(options.body).generationConfig.responseFormat.text.schema.properties.plans){
      planCalls++;
      if(planCalls===5){firstPlanFailed=true;return new Response(JSON.stringify({error:{message:'Temporary overload'}}),{status:503});}
      if(planCalls===6){const body=await response.json(),data=JSON.parse(body.candidates[0].content.parts[0].text);data.plans.forEach(plan=>{plan.risks=plan.risks.slice(0,2);plan.validationExperiments=plan.validationExperiments.slice(0,1);});body.candidates[0].content.parts[0].text=JSON.stringify(data);return new Response(JSON.stringify(body));}
    }
    return response;
  };
  const client=createGeminiClient({apiKey,fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl})}),db=openSqliteDatabase(':memory:');
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey},simulation,client,documentVersion:0,now:()=>Date.UTC(2026,11,9,12)}),api=createApi({db,engine:runtime,now:()=>Date.UTC(2026,11,9,12)});
  const call=async(path,method='GET',body)=>{const response=await api.fetch(new Request('https://plan-recovery.test'+path,{method,headers:{Origin:'https://plan-recovery.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');return {status:response.status,body:await response.json()};};
  try{
    const record={id:'plan-correction',created:true,params:{name:'Robotics pilot',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Experienced engineers',notes:'Pilot testing',linkedin:'',website:''}};
    assert.equal((await call('/api/businesses','POST',{record})).status,201);
    assert.equal((await call('/api/businesses/plan-correction/stages/1/start','POST',{})).status,200);
    assert.equal((await api.processDue()).completed,0);assert.equal(firstPlanFailed,true);
    const paused=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(paused.status,'paused');assert.equal(paused.completed,13);assert.equal(JSON.parse(paused.progress_json).plansCompleted,20);
    assert.equal((await call('/api/businesses/plan-correction/stages/1/start','POST',{})).status,200);
    assert.equal((await api.processDue()).completed,1);
    const project=(await call('/api/workspace')).body.businesses[0],run=await db.prepare('SELECT * FROM pmf_runs').first();
    assert.equal(run.id,paused.id);assert.equal(run.status,'complete');assert.ok(paused.reserved_tokens>0);assert.equal(run.reserved_tokens,paused.reserved_tokens,'Unknown usage from the earlier HTTP 503 retains its conservative reservation');assert.equal(run.requests,259);assert.equal(run.tokens,250*150);
    assert.equal(project.results[1].ideas.length,100);assert.ok(project.results[1].ideas.every(idea=>idea.plan.risks.length>=3&&idea.plan.validationExperiments.length>=2));
    assert.equal(http.requests.filter(request=>request.kind==='search').length,8);assert.equal(http.requests.filter(request=>request.kind==='concepts_json').length,1);
    assert.ok(http.requests.filter(request=>request.kind==='plans_json').every(request=>/3–8 distinct risks, each with a specific mitigation/.test(request.prompt.task)));
    assert.equal(planCalls,22);assert.equal((await db.prepare("SELECT count(*) AS count FROM pmf_checkpoints WHERE task_key LIKE 'plans:%'").first()).count,20);
    const logs=(await db.prepare("SELECT event,call_id,details_json,payload_json FROM ai_communication_logs WHERE task_key='plans:4' ORDER BY sequence").all()).results;
    const starts=logs.filter(row=>row.event==='request_started');assert.equal(new Set(starts.map(row=>row.call_id)).size,3);assert.deepEqual(starts.map(row=>JSON.parse(row.details_json).attempt),[1,1,2]);
    assert.ok(logs.some(row=>row.event==='request_failed'&&JSON.parse(row.details_json).retryPlanned===true));
    const correction=JSON.parse(JSON.parse(starts.at(-1).payload_json).contents.at(-1).parts[0].text);assert.equal(correction.validationIssues.length,10);
  }finally{await runtime.close();db.close();}
});

test('chapter failures expose safe length diagnostics and an exact chapter label without generated content',()=>{
 const failure=researchFailure({code:'validation',reason:'chapter_length',researchTaskKey:'dossier:1:0:chapter:executive_summary',message:'PRIVATE_DRAFT',validationDetails:{wordCount:216}},{provider:'gemini',occurredAt:20});
 assert.equal(failure.reason,'chapter_length');assert.equal(failure.taskKey,'dossier:1:0:chapter:executive_summary');assert.match(failure.taskLabel,/executive summary/);assert.match(failure.message,/restriction has been removed/);assert.match(failure.message,/saved work/);assert.ok(!JSON.stringify(failure).includes('PRIVATE_DRAFT'));
 assert.equal(researchFailure({code:'validation',researchTaskKey:'dossier:1:0:chapter:private_api_key'},{provider:'gemini',occurredAt:20}).taskKey,null);
});
