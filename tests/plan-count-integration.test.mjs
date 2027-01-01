import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';
import {createOpenAIClient} from '../server/openai-client.mjs';
import {createMunitoClient} from '../server/munito-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createLiveGtm} from '../server/live-gtm.mjs';
import {mockGtmClient} from './fixtures/gtm.mjs';
import {pmfWorkTotal} from '../server/live-pmf.mjs';
import * as simulation from '../server/engine.mjs';
import {createGeminiHttpMock,createOpenAIHttpMock} from './fixtures/gemini-http.mjs';
import {createMunitoHttpMock} from './fixtures/munito-http.mjs';

for(const [provider,count,documentVersion,agentIds] of [['gemini',1,1],['gemini',7,0],['gemini',13,0],['openai',1,0],['munito',7,0],['gemini',1,1,['finance']],['gemini',7,0,['technical','legal']],['openai',1,0,['finance','market','risk']],['munito',7,0,['pricing','sales']]]){
  test(`${provider} saves exactly ${count} plans, ${agentIds?.length||22} chosen roles and the shrinking funnel (PDF version ${documentVersion})`,async()=>{
    const apiKey='mock-count-private-key-never-live',searchApiKey='tvly-mock-count-key-never-live',industry='Robotics and automation',region='Europe';
    const mockOptions={apiKey,searchApiKey,industry,region,year:2026};
    const http=(provider==='gemini'?createGeminiHttpMock:provider==='openai'?createOpenAIHttpMock:createMunitoHttpMock)(mockOptions);
    const client=(provider==='gemini'?createGeminiClient:provider==='openai'?createOpenAIClient:createMunitoClient)({apiKey,fetchImpl:http.fetchImpl,...(provider!=='openai'?{searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl:http.fetchImpl})}:{})});
    const db=openSqliteDatabase(':memory:');let timestamp=Date.UTC(2026,11,9,12);
    const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:provider,BUSINESS_ENGINE_MARKETING_MODE:'simulation',[provider.toUpperCase()+'_API_KEY']:apiKey,TAVILY_API_KEY:searchApiKey},simulation,client,documentVersion,liveGtm:createLiveGtm({client:mockGtmClient({provider}),agents:simulation.agentDefinitions.filter(agent=>!agentIds||agentIds.includes(agent.id)),config:{provider,model:'test-gtm'}}),now:()=>timestamp});
    const api=createApi({db,engine:runtime,now:()=>timestamp,durations:[1,1,1,1]});
    const call=async(path,method='GET',body)=>{const response=await api.fetch(new Request('https://count.test'+path,{method,headers:{Origin:'https://count.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');return {status:response.status,body:await response.json()};};
    const project=async()=>(await call('/api/workspace')).body.businesses[0];
    try{
      const selectedIds=simulation.agentDefinitions.filter(agent=>!agentIds||agentIds.includes(agent.id)).map(agent=>agent.id),agentCount=selectedIds.length;
      const record={id:'count-project',created:true,params:{name:count===1?'X':'My wearable lifting idea',industry,region,capital:150000,roi:18,planCount:count,...(agentIds?{agentIds}:{}),advantages:'An engineering team',notes:'Develop a wearable support product for warehouse workers.',website:'',linkedin:''}};
      const created=await call('/api/businesses','POST',{record});assert.equal(created.status,201);assert.equal(created.body.business.phases[0].stats.plansTotal,count);assert.equal(created.body.business.phases[0].assessments,count*agentCount);
      assert.equal((await call('/api/businesses/count-project/stages/1/start','POST',{})).status,200);
      assert.equal((await api.processDue()).completed,1,JSON.stringify((await project()).phases[0]));
      let saved=await project();const run=await db.prepare('SELECT * FROM pmf_runs').first();
      assert.equal(saved.results[1].ideas.length,count);assert.equal(saved.phases[0].stats.plansCompleted,count);assert.equal(saved.phases[0].stats.evaluationsCompleted,count*agentCount);assert.equal(run.completed,pmfWorkTotal(agentCount,documentVersion,count));assert.equal(run.reserved_tokens,0);assert.deepEqual(JSON.parse(run.config_json).agentIds,selectedIds);
      const reviewers=new Set(http.requests.filter(request=>request.kind==='ratings_json').map(request=>request.prompt.agent.id));assert.deepEqual([...reviewers].sort(),[...selectedIds].sort());
      for(const idea of saved.results[1].ideas){const ratings=(await call('/api/businesses/count-project/evaluations/1/'+idea.id)).body.ratings;assert.deepEqual(ratings.map(rating=>rating.id).sort(),[...selectedIds].sort());assert.equal(idea.score,Math.round(ratings.reduce((sum,rating)=>sum+rating.score,0)/agentCount*10)/10);}
      assert.equal(http.requests.filter(request=>request.kind==='concepts_json').length,count===1?0:1);
      assert.equal(http.requests.filter(request=>request.kind==='plans_json').length,Math.ceil(count/5));assert.equal(http.requests.filter(request=>request.kind==='ratings_json').length,agentCount*Math.ceil(count/10));
      if(count===1){assert.equal(saved.results[1].ideas[0].name,record.params.name);assert.ok(http.requests.filter(request=>request.kind==='plans_json').every(request=>request.prompt.task.includes('founder’s own idea')&&request.prompt.brief.notes===record.params.notes));}
      const evaluation=await call('/api/businesses/count-project/evaluations/1/'+count);assert.equal(evaluation.status,200);assert.equal(evaluation.body.ratings.length,agentCount);
      assert.equal((await call('/api/businesses/count-project/evaluations/1/'+(count+1))).status,404);
      const generationTasks=pmfWorkTotal(agentCount,documentVersion,count),searches=provider==='openai'?0:8+(documentVersion?count:0);assert.equal(run.requests,generationTasks+searches);assert.equal(run.tokens,generationTasks*150);
      if(documentVersion){
        assert.equal((await db.prepare('SELECT count(*) AS count FROM plan_dossiers WHERE page_count=24').first()).count,count);
        const pdf=await api.fetch(new Request('https://count.test/api/businesses/count-project/plans/1/pdf'),'owner');assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
      }
      const requestCount=http.requests.length;let survivors=Math.max(1,Math.ceil(count/2));
      for(let stage=2;stage<=4;stage++){
        assert.equal(saved.results[stage-1].selectedIds.length,survivors);const accepted=new Set(saved.results[stage-1].selectedIds);
        assert.equal((await call(`/api/businesses/count-project/stages/${stage}/start`,'POST',{})).status,200);timestamp+=10;assert.equal((await api.processDue()).completed,1);
        saved=await project();if(stage===2){assert.equal(saved.results[2].provider,provider);assert.ok(saved.results[2].ideas.every(idea=>idea.gtm.isDraft));}assert.equal(saved.results[stage].ideas.length,survivors);assert.ok(saved.results[stage].ideas.every(idea=>accepted.has(idea.id)&&idea.plan.provenance.provider===provider));
        const ratings=(await call(`/api/businesses/count-project/evaluations/${stage}/${saved.results[stage].ideas[0].id}`)).body.ratings;assert.deepEqual(ratings.map(rating=>rating.id).sort(),[...selectedIds].sort());
        if(stage<4)survivors=Math.max(1,Math.ceil(survivors/2));assert.equal(saved.results[stage].selectedIds.length,survivors);
      }
      assert.equal(http.requests.length,requestCount,'GTM uses its separate mocked connector and Marketing/Sales reuse saved plans');
    }finally{await runtime.close();db.close();}
  });
}

