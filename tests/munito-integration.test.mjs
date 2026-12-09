import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {createMunitoClient,DEFAULT_MUNITO_MODEL,MUNITO_EU_BASE_URL} from '../server/munito-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';
import {createMunitoHttpMock} from './fixtures/munito-http.mjs';

const apiKey='munitoai_test_private_key_never_live',searchApiKey='tvly-test-private-key-never-live';
const env={BUSINESS_ENGINE_PMF_PROVIDER:'munito',MUNITO_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey};
const record={id:'munito-robot-factory',created:true,activeStep:1,params:{name:'PRIVATE_PROJECT_NAME',industry:'Robotics and automation',capital:150000,roi:18,region:'Europe',innovationLevel:'innovative',ideaDiversity:'broad',advantages:'PRIVATE_ADVANTAGES',notes:'PRIVATE_NOTES',website:'',linkedin:''}};
function connect(db,clock,client,options={}){
  const runtime=createRuntimeEngine({db,env,simulation,client,now:()=>clock.value,...options});
  const api=createApi({db,engine:runtime,now:()=>clock.value});
  const call=async(path,method='GET',body,owner='munito-owner')=>{
    const response=await api.fetch(new Request('https://munito.test'+path,{method,headers:{Origin:'https://munito.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
    return {status:response.status,body:await response.json()};
  };
  return {runtime,api,call};
}
const mockOptions={apiKey,searchApiKey,industry:record.params.industry,region:'Europe',year:2026,innovationLevel:'innovative',ideaDiversity:'broad',privateValues:['PRIVATE_PROJECT_NAME','PRIVATE_ADVANTAGES','PRIVATE_NOTES']};

test('Munito EU HTTP publishes 100 stored 24-page PDFs and 2200 ratings with private credentials',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-munito-')),filename=join(folder,'workspace.sqlite'),clock={value:Date.UTC(2026,11,9,12)};
  const http=createMunitoHttpMock(mockOptions),client=createMunitoClient({apiKey,fetchImpl:http.fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl:http.fetchImpl})});
  let db=openSqliteDatabase(filename),f=connect(db,clock,client);
  t.after(async()=>{await f.runtime.close();db.close();await rm(folder,{recursive:true,force:true});});
  const caps=(await f.call('/api/config')).body.capabilities.pmf;
  assert.equal(caps.provider,'munito');assert.equal(caps.ready,true);assert.equal(caps.endpoint,MUNITO_EU_BASE_URL);assert.equal(caps.region,'EU');assert.equal(caps.models.research,DEFAULT_MUNITO_MODEL);assert.equal(caps.requestLimit,1000);assert.equal(caps.concurrency,1);
  assert.equal((await f.call('/api/businesses','POST',{record})).status,201);
  assert.equal((await f.call('/api/businesses/'+record.id+'/stages/1/start','POST',{})).status,200);
  await f.call('/api/workspace');assert.equal(http.transport.length,0,'Reading the UI cannot start provider requests');
  assert.equal((await f.api.processDue()).completed,1,JSON.stringify((await f.call('/api/workspace')).body));
  assert.equal(http.transport.length,857);assert.equal(http.requests.filter(request=>request.kind==='search').length,108);assert.equal(http.requests.filter(request=>request.kind==='dossier_json').length,400);assert.equal(http.requests.filter(request=>request.kind==='ratings_json').length,220);
  const ledger=await db.prepare('SELECT * FROM pmf_runs').first();
  assert.equal(ledger.status,'complete');assert.equal(ledger.requests,857);assert.equal(ledger.tokens,749*150);assert.equal(ledger.search_calls,108);assert.equal(ledger.reserved_tokens,0);
  assert.equal(JSON.parse(ledger.config_json).endpoint,MUNITO_EU_BASE_URL);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM plan_dossiers WHERE provider='munito' AND page_count=24").first()).n,100);
  const ratings=(await db.prepare('SELECT ratings_json FROM idea_evaluations WHERE stage=1').all()).results.flatMap(row=>JSON.parse(row.ratings_json));
  assert.equal(ratings.length,2200);assert.ok(ratings.every(rating=>rating.provider==='munito'&&rating.reasoning.length>30));
  const project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.phases[0].live,true);assert.equal(project.phases[0].provider,'munito');assert.equal(project.results[1].ideas.length,100);assert.equal(project.results[1].selectedIds.length,50);assert.equal(project.results[1].research.searchProvider,'tavily');
  const evaluation=await f.call('/api/businesses/'+record.id+'/evaluations/1/1');assert.equal(evaluation.status,200);assert.equal(evaluation.body.ratings.length,22);
  const report=await f.call('/api/businesses/'+record.id+'/plans/1/report');assert.equal(report.status,200);assert.equal(report.body.report.provider,'munito');assert.equal(report.body.report.sections.length,22);
  const pdfRequest=new Request('https://munito.test/api/businesses/'+record.id+'/plans/1/pdf');
  const pdf=await f.api.fetch(pdfRequest,'munito-owner');assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await f.api.fetch(pdfRequest,'another-owner')).status,404);
  assert.equal((await f.call('/api/businesses/'+record.id+'/evaluations/1/1','GET',undefined,'another-owner')).status,404);
  const payload=JSON.stringify([caps,project,evaluation,report]);assert.equal(payload.includes(apiKey),false);assert.equal(payload.includes(searchApiKey),false);
  await f.runtime.close();db.close();db=openSqliteDatabase(filename);f=connect(db,clock,client);
  assert.equal((await f.call('/api/workspace')).body.businesses[0].results[1].provider,'munito');assert.equal((await f.call('/api/businesses/'+record.id+'/plans/100/report')).status,200);assert.equal(http.transport.length,857);
});

