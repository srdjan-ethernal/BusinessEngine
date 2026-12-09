import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createLivePmf} from '../server/live-pmf.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';
import {createMunitoClient} from '../server/munito-client.mjs';
import {createOpenAIClient} from '../server/openai-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';
import {createGeminiHttpMock,createOpenAIHttpMock} from './fixtures/gemini-http.mjs';
import {createMunitoHttpMock} from './fixtures/munito-http.mjs';

for(const provider of ['openai','gemini','munito'])test(`${provider} communication is durably linked to its task and owner, including request/response details`,async t=>{
  const apiKey=provider==='openai'?'sk-synthetic-private-model-key-never-live':provider==='munito'?'munitoai_synthetic_private_model_key':'synthetic-private-model-key-never-live';
  const searchApiKey='tvly-synthetic-private-search-key',options={apiKey,searchApiKey,industry:'Robotics',region:'Europe',year:2026};
  const http=provider==='openai'?createOpenAIHttpMock(options):provider==='gemini'?createGeminiHttpMock(options):createMunitoHttpMock(options);
  let calls=0;
  const fetchImpl=async(url,request)=>{
    calls++;const response=await http.fetchImpl(url,request),body=await response.json();
    // Upstream text can echo credentials. Neither raw table rows nor HTTP
    // detail responses may retain either configured credential.
    body.providerDebug=`${apiKey} ${searchApiKey}`;
    return new Response(JSON.stringify(body),{status:response.status,headers:response.headers});
  };
  const searchClient=createTavilyClient({apiKey:searchApiKey,fetchImpl});
  const client=provider==='openai'?createOpenAIClient({apiKey,fetchImpl,maxAttempts:1}):provider==='gemini'?createGeminiClient({apiKey,fetchImpl,searchClient}):createMunitoClient({apiKey,fetchImpl,searchClient});
  const db=openSqliteDatabase(':memory:'),env={BUSINESS_ENGINE_PMF_PROVIDER:provider,[provider.toUpperCase()+'_API_KEY']:apiKey,[provider.toUpperCase()+'_PMF_MAX_TOKENS']:'12000000',TAVILY_API_KEY:searchApiKey};
  const pipeline=createLivePmf({client,agents:simulation.agentDefinitions,config:{provider,concurrency:1,documentVersion:0}});
  let runtime,api;
  const connect=()=>{
    runtime=createRuntimeEngine({db,env,simulation,client,documentVersion:0,now:()=>Date.UTC(2026,11,9,12),livePmf:{run:(record,context)=>pipeline.run(record,{...context,report:async progress=>{await context.report(progress);if(progress.researchCompleted===1)throw Object.assign(new Error('Intentional test stop after saved research'),{code:'network'});}})}});
    api=createApi({db,engine:runtime,now:()=>Date.UTC(2026,11,9,12)});
  };connect();t.after(async()=>{await runtime.close();db.close();});
  const call=async(path,method='GET',body,owner='owner')=>{const response=await api.fetch(new Request('https://ai-log.test'+path,{method,headers:{Origin:'https://ai-log.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);return {status:response.status,body:await response.json()};};
  const record={id:'logged-project',created:true,params:{name:'Logged robotics pilot',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Experienced engineers',notes:`Private setup ${apiKey} ${searchApiKey}. Forecast revenue 12000000 EUR`,website:'',linkedin:''}};
  assert.equal((await call('/api/businesses','POST',{record})).status,201);assert.equal((await call('/api/businesses/logged-project/stages/1/start','POST',{})).status,200);
  await call('/api/ai-logs');assert.equal(calls,0,'Viewing logs must not initiate external work');
  assert.equal((await api.processDue()).completed,0);
  const list=await call('/api/ai-logs?businessId=logged-project&limit=100');assert.equal(list.status,200);
  const logs=list.body.logs,events=new Set(logs.map(log=>log.event));
  for(const event of ['task_started','request_started','response_received','usage_recorded','response_validated','checkpoint_saved','task_completed'])assert.ok(events.has(event),`Missing ${provider} ${event}`);
  assert.ok(logs.every(log=>log.businessId==='logged-project'&&log.runId&&log.taskKey==='research:0'));
  assert.ok(logs.every(log=>!Object.hasOwn(log,'payload')),'List responses must omit large payloads');
  const request=logs.find(log=>log.event==='request_started'&&log.provider===provider);assert.ok(request.callId);assert.ok(request.reservationId);
  const detail=await call('/api/ai-logs/'+request.id);assert.equal(detail.status,200);assert.ok(detail.body.log.payload);
  assert.match(JSON.stringify(detail.body.log.payload),/Forecast revenue 12000000 EUR/,'A token-budget setting is not a credential to redact');
  const timeline=(await call('/api/ai-logs?callId='+request.callId)).body.logs;
  assert.ok(timeline.some(log=>log.event==='response_received'&&log.httpStatus===200));assert.ok(timeline.some(log=>log.event==='usage_recorded'&&log.totalTokens===150));assert.ok(timeline.every(log=>log.callId===request.callId));
  const raw=(await db.prepare('SELECT * FROM ai_communication_logs').all()).results;
  assert.equal(JSON.stringify(raw).includes(apiKey),false);assert.equal(JSON.stringify(raw).includes(searchApiKey),false);assert.match(JSON.stringify(raw),/REDACTED/);
  assert.equal((await call('/api/ai-logs/'+request.id,'GET',undefined,'other-owner')).status,404);assert.deepEqual((await call('/api/ai-logs','GET',undefined,'other-owner')).body.logs,[]);
  const expectedCalls=provider==='openai'?1:2;assert.equal(calls,expectedCalls);
  await runtime.close();connect();assert.equal((await call('/api/ai-logs')).body.logs.length,logs.length);assert.equal(calls,expectedCalls);
  // Replaying the saved task is itself logged, without another external call.
  await call('/api/businesses/logged-project/stages/1/start','POST',{});await api.processDue();assert.equal(calls,expectedCalls);assert.ok((await call('/api/ai-logs')).body.logs.some(log=>log.event==='checkpoint_reused'));
  const project=(await call('/api/workspace')).body.businesses[0];assert.equal((await call('/api/businesses/logged-project','DELETE',{expectedRevision:project.revision})).status,200);assert.deepEqual((await call('/api/ai-logs')).body.logs,[]);assert.equal((await call('/api/ai-logs/'+request.id)).status,404);
});

test('a response arriving after manual pause remains auditable while analysis writes stay fenced',async t=>{
  let enter,release;const entered=new Promise(resolve=>enter=resolve),released=new Promise(resolve=>release=resolve);
  const db=openSqliteDatabase(':memory:');let api;
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,client:{ready:true},documentVersion:0,livePmf:{async run(_,context){
    const reservationId=await context.reserveRequest({estimatedInputTokens:100,maxOutputTokens:100});
    const event={provider:'openai',model:'test-model',callId:'late-call',taskKey:'research:0',reservationId};
    await context.recordEvent({...event,event:'request_started',payload:{input:'A synthetic request'}});enter();await released;
    await context.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80});
    const saved=await context.recordEvent({...event,event:'response_received',httpStatus:200,payload:{output:'A response received after pause'}});assert.equal(saved.recorded,true);
    await assert.rejects(context.save('stale-analysis',{mustNotBeSaved:true}),error=>error.name==='AbortError');throw context.signal.reason;
  }}});
  api=createApi({db,engine:runtime});let processing;
  t.after(async()=>{release();if(processing)await processing;await runtime.close();db.close();});
  const call=async(path,method='GET',body)=>api.fetch(new Request('https://late-log.test'+path,{method,headers:{Origin:'https://late-log.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');
  const record={id:'paused-log',created:true,params:{name:'Paused log',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineers',notes:'',website:'',linkedin:''}};
  await call('/api/businesses','POST',{record});await call('/api/businesses/paused-log/stages/1/start','POST',{});processing=api.processDue();await entered;
  assert.equal((await call('/api/businesses/paused-log/stages/1/pause','POST',{})).status,200);release();await processing;
  const logs=await (await call('/api/ai-logs?callId=late-call')).json();assert.deepEqual(logs.logs.map(log=>log.event),['response_received','request_started']);
  assert.equal((await db.prepare('SELECT tokens FROM pmf_runs').first()).tokens,80);assert.equal((await db.prepare('SELECT count(*) AS n FROM pmf_checkpoints').first()).n,0);assert.equal((await db.prepare('SELECT status FROM jobs WHERE stage=1').first()).status,'paused');
});
