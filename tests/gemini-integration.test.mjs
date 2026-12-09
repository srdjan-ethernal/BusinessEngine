import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createApi} from '../server/api.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';
import {createOpenAIClient} from '../server/openai-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';
import {createGeminiHttpMock,createOpenAIHttpMock} from './fixtures/gemini-http.mjs';

test('Gemini HTTP publishes 100 saved 24-page PDFs and 2200 ratings in 857 requests',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-gemini-integration-')),filename=join(folder,'workspace.sqlite');
  const apiKey='mock-gemini-integration-private-key',searchApiKey='tvly-mock-integration-private-key',env={BUSINESS_ENGINE_PMF_PROVIDER:'gemini',BUSINESS_ENGINE_GTM_MODE:'simulation',GEMINI_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey};
  const http=createGeminiHttpMock({apiKey,searchApiKey,industry:'Robotics and automation',region:'Serbia',year:2026,privateValues:['PRIVATE_PROJECT_NAME','PRIVATE_ADVANTAGES','PRIVATE_NOTES','https://private-company.example','https://private-profile.example']}),searchClient=createTavilyClient({apiKey:searchApiKey,fetchImpl:http.fetchImpl}),client=createGeminiClient({apiKey,searchClient,fetchImpl:http.fetchImpl});let timestamp=Date.UTC(2026,11,8,12),db=openSqliteDatabase(filename),runtime,api;
  const connect=()=>{runtime=createRuntimeEngine({db,env,simulation,client,now:()=>timestamp});api=createApi({db,engine:runtime,now:()=>timestamp,durations:[10,10,10,10]});};connect();
  t.after(async()=>{await runtime.close();db.close();await rm(filename,{force:true});await rmdir(folder);});
  const call=async(path,method='GET',body)=>{const response=await api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'integration-owner');return {status:response.status,body:await response.json()};};
  const record={id:'integrated-robot-factory',created:true,activeStep:1,params:{name:'PRIVATE_PROJECT_NAME',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia',advantages:'PRIVATE_ADVANTAGES',linkedin:'https://private-profile.example',website:'https://private-company.example',notes:'PRIVATE_NOTES'}};
  assert.equal((await call('/api/businesses','POST',{record})).status,201);assert.equal((await call('/api/businesses/integrated-robot-factory/stages/1/start','POST',{})).status,200);await call('/api/workspace');assert.equal(http.requests.length,0,'HTTP reads must not start model requests');
  assert.equal((await api.processDue()).completed,1,JSON.stringify((await call('/api/workspace')).body));assert.equal(http.requests.length,857);assert.equal(http.requests.filter(request=>request.kind==='search').length,108);assert.equal(http.requests.filter(request=>request.kind!=='search').length,749);assert.equal(http.requests.filter(request=>request.kind==='dossier_json').length,400);assert.equal(http.requests.filter(request=>request.kind==='ratings_json').length,220);
  const rows=(await db.prepare('SELECT idea_id,ratings_json FROM idea_evaluations WHERE stage=1 ORDER BY idea_id').all()).results;assert.equal(rows.length,100);assert.equal(rows.reduce((count,row)=>count+JSON.parse(row.ratings_json).length,0),2200);assert.ok(rows.every(row=>new Set(JSON.parse(row.ratings_json).map(rating=>rating.id)).size===22));
  assert.ok(rows.every(row=>JSON.parse(row.ratings_json).every(rating=>!['robotics','government'].includes(rating.id))));
  const ledger=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(ledger.status,'complete');assert.equal(ledger.requests,857);assert.equal(ledger.tokens,749*150);assert.equal(ledger.search_calls,108);assert.equal(ledger.reserved_tokens,0);assert.equal((await db.prepare('SELECT count(*) AS count FROM pmf_requests').first()).count,857);assert.equal((await db.prepare('SELECT count(*) AS count FROM pmf_checkpoints').first()).count,857);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM plan_dossiers WHERE page_count=24').first()).count,100);
  let workspace=await call('/api/workspace'),project=workspace.body.businesses[0];const research=project.results[1].research,ideas=project.results[1].ideas;assert.equal(ideas.length,100);assert.equal(project.results[1].selectedIds.length,50);assert.equal(project.phases[0].provider,'gemini');assert.equal(project.results[1].usage.totalTokens,112350);assert.equal(research.searchProvider,'tavily');assert.equal(research.sources.length,16);assert.ok(research.sources.every(source=>http.sourceUrls.has(source.url)));assert.ok(ideas.every(idea=>idea.provider==='gemini'&&idea.plan.provenance.provider==='gemini'&&idea.report.pageCount===24));
  const report=await call('/api/businesses/integrated-robot-factory/plans/1/report');assert.equal(report.status,200);assert.equal(report.body.report.sections.length,22);assert.equal(report.body.report.pageCount,24);
  const pdf=await api.fetch(new Request('https://businessengine.test/api/businesses/integrated-robot-factory/plans/1/pdf'),'integration-owner');assert.equal(pdf.status,200);assert.equal(pdf.headers.get('Content-Type'),'application/pdf');assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  const sourceById=new Map(research.sources.map(source=>[source.id,source]));assert.ok(ideas.every(idea=>idea.plan.sourceIds.every(id=>sourceById.has(id))));
  const searchRows=(await db.prepare("SELECT value_json FROM pmf_checkpoints WHERE task_key LIKE '%:search'").all()).results.map(row=>JSON.parse(row.value_json));assert.equal(searchRows.length,108);for(const source of research.sources){const checkpoint=searchRows.find(saved=>saved.sources.some(item=>item.url===source.url));assert.equal(source.retrievedAt,checkpoint.generatedAt);}
  assert.equal(research.researchedAt,new Date(Math.max(...searchRows.map(saved=>Date.parse(saved.generatedAt)))).toISOString());
  const evaluation=await call('/api/businesses/integrated-robot-factory/evaluations/1/1');assert.equal(evaluation.status,200);assert.equal(evaluation.body.ratings.length,simulation.agentDefinitions.length);assert.ok(evaluation.body.ratings.every(rating=>rating.provider==='gemini'&&rating.sourceIds.every(id=>sourceById.has(id))&&rating.reasoning.includes(rating.id)));
  const browserPayload=JSON.stringify([await call('/api/config'),workspace,evaluation]);assert.equal(browserPayload.includes(apiKey),false);assert.equal(browserPayload.includes(searchApiKey),false);assert.equal(browserPayload.includes('api.openai.com'),false);
  await runtime.close();db.close();db=openSqliteDatabase(filename);connect();workspace=await call('/api/workspace');project=workspace.body.businesses[0];assert.deepEqual(project.results[1].research,research);assert.equal(http.requests.length,857);assert.equal((await call('/api/businesses/integrated-robot-factory/evaluations/1/100')).body.ratings.length,simulation.agentDefinitions.length);assert.equal((await call('/api/businesses/integrated-robot-factory/plans/1/report')).status,200);
  const accepted=new Set(project.results[1].selectedIds);assert.equal((await call('/api/businesses/integrated-robot-factory/stages/2/start','POST',{expectedRevision:project.revision})).status,200);timestamp+=20;assert.equal((await api.processDue()).completed,1);project=(await call('/api/workspace')).body.businesses[0];assert.equal(project.results[2].provider,'simulation');assert.equal(project.results[2].ideas.length,50);assert.ok(project.results[2].ideas.every(idea=>accepted.has(idea.id)&&idea.plan.provenance.provider==='gemini'&&idea.plan.executiveSummary===ideas.find(original=>original.id===idea.id).plan.executiveSummary));assert.equal(http.requests.length,857,'later simulation stages must not add Gemini calls');
});

