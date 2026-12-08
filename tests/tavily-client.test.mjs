import test from 'node:test';
import assert from 'node:assert/strict';
import {createTavilyClient} from '../server/tavily-client.mjs';
const key='tvly-test-only-not-a-real-key-0123456789',query='Robotics Serbia customer demand 2026';
const payload=()=>({query,request_id:'tavily-mock',results:[{url:'https://industry.example/report#section',title:'Industry report',content:'Source snippet about robotics pilots.'},{url:'http://127.0.0.1/private',title:'Excluded',content:'Private source'},{url:'https://industry.example/report#section',title:'Duplicate',content:'Duplicate'}],usage:{credits:1}});
const json=value=>new Response(JSON.stringify(value));

test('Tavily performs only fixed-cost basic search with header auth and a separate zero-token reservation',async()=>{
  let request;const reservations=[],usages=[];
  const client=createTavilyClient({apiKey:key,fetchImpl:async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return json(payload());}});
  const value=await client.search({query,beforeRequest:meta=>{reservations.push(meta);return 'search-reservation';},onUsage:meta=>usages.push(meta)});
  assert.equal(request.url,'https://api.tavily.com/search');assert.equal(request.options.headers.Authorization,'Bearer '+key);assert.equal(request.options.redirect,'error');assert.ok(!request.options.body.includes(key));assert.ok(!request.url.includes(key));
  assert.equal(request.body.search_depth,'basic');assert.equal(request.body.auto_parameters,false);assert.equal(request.body.include_answer,false);assert.equal(request.body.include_raw_content,false);assert.equal(request.body.max_results,7);assert.equal(request.body.include_usage,true);
  assert.deepEqual(reservations,[{model:'tavily-basic',kind:'web_search',estimatedInputTokens:0,maxOutputTokens:0,webSearch:false,attempt:1}]);assert.equal(usages[0].reservationId,'search-reservation');assert.equal(usages[0].totalTokens,0);assert.equal(usages[0].webSearchCalls,1);assert.equal(usages[0].searchCredits,1);
  assert.equal(value.provider,'tavily');assert.equal(value.query,query);assert.equal(value.sources.length,1);assert.equal(value.sources[0].url,'https://industry.example/report#section');assert.equal(value.content[0].snippet,'Source snippet about robotics pilots.');assert.ok(Number.isFinite(Date.parse(value.sources[0].retrievedAt)));
});

test('successful search is accounted before source validation and returned snippets are bounded',async()=>{
  let accounted=0;
  const client=createTavilyClient({apiKey:key,fetchImpl:async()=>json({results:[]})});await assert.rejects(client.search({query,onUsage:()=>accounted++}),error=>error.code==='missing_sources');assert.equal(accounted,1);
  const fixture=payload();fixture.results[0].content='x'.repeat(10000);
  const bounded=await createTavilyClient({apiKey:key,fetchImpl:async()=>json(fixture)}).search({query});assert.equal(bounded.content[0].snippet.length,4000);
  const invalid=createTavilyClient({apiKey:key,fetchImpl:async()=>json({results:[{url:'javascript:alert(1)',content:'Unusable'}, {url:'https://user:password@example.com/private',content:'Unusable'}]})});await assert.rejects(invalid.search({query}),error=>error.code==='missing_sources');
});

test('Tavily key and quota errors stop without retries, upgrades or leaked provider details',async()=>{
  for(const [status,code] of [[401,'search_configuration'],[403,'search_configuration'],[429,'rate_limit'],[432,'rate_limit'],[433,'rate_limit'],[434,'http'],[500,'http']]){let calls=0,reserved=0,settled=0;const client=createTavilyClient({apiKey:key,fetchImpl:async()=>{calls++;return new Response(key+' upstream secret',{status});}});await assert.rejects(client.search({query,beforeRequest:()=>reserved++,onUsage:()=>settled++}),error=>error.code===code&&error.provider==='tavily'&&!error.message.includes(key)&&!error.message.includes('upstream secret'));assert.equal(calls,1);assert.equal(reserved,1);assert.equal(settled,0);}
});

test('missing credentials, invalid queries and cancelled searches never call the provider',async()=>{
  let calls=0;const fetchImpl=async()=>calls++;
  await assert.rejects(createTavilyClient({fetchImpl}).search({query}),error=>error.code==='search_configuration');
  const client=createTavilyClient({apiKey:key,fetchImpl});for(const query of ['', 'x'.repeat(401),null])await assert.rejects(client.search({query}),error=>error.code==='validation');
  const controller=new AbortController();controller.abort();await assert.rejects(client.search({query,signal:controller.signal}),error=>error.name==='AbortError');assert.equal(calls,0);
});

test('unknown transport outcomes retain reservations, callbacks propagate, and search responses are bounded',async()=>{
  let settled=0;
  for(const fetchImpl of [async()=>{throw new TypeError(key);},async()=>new Response('not-json '+key),async()=>json({padding:'x'.repeat(2*1024*1024)})]){
    const client=createTavilyClient({apiKey:key,fetchImpl});await assert.rejects(client.search({query,onUsage:()=>settled++}),error=>['network','invalid_response'].includes(error.code)&&!error.message.includes(key));assert.equal(settled,0);
  }
  const budget=new Error('budget');await assert.rejects(createTavilyClient({apiKey:key,fetchImpl:async()=>{throw new Error('must not fetch');}}).search({query,beforeRequest:()=>{throw budget;}}),error=>error===budget);
  const accounting=new Error('accounting');await assert.rejects(createTavilyClient({apiKey:key,fetchImpl:async()=>json(payload())}).search({query,onUsage:()=>{throw accounting;}}),error=>error===accounting);
  const stalled=createTavilyClient({apiKey:key,timeoutMs:10,fetchImpl:async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});await assert.rejects(stalled.search({query}),error=>error.code==='timeout');
});