test('Munito quota retries after 20 minutes using the saved search and same request ledger',async t=>{
  const http=createMunitoHttpMock(mockOptions);let failed=false,calls=0;
  const fetchImpl=async(url,request)=>{calls++;if(url.startsWith(MUNITO_EU_BASE_URL)&&!failed){failed=true;return new Response('PRIVATE_PROVIDER_DETAILS',{status:429});}return http.fetchImpl(url,request);};
  const client=createMunitoClient({apiKey,fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl})}),db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,9,12)},f=connect(db,clock,client,{documentVersion:0});
  t.after(async()=>{await f.runtime.close();db.close();});
  await f.call('/api/businesses','POST',{record});await f.call('/api/businesses/'+record.id+'/stages/1/start','POST',{});assert.equal((await f.api.processDue()).completed,0);
  const before=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(before.requests,2);assert.equal(before.search_calls,1);
  const paused=(await f.call('/api/workspace')).body.businesses[0];assert.match(paused.phases[0].error,/Munito.*quota/);assert.equal(paused.phases[0].error.includes('PRIVATE_PROVIDER_DETAILS'),false);
  assert.equal(paused.phases[0].autoResume.nextAttemptAt,clock.value+1200000);
  clock.value+=1199999;await f.api.processDue();assert.equal(calls,2);
  clock.value++;assert.equal((await f.api.processDue()).completed,1);
  const retained=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(retained.id,before.id);assert.equal(retained.requests,258);assert.equal(retained.search_calls,8);assert.equal(calls,258);assert.equal(http.requests.filter(request=>request.kind==='search').length,8);
  assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'complete');
});

test('Munito configuration fails closed and pins the EU endpoint on resume',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());
  for(const settings of [{...env,MUNITO_API_KEY:''},{...env,TAVILY_API_KEY:''},{...env,MUNITO_SEARCH_PROVIDER:'other'},{...env,MUNITO_PMF_MODEL:apiKey}]){
    const runtime=createRuntimeEngine({db,env:settings,simulation});assert.equal(runtime.capabilities().pmf.ready,false);assert.throws(()=>runtime.validateStart(1),error=>error.code==='configuration');await runtime.close();
  }
  const mistaken=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai',OPENAI_PMF_MODEL:apiKey},simulation,client:{ready:true}});
  assert.equal(mistaken.capabilities().pmf.ready,false);assert.equal(mistaken.capabilities().pmf.models,null);assert.equal(JSON.stringify(mistaken.capabilities()).includes(apiKey),false);await mistaken.close();
  let count=0;const f=connect(db,{value:Date.UTC(2026,11,9,12)},{ready:true},{documentVersion:0,livePmf:{async run(){count++;throw Object.assign(new Error('test quota'),{code:'rate_limit'});}}});
  t.after(()=>f.runtime.close());await f.call('/api/businesses','POST',{record});await f.call('/api/businesses/'+record.id+'/stages/1/start','POST',{});await f.api.processDue();
  const run=await db.prepare('SELECT * FROM pmf_runs').first(),snapshot=JSON.parse(run.config_json);snapshot.endpoint='https://api.munito.ai/inference/v1';await db.prepare('UPDATE pmf_runs SET config_json=? WHERE id=?').bind(JSON.stringify(snapshot),run.id).run();
  await f.call('/api/businesses/'+record.id+'/stages/1/start','POST',{});assert.equal((await f.api.processDue()).completed,0);assert.equal(count,1,'Regional configuration mismatch must stop before provider calls');assert.match((await f.call('/api/workspace')).body.businesses[0].phases[0].error,/restart/i);
});