test('two concurrent projects use separate chosen panels in the same runtime',async()=>{
  const apiKey='mock-concurrent-panel-key',searchApiKey='tvly-mock-concurrent-panel-key',industry='Robotics and automation',region='Europe';
  const http=createGeminiHttpMock({apiKey,searchApiKey,industry,region,year:2026}),client=createGeminiClient({apiKey,fetchImpl:http.fetchImpl,searchClient:createTavilyClient({apiKey:searchApiKey,fetchImpl:http.fetchImpl})}),db=openSqliteDatabase(':memory:');
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:apiKey,TAVILY_API_KEY:searchApiKey},simulation,client,documentVersion:0,now:()=>Date.UTC(2026,11,9,12)}),api=createApi({db,engine:runtime,now:()=>Date.UTC(2026,11,9,12)});
  const call=async(path,body)=>{const response=await api.fetch(new Request('https://panels.test'+path,{method:'POST',headers:{Origin:'https://panels.test','Content-Type':'application/json'},body:JSON.stringify(body)}),'owner');assert.ok(response.ok,await response.clone().text());};
  try{
    for(const [id,agentIds] of [['finance-only',['finance']],['technical-and-legal',['technical','legal']]]){
      await call('/api/businesses',{record:{id,created:true,params:{name:id,industry,region,capital:150000,roi:18,planCount:1,agentIds,advantages:'A delivery team',notes:'A wearable support pilot',linkedin:'',website:''}}});
      await call('/api/businesses/'+id+'/stages/1/start',{});
    }
    await api.processDue(undefined,{dispatchLive:true});await api.drainBackground();
    for(const [id,expected] of [['finance-only',['finance']],['technical-and-legal',['technical','legal']]]){
      const run=await db.prepare('SELECT * FROM pmf_runs WHERE business_id=?').bind(id).first();assert.equal(run.status,'complete',JSON.stringify({businessId:id,progress:JSON.parse(run.progress_json)}));assert.deepEqual(JSON.parse(run.config_json).agentIds,expected);assert.equal(run.requests,17+expected.length);
      const calls=http.requests.filter(request=>request.kind==='ratings_json'&&request.prompt.brief.name===id);assert.deepEqual(calls.map(request=>request.prompt.agent.id).sort(),[...expected].sort());
      const saved=JSON.parse((await db.prepare('SELECT ratings_json FROM idea_evaluations WHERE business_id=? AND stage=1 AND idea_id=1').bind(id).first()).ratings_json);assert.deepEqual(saved.map(rating=>rating.id).sort(),[...expected].sort());
    }
  }finally{await runtime.close();await api.drainBackground();db.close();}
});
