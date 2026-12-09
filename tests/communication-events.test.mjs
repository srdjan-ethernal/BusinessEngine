import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpenAIClient} from '../server/openai-client.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';
import {createMunitoClient,DEFAULT_MUNITO_MODEL} from '../server/munito-client.mjs';
import {createTavilyClient} from '../server/tavily-client.mjs';

const schema={type:'object',properties:{answer:{type:'string',minLength:2}},required:['answer'],additionalProperties:false};
const input=[{role:'system',content:'Return the requested JSON.'},{role:'user',content:'Explain this business opportunity.'}];
const secret='synthetic_only_private_key_0123456789',query='Robotics Europe customer demand 2026';
const fixtures={
  openai:{create:createOpenAIClient,body:()=>({id:'response-openai',model:'gpt-6.1-terra',status:'completed',usage:{input_tokens:10,output_tokens:5,total_tokens:15},output:[{type:'message',content:[{type:'output_text',text:'{"answer":"verified"}'}]}]})},
  gemini:{create:createGeminiClient,body:()=>({responseId:'response-gemini',modelVersion:'gemini-3.5-flash-lite',usageMetadata:{promptTokenCount:10,candidatesTokenCount:5,totalTokenCount:15},candidates:[{finishReason:'STOP',content:{parts:[{text:'{"answer":"verified"}'}]}}]})},
  munito:{create:createMunitoClient,body:()=>({id:'response-munito',model:DEFAULT_MUNITO_MODEL,usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15},choices:[{finish_reason:'stop',message:{content:'{"answer":"verified"}'}}]})},
  tavily:{create:createTavilyClient,body:()=>({request_id:'search-response',query,results:[{url:'https://public.example/research',title:'Public evidence',content:'Manufacturers need measurable automation pilots.'}]})}
};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const execute=(provider,client,options={})=>provider==='tavily'?client.search({query,...options}):client.request({input,schema,maxOutputTokens:4000,kind:'research',...options});

test('all providers record correlated request, complete raw response, accounted usage and validation without auth headers',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    const events=[],settled=[];let sent;
    const client=fixture.create({apiKey:secret,maxAttempts:1,fetchImpl:async(url,options)=>{sent={url,body:JSON.parse(options.body)};return json(fixture.body());}});
    const result=await execute(provider,client,{beforeRequest:()=>provider+'-reservation',onUsage:usage=>settled.push(usage),onEvent:event=>events.push(event)});
    assert.deepEqual(events.map(event=>event.event),['request_started','response_received','usage_recorded','response_validated']);
    assert.equal(new Set(events.map(event=>event.callId)).size,1);assert.ok(events[0].callId.length>20);
    assert.ok(events.every(event=>event.provider===provider&&event.reservationId===provider+'-reservation'&&event.endpoint===sent.url&&event.durationMs>=0&&event.createdAt>0&&event.details.attempt===1));
    assert.deepEqual(events[0].payload,sent.body);assert.deepEqual(events[1].payload,fixture.body());assert.equal(events[1].httpStatus,200);assert.equal(events[2].totalTokens,provider==='tavily'?0:15);assert.equal(settled.length,1);
    assert.equal(JSON.stringify(events).includes(secret),false);assert.equal(JSON.stringify(events).includes('Authorization'),false);assert.equal(JSON.stringify(events).includes('x-goog-api-key'),false);assert.equal(result.communicationLogFailed,undefined);
  }
});

test('upstream HTTP errors preserve their full diagnostic body but expose only safe client exceptions',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    const events=[];
    const body={error:{code:'EXAMPLE_SCHEMA_ERROR',message:'The requested output schema has an unsupported field.'}};
    const client=fixture.create({apiKey:secret,maxAttempts:1,fetchImpl:async()=>json(body,400)});
    await assert.rejects(execute(provider,client,{onEvent:event=>events.push(event)}),error=>!error.message.includes('EXAMPLE_SCHEMA_ERROR'));
    assert.deepEqual(events.map(event=>event.event),['request_started','response_received','request_failed']);
    assert.deepEqual(events[1].payload,body);assert.equal(events[2].httpStatus,400);assert.equal(events[2].callId,events[0].callId);
  }
});

