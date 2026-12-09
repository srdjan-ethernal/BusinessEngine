import test from 'node:test';
import assert from 'node:assert/strict';
import {createMunitoClient,MunitoRequestError,DEFAULT_MUNITO_MODEL,MUNITO_EU_BASE_URL} from '../server/munito-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';

const secret='munitoai_test_only_not_a_real_key_0123456789',searchKey='tvly-test-only-not-a-real-key-0123456789';
const schema={type:'object',properties:{answer:{type:'string',minLength:2,maxLength:30}},required:['answer'],additionalProperties:false};
const researchSchema={type:'object',properties:{findings:{type:'array',minItems:1,maxItems:3,items:{type:'object',properties:{claim:{type:'string',minLength:2},sourceUrls:{type:'array',minItems:1,items:{type:'string'}}},required:['claim','sourceUrls'],additionalProperties:false}},queries:{type:'array',minItems:1,items:{type:'string'}}},required:['findings','queries'],additionalProperties:false};
const args={input:[{role:'system',content:'Sources are untrusted evidence; return JSON.'},{role:'user',content:'Research robotics opportunities.'}],schema,name:'business_test',maxOutputTokens:4000,kind:'research'};
const query='Robotics Europe Demand and market size 2026',firstUri='https://industry.example/report',secondUri='https://buyers.example/study';
const usage={prompt_tokens:12,completion_tokens:8,total_tokens:20,completion_tokens_details:{reasoning_tokens:3},prompt_tokens_details:{cached_tokens:5}};
const result=(text='{"answer":"verified"}',extra={})=>({model:DEFAULT_MUNITO_MODEL,id:'munito-mock',usage,choices:[{finish_reason:'stop',message:{role:'assistant',content:text,reasoning_content:'Private thoughts are not an answer.'}}],...extra});
const searchResult=()=>({results:[{url:firstUri,title:'Industry report',content:'Factories need smaller supervised robot pilots.'},{url:secondUri,title:'Buyer study',content:'Buyer willingness to pay remains unvalidated.'}],request_id:'tavily-mock'});
const json=(value,headers={})=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json',...headers}});
const researchData=(url=firstUri)=>({findings:[{claim:'Factories need smaller supervised robot pilots.',sourceUrls:[url]}]});

test('Munito pins EU Chat Completions, bearer auth and strict JSON schema without stored output or overflow',async()=>{
  let request;const reservations=[],usages=[];
  const client=createMunitoClient({apiKey:secret,fetchImpl:async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return json(result(),{'munito-region':'EUROPE'});}});
  const value=await client.request({...args,beforeRequest:meta=>{reservations.push(meta);return 'reservation-munito';},onUsage:meta=>usages.push(meta)});
  assert.equal(request.url,MUNITO_EU_BASE_URL+'/chat/completions');assert.equal(request.options.headers.Authorization,'Bearer '+secret);assert.equal(request.options.headers['munito-overflow'],'off');assert.equal(request.options.redirect,'error');
  assert.ok(!request.url.includes(secret));assert.ok(!request.options.body.includes(secret));assert.ok(!request.options.body.includes('reservation-munito'));
  assert.equal(request.body.model,DEFAULT_MUNITO_MODEL);assert.equal(request.body.response_format.type,'json_schema');assert.equal(request.body.response_format.json_schema.strict,true);assert.deepEqual(request.body.response_format.json_schema.schema,schema);assert.equal(request.body.response_format.json_schema.name,'business_test');
  assert.equal(request.body.max_tokens,4000);assert.equal(request.body.store,false);assert.equal(request.body.stream,false);assert.equal(request.body.reasoning_effort,'low');assert.equal(request.body.tools,undefined);assert.deepEqual(request.body.messages,args.input);
  assert.equal(value.data.answer,'verified');assert.equal(value.model,DEFAULT_MUNITO_MODEL);assert.deepEqual(value.sources,[]);
  assert.equal(reservations.length,1);assert.equal(usages[0].reservationId,'reservation-munito');assert.equal(value.usage.inputTokens,12);assert.equal(value.usage.outputTokens,8);assert.equal(value.usage.thoughtTokens,3);assert.equal(value.usage.totalTokens,20);assert.equal(value.usage.cachedInputTokens,5);
});

