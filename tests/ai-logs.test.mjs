import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createApi} from '../server/api.mjs';
import {AI_LOG_PAYLOAD_BYTES,createAiLogStore,createAiLogSanitizer} from '../server/ai-log-store.mjs';

const secret='opaque-private-configured-key-1234567890';
const project=id=>({id,created:true,params:{name:'Robot factory',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Engineering team',notes:'Bounded pilots',website:'',linkedin:''}});
async function fixture({filename=':memory:',secrets=[secret]}={}){
  const db=openSqliteDatabase(filename);let generations=0;
  const engine={generateStage(){generations++;throw new Error('Log reads cannot generate model work.');}};
  const api=createApi({db,engine}),store=createAiLogStore({db,secrets,now:()=>1000});
  const call=async(path,method='GET',body,owner='owner')=>api.fetch(new Request('https://logs.test'+path,{method,headers:{Origin:'https://logs.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
  async function seed(owner='owner',businessId='project',runId='run'){
    const response=await call('/api/businesses','POST',{record:project(businessId)},owner);assert.equal(response.status,201);
    await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES(?,?,?,?,?,'paused',1000,12000000,1,1)").bind(runId,owner,businessId,'brief','job').run();
    return {ownerId:owner,businessId,runId};
  }
  return {db,store,call,seed,get generations(){return generations;},close:()=>db.close()};
}
const event={event:'request_started',provider:'gemini',model:'gemini-test-model',callId:'call-id',taskKey:'research:3',endpoint:'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',payload:{messages:[{role:'user',content:'Research this industry'}]}};

test('communication events preserve same-millisecond order, filter and paginate without model calls',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();await f.seed('other','project','other-run');
  const ids=[];
  for(const [index,name] of ['request_started','response_received','usage_recorded','response_validated','task_completed'].entries()){
    const result=await f.store.record({...authority,...event,event:name,durationMs:index*10,httpStatus:200,inputTokens:100,outputTokens:50,totalTokens:150,details:{step:index}});assert.equal(result.recorded,true);ids.push(result.id);
  }
  await f.store.record({ownerId:'other',businessId:'project',runId:'other-run',...event});
  const response=await f.call('/api/ai-logs?limit=2');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');let page=await response.json();
  assert.deepEqual(page.logs.map(row=>row.id),ids.slice(-2).reverse());assert.equal(page.logs[0].businessName,'Robot factory');assert.ok(page.logs.every(row=>row.createdAt===1000));assert.ok(page.logs[0].sequence>page.logs[1].sequence);assert.ok(page.nextCursor);assert.equal(Object.hasOwn(page.logs[0],'payload'),false);assert.equal(Object.hasOwn(page.logs[0],'payload_json'),false);
  const all=[...page.logs];
  while(page.nextCursor){page=await (await f.call('/api/ai-logs?limit=2&cursor='+encodeURIComponent(page.nextCursor))).json();all.push(...page.logs);}
  assert.deepEqual(all.map(row=>row.id),ids.toReversed());assert.equal(new Set(all.map(row=>row.id)).size,5);
  page=await (await f.call('/api/ai-logs?businessId=project&runId=run&provider=gemini&callId=call-id&taskKey=research%3A3&event=response_received')).json();assert.equal(page.logs.length,1);assert.equal(page.logs[0].event,'response_received');assert.equal(page.logs[0].durationMs,10);assert.equal(page.logs[0].totalTokens,150);
  const detail=await (await f.call('/api/ai-logs/'+ids[0])).json();assert.deepEqual(detail.log.payload,event.payload);assert.equal(detail.log.provider,'gemini');assert.equal(detail.log.payloadTruncated,false);assert.equal(f.generations,0);
});

test('log APIs require authentication, isolate owners and reject unsafe filters and cursors',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();await f.seed('other','project','other-run');
  const saved=await f.store.record({...authority,...event});
  for(const path of ['/api/ai-logs','/api/ai-logs/'+saved.id])assert.equal((await f.call(path,'GET',undefined,'')).status,401);
  assert.equal((await f.call('/api/ai-logs/'+saved.id,'GET',undefined,'other')).status,404);
  assert.deepEqual((await (await f.call('/api/ai-logs','GET',undefined,'other')).json()).logs,[]);
  for(const query of ['ownerId=other','limit=0','limit=101','limit=1.5','limit=01','provider=unknown','provider=gemini&provider=openai','event=%3Cscript%3E','businessId=../private','taskKey=%3Cscript%3E','cursor=not-a-cursor','cursor=1000~9007199254740992','callId=invalid/path'])assert.equal((await f.call('/api/ai-logs?'+query)).status,400,query);
  assert.equal((await f.call('/api/ai-logs?businessId=missing')).status,404);
  assert.equal((await f.call('/api/ai-logs?runId=other-run')).status,404);
  assert.equal((await f.call('/api/ai-logs/not-there')).status,404);
  assert.equal((await f.call('/api/ai-logs/%E0%A4%A')).status,400);
  assert.equal((await f.call('/api/ai-logs/'+saved.id,'POST',{})).status,404);assert.equal(f.generations,0);
});

test('known keys, credential fields, bearer headers and URL query credentials are redacted before storage',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();
  const unknown='unknown-value-for-sensitive-fields';
  const payload={prompt:`Business input contains ${secret}`,headers:{Authorization:'Bearer unknown-bearer-123456','x-goog-api-key':unknown,'x-api-token':unknown,Cookie:unknown,'Set-Cookie':unknown},apiKey:unknown,api_key:unknown,OPENAI_API_KEY:unknown,password:unknown,client_secret:unknown,access_token:unknown,refreshToken:unknown,token:unknown,credential:unknown,credentials:unknown,nested:{jobToken:unknown,lease_token:unknown,csrfToken:unknown,session_token:unknown},usage:{inputTokens:100,outputTokens:50,totalTokens:150,tokenCount:150,tokens:150},raw:JSON.stringify({api_key:unknown,password:unknown}),query:'https://example.com/?key='+unknown+'&api_key='+unknown+'&token='+unknown+'&safe=retained'};
  const result=await f.store.record({...authority,...event,model:'model-'+secret,endpoint:'https://example.com/?api_key='+unknown,details:{error:`Provider accidentally echoed ${secret}`,authorization:unknown},payload});
  const raw=await f.db.prepare('SELECT * FROM ai_communication_logs WHERE id=?').bind(result.id).first(),encoded=JSON.stringify(raw);assert.equal(encoded.includes(secret),false);assert.equal(encoded.includes(unknown),false);assert.equal(encoded.includes('unknown-bearer'),false);
  const detail=(await (await f.call('/api/ai-logs/'+result.id)).json()).log;
  assert.deepEqual(detail.payload.usage,{inputTokens:100,outputTokens:50,totalTokens:150,tokenCount:150,tokens:150});assert.match(detail.payload.prompt,/\[REDACTED\]/);assert.match(detail.payload.query,/safe=retained/);assert.equal(detail.payload.apiKey,'[REDACTED]');
  const sanitize=createAiLogSanitizer();
  assert.deepEqual(JSON.parse(sanitize.encode({token:123456,accessToken:123456,csrf_token:123456,tokens:150,totalTokens:150}).json),{token:'[REDACTED]',accessToken:'[REDACTED]',csrf_token:'[REDACTED]',tokens:150,totalTokens:150});
  for(const value of ['sk-synthetic_12345678901234','AIzaSynthetic_12345678901234','AQ.synthetic_12345678901234','tvly-synthetic_12345678901234','munitoai_synthetic_12345678901234'])assert.equal(sanitize.encode({text:'prefix '+value+' suffix'}).json.includes(value),false);
});

test('large unicode payloads stay valid, bounded JSON with an explicit truncation flag',async t=>{
  const f=await fixture();t.after(()=>f.close());const authority=await f.seed();
  const saved=await f.store.record({...authority,...event,payload:{text:secret+' '+('漢😀"\n\\'.repeat(120000)),apiKey:secret},details:{step:'response_received'}});
  const row=await f.db.prepare('SELECT payload_json,payload_truncated FROM ai_communication_logs WHERE id=?').bind(saved.id).first();assert.ok(Buffer.byteLength(row.payload_json)<=AI_LOG_PAYLOAD_BYTES);assert.equal(row.payload_truncated,1);assert.doesNotThrow(()=>JSON.parse(row.payload_json));assert.equal(row.payload_json.includes(secret),false);
  const detail=(await (await f.call('/api/ai-logs/'+saved.id)).json()).log;assert.equal(detail.payloadTruncated,true);assert.equal(typeof detail.payload,'object');
  const circular={};circular.self=circular;assert.match(createAiLogSanitizer().encode(circular).json,/CIRCULAR/);
});

test('logs survive restart, cascade with deleted projects, and late events cannot resurrect deleted runs',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'businessengine-ai-logs-')),filename=join(directory,'logs.sqlite');let f=await fixture({filename});t.after(async()=>{f.close();await rm(directory,{recursive:true,force:true});});
  const authority=await f.seed(),saved=await f.store.record({...authority,...event});
  assert.deepEqual(await f.store.record({...authority,...event,ownerId:'other'}),{id:null,recorded:false});
  assert.deepEqual(await f.store.record({...authority,...event,businessId:'different-project'}),{id:null,recorded:false});
  f.close();f=await fixture({filename});assert.equal((await f.call('/api/ai-logs/'+saved.id)).status,200);
  const response=await f.call('/api/businesses/project','DELETE',{expectedRevision:1});assert.equal(response.status,200);assert.equal((await f.db.prepare('SELECT count(*) AS n FROM ai_communication_logs').first()).n,0);
  assert.deepEqual(await f.store.record({...authority,...event}),{id:null,recorded:false});
  assert.equal((await f.call('/api/ai-logs/'+saved.id)).status,404);
});

test('invalid log metadata and database failures expose no raw exception or secret',async()=>{
  const store=createAiLogStore({db:{prepare(){throw new Error(secret);}},secrets:[secret]});
  for(const input of [{ownerId:'owner',businessId:'project',runId:'run',...event},{ownerId:'owner',businessId:'project',runId:'run',...event,provider:secret}])await assert.rejects(store.record(input),error=>error.code==='communication_log'&&!error.message.includes(secret));
});