for(const provider of ['openai','gemini'])test(`${provider} persists custom industry and propagates nondefault ideation through every real prompt`,async()=>{
  const industry='Ocean cleanup and circular marine services',innovationLevel='new_category',ideaDiversity='wide',apiKey='mock-model-key-never-live',searchApiKey='tvly-mock-private-key-never-live';
  const options={apiKey,searchApiKey,industry,region:'Europe',year:2026,innovationLevel,ideaDiversity,privateValues:['PRIVATE_ADVANTAGES','PRIVATE_NOTES']};
  const http=provider==='gemini'?createGeminiHttpMock(options):createOpenAIHttpMock(options);
  const client=provider==='gemini'?createGeminiClient({apiKey,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl:http.fetchImpl}),fetchImpl:http.fetchImpl}):createOpenAIClient({apiKey,fetchImpl:http.fetchImpl,maxAttempts:1});
  const db=openSqliteDatabase(':memory:'),env={BUSINESS_ENGINE_PMF_PROVIDER:provider,[provider==='gemini'?'GEMINI_API_KEY':'OPENAI_API_KEY']:apiKey,TAVILY_API_KEY:searchApiKey};
  const runtime=createRuntimeEngine({db,env,simulation,client,now:()=>Date.UTC(2026,11,8,12)}),api=createApi({db,engine:runtime,now:()=>Date.UTC(2026,11,8,12)});
  const call=async(path,method='GET',body)=>{const response=await api.fetch(new Request('https://parameters.test'+path,{method,headers:{Origin:'https://parameters.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'custom-owner');return {status:response.status,body:await response.json()};};
  try{
    const record={id:'custom-ideation',created:true,activeStep:1,params:{name:'Marine opportunity studio',industry,innovationLevel,ideaDiversity,region:'Europe',capital:150000,roi:18,advantages:'PRIVATE_ADVANTAGES',notes:'PRIVATE_NOTES',linkedin:'',website:''}};
    const created=await call('/api/businesses','POST',{record});assert.equal(created.status,201);assert.equal(created.body.business.params.innovationLevel,innovationLevel);assert.equal(created.body.business.params.ideaDiversity,ideaDiversity);
    assert.equal((await call('/api/businesses/custom-ideation/stages/1/start','POST',{})).status,200);
    assert.equal((await api.processDue()).completed,1,JSON.stringify((await call('/api/workspace')).body));
    const project=(await call('/api/workspace')).body.businesses[0];assert.equal(project.params.industry,industry);assert.equal(project.params.region,'Europe');assert.equal(project.params.innovationLevel,innovationLevel);assert.equal(project.params.ideaDiversity,ideaDiversity);assert.equal(project.results[1].provider,provider);assert.equal(project.results[1].ideas.length,100);
    const generation=http.requests.filter(request=>request.kind!=='search');assert.equal(generation.length,749);assert.equal(http.requests.length,provider==='gemini'?857:749);
    assert.deepEqual(new Set(generation.map(request=>request.kind)),new Set(['research_json','concepts_json','plans_json','dossier_json','ratings_json']));
    assert.equal((await db.prepare('SELECT count(*) AS count FROM plan_dossiers WHERE page_count=24').first()).count,100);
    assert.ok(generation.every(request=>request.prompt.brief.industry===industry&&request.prompt.brief.innovationLevel===innovationLevel&&request.prompt.brief.ideaDiversity===ideaDiversity));
    const original=JSON.parse((await db.prepare('SELECT record_json FROM businesses WHERE owner_id=? AND id=?').bind('custom-owner','custom-ideation').first()).record_json);
    assert.equal(original.params.innovationLevel,innovationLevel);assert.equal(original.params.ideaDiversity,ideaDiversity);
  }finally{await runtime.close();db.close();}
});

test('normalizing legacy default parameters resumes the same Tavily checkpoint without another search credit',async()=>{
  const apiKey='mock-model-key-never-live',searchApiKey='tvly-mock-key-never-live',industry='Ocean cleanup services',region='Europe';
  const http=createGeminiHttpMock({apiKey,searchApiKey,industry,region,year:2026}),transport=[];let failFirstGeneration=true;
  const fetchImpl=async(url,options)=>{transport.push(url);if(url.startsWith('https://generativelanguage.googleapis.com/')&&failFirstGeneration){failFirstGeneration=false;return new Response('private quota details',{status:429});}return http.fetchImpl(url,options);};
  const client=createGeminiClient({apiKey,fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl})}),db=openSqliteDatabase(':memory:');
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey},simulation,client,now:()=>Date.UTC(2026,11,8,12)}),api=createApi({db,engine:runtime,now:()=>Date.UTC(2026,11,8,12)});
  const call=async(path,method='GET',body)=>{const response=await api.fetch(new Request('https://resume.test'+path,{method,headers:{Origin:'https://resume.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'legacy-owner');return {status:response.status,body:await response.json()};};
  try{
    const record={id:'legacy-parameters',created:true,activeStep:1,params:{name:'Legacy project',industry,region,capital:150000,roi:18,advantages:'A delivery team',notes:'Customer discovery first',linkedin:'',website:''}};
    assert.equal((await call('/api/businesses','POST',{record})).status,201);assert.equal((await call('/api/businesses/legacy-parameters/stages/1/start','POST',{})).status,200);assert.equal((await api.processDue()).completed,0);
    const run=await db.prepare('SELECT * FROM pmf_runs').first();assert.equal(run.status,'paused');assert.equal(run.requests,2);
    // This snapshot models a run started before detailed reports existed.
    const legacyConfig=JSON.parse(run.config_json);delete legacyConfig.documentVersion;
    await db.prepare('UPDATE pmf_runs SET config_json=? WHERE id=?').bind(JSON.stringify(legacyConfig),run.id).run();
    const checkpoint=await db.prepare("SELECT * FROM pmf_checkpoints WHERE task_key='research:0:search'").first();assert.ok(checkpoint);
    const legacySearch=JSON.parse(checkpoint.value_json);legacySearch.version=2;legacySearch.inputHash='a'.repeat(64);
    await db.prepare('UPDATE pmf_checkpoints SET value_json=? WHERE run_id=? AND task_key=?').bind(JSON.stringify(legacySearch),run.id,checkpoint.task_key).run();
    const stored=await db.prepare('SELECT * FROM businesses').first(),legacyRecord=JSON.parse(stored.record_json);delete legacyRecord.params.innovationLevel;delete legacyRecord.params.ideaDiversity;delete legacyRecord.params.planCount;
    await db.prepare('UPDATE businesses SET record_json=? WHERE owner_id=? AND id=?').bind(JSON.stringify(legacyRecord),'legacy-owner',record.id).run();
    await db.prepare('UPDATE pmf_runs SET brief_hash=? WHERE id=?').bind(createHash('sha256').update(JSON.stringify(legacyRecord.params)).digest('hex'),run.id).run();
    const hydrated=(await call('/api/workspace')).body.businesses[0];assert.equal(hydrated.params.innovationLevel,'standard');assert.equal(hydrated.params.ideaDiversity,'balanced');
    const saved=await call('/api/businesses/legacy-parameters','PUT',{record:hydrated,expectedRevision:hydrated.revision});assert.equal(saved.status,200);assert.equal(saved.body.business.phases[0].status,'paused');
    assert.equal((await db.prepare('SELECT id FROM pmf_runs WHERE status!=?').bind('superseded').first()).id,run.id,'Adding default fields must preserve the original run');
    assert.deepEqual(JSON.parse((await db.prepare('SELECT value_json FROM pmf_checkpoints WHERE run_id=? AND task_key=?').bind(run.id,checkpoint.task_key).first()).value_json),legacySearch,'Default normalization must preserve paid search evidence');
    assert.equal((await call('/api/businesses/legacy-parameters/stages/1/start','POST',{})).status,200);assert.equal((await api.processDue()).completed,1);
    assert.equal(transport.filter(url=>url==='https://api.tavily.com/search').length,8,'Each research area consumes one search credit, including the area completed before normalization');
    assert.equal(transport.length,258,'Only the failed generation is repeated; no successful search is repeated');
    const complete=(await call('/api/workspace')).body.businesses[0];assert.equal(complete.results[1].ideas.length,100);assert.equal(complete.phases[0].documentVersion,0);assert.equal((await db.prepare('SELECT count(*) AS count FROM plan_dossiers').first()).count,0);assert.equal((await db.prepare('SELECT search_calls FROM pmf_runs WHERE id=?').bind(run.id).first()).search_calls,8);
  }finally{await runtime.close();db.close();}
});