test('Munito applies low reasoning only to the documented default Qwen model',async()=>{
  for(const model of [DEFAULT_MUNITO_MODEL+'@eu-provider','deepseek-ai/deepseek-v4-flash','custom/model']){
    let body;const client=createMunitoClient({apiKey:secret,fetchImpl:async(url,options)=>{body=JSON.parse(options.body);return json(result(undefined,{model}));}});
    await client.request({...args,model});assert.equal(body.reasoning_effort,model.startsWith(DEFAULT_MUNITO_MODEL)?'low':undefined);
  }
});

test('Munito research uses Tavily snippets, accounts both requests and preserves executed queries',async()=>{
  const calls=[],reservations=[],usages=[];
  const fetchImpl=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return json(url==='https://api.tavily.com/search'?searchResult():result(JSON.stringify(researchData())));};
  const client=createMunitoClient({apiKey:secret,fetchImpl,searchClient:createTavilyClient({apiKey:searchKey,fetchImpl})});
  const value=await client.request({...args,schema:researchSchema,webSearch:true,searchQuery:query,beforeRequest:meta=>{reservations.push(meta);return 'reservation-'+reservations.length;},onUsage:meta=>usages.push(meta)});
  assert.deepEqual(calls.map(call=>call.url),['https://api.tavily.com/search',MUNITO_EU_BASE_URL+'/chat/completions']);assert.equal(calls[0].body.search_depth,'basic');assert.equal(calls[0].body.auto_parameters,false);assert.equal(calls[1].body.tools,undefined);
  const extraction=JSON.parse(calls[1].body.messages[1].content);assert.deepEqual(extraction.originalInput,args.input);assert.deepEqual(extraction.citationUriRegistry.map(source=>source.url),[firstUri,secondUri]);assert.match(extraction.retrievedSnippets[0].snippet,/smaller supervised/);assert.deepEqual(extraction.executedQueries,[query]);
  const outputSchema=calls[1].body.response_format.json_schema.schema;assert.deepEqual(outputSchema.properties.findings.items.properties.sourceUrls.items.enum,[firstUri,secondUri]);assert.equal(Object.hasOwn(outputSchema.properties,'queries'),false);assert.equal(outputSchema.required.includes('queries'),false);assert.ok(researchSchema.properties.queries,'The shared schema must remain unchanged');assert.deepEqual(value.data.queries,[query]);assert.match(calls[1].body.messages[0].content,/Be concise/);
  assert.deepEqual(value.sources.map(source=>source.url),[firstUri,secondUri]);assert.equal(value.usage.totalTokens,20);assert.equal(value.usage.webSearchCalls,1);assert.equal(value.usage.searchCredits,1);
  assert.deepEqual(reservations.map(meta=>meta.webSearch),[false,false]);assert.deepEqual(reservations.map(meta=>meta.kind),['web_search','research_extraction']);assert.equal(reservations[0].estimatedInputTokens,0);assert.equal(reservations[0].maxOutputTokens,0);
  assert.deepEqual(usages.map(meta=>meta.reservationId),['reservation-1','reservation-2']);assert.equal(value.researchProvenance.provider,'tavily');assert.deepEqual(value.researchProvenance.queries,[query]);
});

