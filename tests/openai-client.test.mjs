import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenAIClient,OpenAIRequestError,safeSourceUrl} from '../server/openai-client.mjs';

const schema={type:'object',properties:{answer:{type:'string',minLength:2}},required:['answer'],additionalProperties:false};
const response=(extra={})=>({id:'resp_mock',model:'mock-snapshot',status:'completed',usage:{input_tokens:10,output_tokens:5,total_tokens:15},output:[{type:'message',content:[{type:'output_text',text:'{"answer":"verified"}',annotations:[]}]}],...extra});
const json=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
const args={input:'a business question',schema};

test('Responses client keeps credentials server-side and requires real web calls and attributable URLs',async()=>{
  let request;const reservations=[],usages=[];
  const client=createOpenAIClient({apiKey:'test-secret-not-live',fetchImpl:async(url,options)=>{
    request={url,options,body:JSON.parse(options.body)};
    return json(response({output:[{type:'web_search_call',status:'completed',action:{type:'search',sources:[{url:'https://regulator.example/report',title:'Regulator report'},{url:'http://127.0.0.1/private',title:'Excluded'}]}},{type:'message',content:[{type:'output_text',text:'{"answer":"verified"}',annotations:[{type:'url_citation',url:'https://research.example/study#part',title:'Study'}]}]}]}));
  }});
  const result=await client.request({...args,webSearch:true,beforeRequest:value=>{reservations.push(value);return 'reservation-test-1';},onUsage:value=>usages.push(value)});
  assert.equal(request.url,'https://api.openai.com/v1/responses');
  assert.equal(request.options.redirect,'error');
  assert.equal(request.options.headers.Authorization,'Bearer test-secret-not-live');
  assert.ok(!request.options.body.includes('test-secret-not-live'));
  assert.equal(request.body.store,false);assert.equal(request.body.text.format.strict,true);
  assert.equal(request.body.tool_choice,'required');assert.equal(request.body.tools[0].type,'web_search');
  assert.ok(request.body.include.includes('web_search_call.action.sources'));
  assert.equal(reservations.length,1);assert.equal(usages[0].totalTokens,15);
  assert.equal(usages[0].reservationId,'reservation-test-1');assert.ok(!request.options.body.includes('reservation-test-1'));
  assert.deepEqual(result.sources.map(s=>s.url),['https://regulator.example/report','https://research.example/study']);
  assert.equal(result.model,'mock-snapshot');assert.equal(result.data.answer,'verified');
});

test('missing usage leaves the conservative durable reservation unsettled',async()=>{
  let settled=0,reserved=0;
  const client=createOpenAIClient({apiKey:'not-live',fetchImpl:async()=>json(response({usage:null}))});
  const result=await client.request({...args,beforeRequest:()=>{reserved++;return 'reserved';},onUsage:()=>settled++});
  assert.equal(reserved,1);assert.equal(settled,0);assert.equal(result.usage.usageKnown,false);
});

test('missing credentials cause no network call; unsafe source URLs are rejected',async()=>{
  let calls=0;const client=createOpenAIClient({fetchImpl:async()=>{calls++;}});
  await assert.rejects(client.request(args),e=>e.code==='configuration');assert.equal(calls,0);
  for(const url of ['javascript:alert(1)','https://user:secret@example.com','http://localhost/a','http://192.168.1.1/a','file:///tmp/secret'])assert.equal(safeSourceUrl(url),null);
});

test('refusals, truncation, missing search and invalid structure are not accepted as completed work',async()=>{
  const cases=[
    [response({status:'incomplete'}),'incomplete',false],
    [response({output:[{type:'message',content:[{type:'refusal',refusal:'declined'}]}]}),'refusal',false],
    [response(),'missing_search',true],
    [response({output:[{type:'message',content:[{type:'output_text',text:'{"answer":3}'}]}]}),'validation',false]
  ];
  for(const [fixture,code,webSearch] of cases){
    let accounted=0;const client=createOpenAIClient({apiKey:'not-live',fetchImpl:async()=>json(fixture)});
    await assert.rejects(client.request({...args,webSearch,onUsage:()=>accounted++}),e=>e.code===code);
    assert.equal(accounted,1,'usage is charged even if model content cannot be published');
  }
});

test('retry reservations apply to every attempt and error messages do not disclose provider bodies',async()=>{
  let calls=0,reserved=0;
  const client=createOpenAIClient({apiKey:'not-live',retryDelayMs:0,fetchImpl:async()=>++calls===1?new Response('sensitive upstream details',{status:429}):json(response())});
  await client.request({...args,beforeRequest:()=>reserved++});
  assert.equal(calls,2);assert.equal(reserved,2);
  const rejected=createOpenAIClient({apiKey:'secret-api-key',fetchImpl:async()=>new Response('secret-api-key and internal content',{status:401})});
  await assert.rejects(rejected.request(args),e=>e.status===401&&!e.message.includes('secret-api-key')&&!e.message.includes('internal content'));
});

test('budget callbacks cannot be swallowed or cause an extra request; abort and timeout remain bounded',async()=>{
  let calls=0;const budget=new Error('Budget reached');budget.code='budget';
  const client=createOpenAIClient({apiKey:'not-live',fetchImpl:async()=>{calls++;return json(response());}});
  await assert.rejects(client.request({...args,beforeRequest:()=>{throw budget;}}),e=>e===budget);assert.equal(calls,0);
  await assert.rejects(client.request({...args,onUsage:()=>{throw budget;}}),e=>e===budget);assert.equal(calls,1);
  const abort=new AbortController();abort.abort();await assert.rejects(client.request({...args,signal:abort.signal}),e=>e.name==='AbortError');assert.equal(calls,1);
  const timeout=createOpenAIClient({apiKey:'not-live',timeoutMs:5,fetchImpl:async(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});
  await assert.rejects(timeout.request(args),e=>e instanceof OpenAIRequestError&&e.code==='timeout');
});
test('canonical public source URLs retain their storage bound after Unicode encoding',()=>{
  assert.equal(safeSourceUrl('https://example.com/'+encodeURIComponent('č'.repeat(700))),null);
  assert.equal(safeSourceUrl('https://example.com/'+'č'.repeat(700)),null);
  assert.ok(safeSourceUrl('https://example.com/'+'č'.repeat(600)).length<=4000);
});
