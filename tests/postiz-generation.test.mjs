import test from 'node:test';
import assert from 'node:assert/strict';
import {createPostizClient} from '../server/postiz-client.mjs';
const key='private-postiz-generation-key';
function mock({sse=false,error,invalid=false}={}){const calls=[];return {calls,async fetch(url,options){calls.push({url,options,body:options.body?JSON.parse(options.body):null});assert.equal(options.redirect,'error');assert.ok(!url.includes(key));
 if(options.method==='DELETE')return new Response(null,{status:204});const body=JSON.parse(options.body);
 if(url.endsWith('/generate-video')){assert.equal(options.headers.Authorization,key);return Response.json([{id:'video-1',path:invalid?'http://127.0.0.1/video.mp4':'https://cdn.example.org/generated.mp4'}]);}
 assert.equal(options.headers.Authorization,'Bearer '+key);assert.match(options.headers.Accept,/text\/event-stream/);
 if(body.method==='notifications/initialized')return new Response(null,{status:202});
 const result=body.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}}}:body.method==='tools/list'?{tools:[{name:'generateImageTool',inputSchema:{type:'object',properties:{prompt:{type:'string'}}}}]}:error?{isError:true,content:[{type:'text',text:JSON.stringify({error:'PRIVATE_PROVIDER_BODY '+key})}]}:{content:[{type:'text',text:JSON.stringify({id:'image-1',path:invalid?'https://127.0.0.1/private.png':'https://cdn.example.org/generated.png'})}]};
 const value={jsonrpc:'2.0',id:body.id,result};
 return sse?new Response('event: message\r\ndata: '+JSON.stringify({jsonrpc:'2.0',method:'notifications/progress'})+'\r\n\r\nevent: message\r\ndata: '+JSON.stringify(value)+'\r\n\r\n',{headers:{'Content-Type':'text/event-stream','Mcp-Session-Id':'safe-test-session'}}):Response.json(value,{headers:{'Mcp-Session-Id':'safe-test-session'}});
}};}
for(const sse of [false,true])test('Postiz image generation uses documented MCP with header authentication and '+(sse?'SSE':'JSON')+' results',async()=>{
 const m=mock({sse}),client=createPostizClient({fetchImpl:m.fetch});const result=await client.generateImage(key,{prompt:'Show a clearly labelled robotics demonstration.'});assert.deepEqual(result,{id:'image-1',url:'https://cdn.example.org/generated.png'});
 assert.equal(m.calls.filter(c=>c.body?.method==='tools/call').length,1);assert.deepEqual(m.calls.find(c=>c.body?.method==='tools/call').body.params,{name:'generateImageTool',arguments:{prompt:'Show a clearly labelled robotics demonstration.'}});assert.equal(m.calls.at(-1).options.method,'DELETE');assert.ok(m.calls.every(c=>c.url==='https://mcp.postiz.com/mcp'));assert.ok(m.calls.slice(1).every(c=>c.options.headers['Mcp-Session-Id']==='safe-test-session'));
});
test('video generation calls only Postiz REST once with the selected Veo3 orientation',async()=>{
 const m=mock(),client=createPostizClient({fetchImpl:m.fetch});assert.deepEqual(await client.generateVideo(key,{prompt:'An industrial inspection pilot.',orientation:'horizontal'}),{id:'video-1',url:'https://cdn.example.org/generated.mp4'});assert.equal(m.calls.length,1);assert.deepEqual(m.calls[0].body,{type:'veo3',output:'horizontal',customParams:{prompt:'An industrial inspection pilot.',images:[]}});
});
test('generation errors and invalid media never reveal provider bodies, keys or trigger automatic retries',async()=>{
 const m=mock({error:true}),client=createPostizClient({fetchImpl:m.fetch});await assert.rejects(client.generateImage(key,{prompt:'Describe the image.'}),e=>e.confirmed===true&&!e.message.includes(key)&&!e.message.includes('PRIVATE_PROVIDER_BODY'));assert.equal(m.calls.filter(c=>c.body?.method==='tools/call').length,1);
 for(const kind of ['Image','Video']){const invalid=mock({invalid:true});await assert.rejects(createPostizClient({fetchImpl:invalid.fetch})['generate'+kind](key,{prompt:'Generate a pilot.',orientation:'vertical'}),/unrecognized media/);}
 let count=0;await assert.rejects(createPostizClient({fetchImpl:async()=>{count++;throw Error('PRIVATE '+key);}}).generateVideo(key,{prompt:'Generate a pilot.',orientation:'vertical'}),e=>!e.message.includes(key)&&!e.confirmed);assert.equal(count,1);
 for(const status of [401,402,406,429,500]){let calls=0;await assert.rejects(createPostizClient({fetchImpl:async()=>{calls++;return new Response('PRIVATE '+key,{status});}}).generateVideo(key,{prompt:'Generate a pilot.',orientation:'vertical'}),e=>e.httpStatus===status&&!e.message.includes(key));assert.equal(calls,1);}
});
test('self-hosted generation uses its configured MCP origin and never sends its key to Postiz Cloud',async()=>{
 const m=mock(),client=createPostizClient({baseUrl:'https://owned.example/api/public/v1',fetchImpl:m.fetch});await client.generateImage(key,{prompt:'Generate a pilot image.'});assert.ok(m.calls.every(c=>c.url==='https://owned.example/mcp'));
 assert.throws(()=>createPostizClient({mcpUrl:'https://user:password@foreign.example/mcp'}),/operator-controlled/);
});

test('the final pre-generation guard can stop paid MCP and REST generation after authorization changes',async()=>{
 for(const kind of ['Image','Video']){const m=mock(),client=createPostizClient({fetchImpl:m.fetch});await assert.rejects(client['generate'+kind](key,{prompt:'Generate a pilot.',orientation:'vertical'},undefined,async()=>{throw new DOMException('Project archived.','AbortError');}),{name:'AbortError'});assert.equal(m.calls.filter(c=>c.body?.method==='tools/call'||c.url.endsWith('/generate-video')).length,0);}
});