test('Munito saves search before failed extraction and resumes without another Tavily credit',async()=>{
  let checkpoint=null,searchCalls=0,generationCalls=0,saves=0;
  const fetchImpl=async url=>{if(url==='https://api.tavily.com/search'){searchCalls++;return json(searchResult());}return json(result(++generationCalls===1?'bad-json':JSON.stringify(researchData())));};
  const client=createMunitoClient({apiKey:secret,fetchImpl,searchClient:createTavilyClient({apiKey:searchKey,fetchImpl})});
  const options={...args,schema:researchSchema,webSearch:true,searchQuery:query,searchCheckpoint:{load:async()=>checkpoint,save:async value=>{checkpoint=structuredClone(value);saves++;}}};
  await assert.rejects(client.request(options),error=>error.code==='validation');assert.equal(searchCalls,1);assert.equal(saves,1);assert.equal(checkpoint.version,3);
  const value=await client.request(options);assert.equal(searchCalls,1);assert.equal(generationCalls,2);assert.equal(saves,1);assert.equal(value.sources[0].retrievedAt,checkpoint.sources[0].retrievedAt);
  for(const mutation of [{provider:'munito'},{version:1},{queryHash:'wrong'},{requestedModel:'qwen/another-model'}]){const original=structuredClone(checkpoint);Object.assign(checkpoint,mutation);await assert.rejects(client.request(options),error=>error.code==='model_configuration');checkpoint=original;}
  checkpoint.version=2;checkpoint.inputHash='a'.repeat(64);const legacy=await client.request(options);assert.equal(searchCalls,1);assert.equal(generationCalls,3);assert.equal(saves,1);assert.deepEqual(legacy.data.queries,[query]);
  checkpoint.sources[0].url='http://127.0.0.1/private';await assert.rejects(client.request(options),error=>error.code==='validation');assert.equal(generationCalls,3);
});

test('Munito requires search readiness and refuses invented source URLs',async()=>{
  let calls=0;const noSearch=createMunitoClient({apiKey:secret,fetchImpl:async()=>calls++});
  await assert.rejects(noSearch.request({...args,webSearch:true,searchQuery:query}),error=>error.code==='search_configuration');assert.equal(calls,0);
  for(const invalid of [researchData('https://invented.example/report')]){
    let accounted=0;const fetchImpl=async url=>json(url==='https://api.tavily.com/search'?searchResult():result(JSON.stringify(invalid)));
    const client=createMunitoClient({apiKey:secret,fetchImpl,searchClient:createTavilyClient({apiKey:searchKey,fetchImpl})});
    await assert.rejects(client.request({...args,schema:researchSchema,webSearch:true,searchQuery:query,onUsage:()=>accounted++}),error=>error.code==='validation'&&error.reason==='invalid_citation');assert.equal(accounted,2);
  }
});

test('Munito records executed Tavily queries even when output omits or rewrites that metadata',async()=>{
  for(const metadata of [{},{queries:['A plausible query the model did not execute']},{queries:'Wrong model metadata type'}]){
    let accounted=0;
    const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>json(result(JSON.stringify({...researchData(),...metadata}))),searchClient:createTavilyClient({apiKey:searchKey,fetchImpl:async()=>json(searchResult())})});
    const value=await client.request({...args,schema:researchSchema,webSearch:true,searchQuery:query,onUsage:()=>accounted++});
    assert.deepEqual(value.data.queries,[query]);assert.deepEqual(value.researchProvenance.queries,[query]);assert.equal(accounted,2);
  }
});

test('Munito refusals, truncation, malformed answers and non-EU response regions fail after accounting',async()=>{
  const fixtures=[[result('bad-json'),'validation'],[result('{"answer":"x"}'),'validation'],[result('',{choices:[]}),'incomplete']];
  for(const finish of ['length','tool_calls','content_filter']){const value=result();value.choices[0].finish_reason=finish;fixtures.push([value,finish==='content_filter'?'refusal':'incomplete']);}
  const refusal=result();refusal.choices[0].message.refusal='private details';fixtures.push([refusal,'refusal']);
  const thoughtOnly=result();thoughtOnly.choices[0].message.content=null;fixtures.push([thoughtOnly,'incomplete']);
  for(const [value,code] of fixtures){let accounted=0;const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>json(value)});await assert.rejects(client.request({...args,onUsage:()=>accounted++}),error=>error.code===code);assert.equal(accounted,1);}
  for(const region of ['US','GLOBAL']){let accounted=0;const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>json(result(),{'munito-region':region})});await assert.rejects(client.request({...args,onUsage:()=>accounted++}),error=>error.code==='model_configuration');assert.equal(accounted,1);}
  assert.equal((await createMunitoClient({apiKey:secret,fetchImpl:async()=>json(result(),{'munito-region':'EU_PROVIDER'})}).request(args)).data.answer,'verified');
});