test('malformed raw response JSON is logged once before validation fails',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    const events=[];let accounted=0;
    const client=fixture.create({apiKey:secret,maxAttempts:1,fetchImpl:async()=>new Response('{ malformed provider JSON')});
    await assert.rejects(execute(provider,client,{onEvent:event=>events.push(event),onUsage:()=>accounted++}),error=>error.code==='invalid_response');
    assert.deepEqual(events.map(event=>event.event),['request_started','response_received','request_failed']);assert.equal(events[1].payload,'{ malformed provider JSON');assert.equal(events[1].details.invalidJson,true);assert.equal(accounted,0);
  }
});

test('model response validation failures still settle usage and log the failed validation',async()=>{
  for(const provider of ['openai','gemini','munito']){
    const fixture=fixtures[provider],events=[];let accounted=0;
    const body=fixture.body();
    if(provider==='openai')body.output[0].content[0].text='{"answer":""}';
    if(provider==='gemini')body.candidates[0].content.parts[0].text='{"answer":""}';
    if(provider==='munito')body.choices[0].message.content='{"answer":""}';
    const client=fixture.create({apiKey:secret,maxAttempts:1,fetchImpl:async()=>json(body)});
    await assert.rejects(execute(provider,client,{onUsage:()=>accounted++,onEvent:event=>events.push(event)}),error=>error.code==='validation');
    assert.deepEqual(events.map(event=>event.event),['request_started','response_received','usage_recorded','request_failed']);assert.equal(accounted,1);assert.equal(events[2].totalTokens,15);assert.equal(events[3].details.errorCode,'validation');
  }
});

test('unavailable request logging stops every provider before an external call and cannot enter retry logic',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    let calls=0;
    const client=fixture.create({apiKey:secret,maxAttempts:3,retryDelayMs:1,fetchImpl:async()=>{calls++;return json(fixture.body());}});
    await assert.rejects(execute(provider,client,{onEvent:()=>{throw new TypeError('Storage unavailable');}}),error=>error.code==='communication_log');
    assert.equal(calls,0);
  }
});

test('post-response logging failure does not retry or skip usage: valid results carry a deferred flag for durable checkpointing',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    let calls=0,accounted=0;const events=[];
    const client=fixture.create({apiKey:secret,maxAttempts:3,retryDelayMs:1,fetchImpl:async()=>{calls++;return json(fixture.body());}});
    const value=await execute(provider,client,{onUsage:()=>accounted++,onEvent:event=>{events.push(event);if(event.event==='response_received')throw new TypeError('Storage unavailable');}});
    assert.equal(value.communicationLogFailed,true);assert.equal(calls,1);assert.equal(accounted,1);assert.deepEqual(events.map(event=>event.event),['request_started','response_received','usage_recorded','response_validated']);
  }
});

test('OpenAI retries keep distinct call IDs, reservations and raw error responses',async()=>{
  let calls=0,reservations=0;const events=[];
  const client=createOpenAIClient({apiKey:secret,maxAttempts:2,retryDelayMs:1,fetchImpl:async()=>++calls===1?json({error:{message:'Temporary overload'}},429):json(fixtures.openai.body())});
  await execute('openai',client,{beforeRequest:()=>String(++reservations),onEvent:event=>events.push(event)});
  const starts=events.filter(event=>event.event==='request_started');assert.equal(starts.length,2);assert.notEqual(starts[0].callId,starts[1].callId);assert.deepEqual(starts.map(event=>event.reservationId),['1','2']);assert.deepEqual(starts.map(event=>event.details.attempt),[1,2]);
  assert.equal(events.find(event=>event.event==='request_failed').details.retryPlanned,true);assert.equal(events.find(event=>event.event==='response_received').payload.error.message,'Temporary overload');
});