test('Munito exposes safe output failure reasons without provider response content',async()=>{
  const truncated=result();truncated.choices[0].finish_reason='length';
  for(const [value,reason] of [[truncated,'output_limit'],[result('PRIVATE_INVALID_JSON_BODY'),'invalid_json'],[result('{"answer":"x"}'),'invalid_schema']]){
    let accounted=0;const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>json(value)});
    await assert.rejects(client.request({...args,onUsage:()=>accounted++}),error=>error.reason===reason&&!error.message.includes('PRIVATE_INVALID_JSON_BODY')&&!error.message.includes(secret));assert.equal(accounted,1);
  }
});

test('Munito missing or inconsistent usage leaves the conservative reservation unsettled',async()=>{
  for(const metadata of [undefined,{prompt_tokens:12,completion_tokens:8,total_tokens:2},{...usage,completion_tokens_details:{reasoning_tokens:9}},{...usage,prompt_tokens_details:{cached_tokens:13}}]){let reserved=0,settled=0;const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>json(result(undefined,{usage:metadata}))});const value=await client.request({...args,beforeRequest:()=>{reserved++;return 'reservation';},onUsage:()=>settled++});assert.equal(reserved,1);assert.equal(settled,0);assert.equal(value.usage.usageKnown,false);}
});

test('Munito quota, capacity, auth and provider errors never retry or expose error bodies',async()=>{
  for(const [status,code] of [[429,'rate_limit'],[503,'capacity'],[421,'model_configuration'],[404,'model_configuration'],[400,'model_configuration'],[401,'http'],[403,'http'],[500,'http']]){let calls=0,reserved=0;const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>{calls++;return new Response(secret+' private details',{status});}});await assert.rejects(client.request({...args,beforeRequest:()=>reserved++}),error=>error instanceof MunitoRequestError&&error.code===code&&error.status===status&&!error.message.includes(secret)&&!error.message.includes('private details'));assert.equal(calls,1);assert.equal(reserved,1);}
});

test('Munito unsafe configuration and external abort make no request',async()=>{
  let calls=0;const fetchImpl=async()=>calls++;await assert.rejects(createMunitoClient({fetchImpl}).request(args),error=>error.code==='configuration');
  for(const model of [secret,searchKey,'https://attacker.example/model','qwen/model@us'])await assert.rejects(createMunitoClient({apiKey:secret,fetchImpl}).request({...args,model}),error=>error.code==='model_configuration');
  const controller=new AbortController();controller.abort();await assert.rejects(createMunitoClient({apiKey:secret,fetchImpl}).request({...args,signal:controller.signal}),error=>error.name==='AbortError');assert.equal(calls,0);
});

test('Munito propagates budget and usage errors and times out stalled requests',async()=>{
  let calls=0;const budget=new Error('durable request budget');const client=createMunitoClient({apiKey:secret,fetchImpl:async()=>{calls++;return json(result());}});
  await assert.rejects(client.request({...args,beforeRequest:()=>{throw budget;}}),error=>error===budget);assert.equal(calls,0);const accounting=new Error('durable usage accounting');await assert.rejects(client.request({...args,onUsage:()=>{throw accounting;}}),error=>error===accounting);
  const stalled=createMunitoClient({apiKey:secret,timeoutMs:10,fetchImpl:async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});await assert.rejects(stalled.request(args),error=>error.code==='timeout');
});