test('failed Tavily response logging saves the paid search before pausing extraction, and a resume reuses it',async()=>{
  for(const provider of ['gemini','munito']){
    const fixture=fixtures[provider],events=[];let searches=0,models=0,checkpoint,fail=true;
    const fetchImpl=async(url)=>{
      if(url==='https://api.tavily.com/search'){searches++;return json(fixtures.tavily.body());}
      models++;const body=fixture.body(),data=JSON.stringify({findings:[{claim:'A public source describes an automation need.',sourceUrls:['https://public.example/research']} ]});
      if(provider==='gemini')body.candidates[0].content.parts[0].text=data;else body.choices[0].message.content=data;
      return json(body);
    };
    const researchSchema={type:'object',properties:{findings:{type:'array',items:{type:'object',properties:{claim:{type:'string'},sourceUrls:{type:'array',items:{type:'string'}}},required:['claim','sourceUrls'],additionalProperties:false}},queries:{type:'array',items:{type:'string'}}},required:['findings','queries'],additionalProperties:false};
    const client=fixture.create({apiKey:secret,fetchImpl,searchClient:createTavilyClient({apiKey:secret,fetchImpl})});
    const options={schema:researchSchema,webSearch:true,searchQuery:query,searchCheckpoint:{load:()=>checkpoint,save:value=>{checkpoint=structuredClone(value);}},onEvent:event=>{events.push(event);if(fail&&event.provider==='tavily'&&event.event==='response_received')throw new Error('Storage failure');}};
    await assert.rejects(execute(provider,client,options),error=>error.code==='communication_log');assert.ok(checkpoint);assert.equal(checkpoint.communicationLogFailed,undefined);assert.equal(searches,1);assert.equal(models,0);
    fail=false;const value=await execute(provider,client,options);assert.equal(searches,1);assert.equal(models,1);assert.equal(value.data.findings.length,1);assert.ok(events.some(event=>event.event==='search_checkpoint_saved'));assert.ok(events.some(event=>event.event==='search_checkpoint_reused'));
  }
});

test('oversized raw responses are represented without unsafe partial secret fragments',async()=>{
  for(const status of [200,500]){
    const events=[],body='x'.repeat(8*1024*1024)+secret;
    const client=createGeminiClient({apiKey:secret,fetchImpl:async()=>new Response(body,{status})});
    await assert.rejects(execute('gemini',client,{onEvent:event=>events.push(event)}));
    const response=events.find(event=>event.event==='response_received');assert.equal(response.details.truncated,true);assert.deepEqual(response.payload,{omitted:true,reason:'response_size_limit'});assert.equal(JSON.stringify(events).includes(secret),false);
  }
});

test('usage-accounting failures remain primary when a secondary log write also fails',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    let calls=0;const ledgerError=new Error('Ledger unavailable');
    const client=fixture.create({apiKey:secret,maxAttempts:3,retryDelayMs:1,fetchImpl:async()=>{calls++;return json(fixture.body());}});
    await assert.rejects(execute(provider,client,{onUsage:()=>{throw ledgerError;},onEvent:event=>{if(event.event==='request_failed')throw new Error('Log unavailable');}}),error=>error===ledgerError);assert.equal(calls,1);
  }
});

test('unknown usage is logged as unknown rather than zero and retains its conservative reservation',async()=>{
  for(const provider of ['openai','gemini','munito']){
    const fixture=fixtures[provider],body=fixture.body(),events=[];let settled=0;
    if(provider==='gemini')delete body.usageMetadata;else delete body.usage;
    const client=fixture.create({apiKey:secret,fetchImpl:async()=>json(body)});
    await execute(provider,client,{onUsage:()=>settled++,onEvent:event=>events.push(event)});
    const usage=events.find(event=>event.event==='usage_recorded');assert.equal(usage.details.usageKnown,false);assert.equal(usage.totalTokens,null);assert.equal(settled,0);
  }
});

test('cancelling during request preparation leaves a correlated cancelled event without contacting the service',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    const events=[],controller=new AbortController();let calls=0;
    const client=fixture.create({apiKey:secret,fetchImpl:async()=>{calls++;return json(fixture.body());}});
    await assert.rejects(execute(provider,client,{signal:controller.signal,onEvent:event=>{events.push(event);if(event.event==='request_started')controller.abort();}}),error=>error.name==='AbortError');
    assert.equal(calls,0);assert.deepEqual(events.map(event=>event.event),['request_started','request_failed']);assert.equal(events[1].details.errorCode,'aborted');assert.equal(events[1].callId,events[0].callId);
  }
});

test('a silently unrecorded required event prevents every provider from contacting the service',async()=>{
  for(const [provider,fixture] of Object.entries(fixtures)){
    let calls=0;const client=fixture.create({apiKey:secret,fetchImpl:async()=>{calls++;return json(fixture.body());}});
    await assert.rejects(execute(provider,client,{onEvent:()=>({recorded:false})}),error=>error.code==='communication_log');assert.equal(calls,0);
  }
});
