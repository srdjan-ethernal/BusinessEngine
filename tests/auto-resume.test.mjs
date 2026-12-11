import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {startServer} from '../server/local.mjs';
import {agentDefinitions} from '../server/engine.mjs';

const TWENTY_MINUTES=20*60*1000,origin='https://auto-resume.test';
const env={BUSINESS_ENGINE_PMF_PROVIDER:'openai',OPENAI_API_KEY:'synthetic-test-only-never-live'};
const record=id=>({id,created:true,activeStep:1,params:{name:'Repair service '+id,industry:'Industrial repair services',capital:100000,roi:18,region:'Europe',advantages:'An experienced delivery team',linkedin:'',website:'',notes:'A bounded customer pilot'}});
const output=()=>({stage:1,provider:'openai',ideas:[{id:1,name:'Source-grounded service pilot',score:80}],selectedIds:[1],evaluations:{1:[{id:'technical',score:80,reasoning:'Saved specialist assessment'}]}});
const simulation={agentDefinitions,generateStage:()=>({...output(),provider:'simulation'})};
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const quota=()=>Object.assign(new Error('Synthetic provider details must remain private'),{code:'rate_limit'});
async function settled(ctx){const reservationId=await ctx.reserveRequest({estimatedInputTokens:100,maxOutputTokens:100});await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80});}
function fixture({db:sharedDb,clock={value:Date.UTC(2026,11,9,0)},pmf,settings=env,client={ready:true}}={}){
  const db=sharedDb||openSqliteDatabase(':memory:');let calls=0,closed=false;
  const runtime=createRuntimeEngine({db,env:settings,documentVersion:0,simulation,client,now:()=>clock.value,heartbeatMs:100000,livePmf:{async run(...args){calls++;return pmf?pmf(...args):output();}}});
  const api=createApi({db,engine:runtime,now:()=>clock.value,durations:[10,10,10,10]});
  return {db,runtime,api,clock,get calls(){return calls;},advance:ms=>clock.value+=ms,
    async close(){if(closed)return;closed=true;await runtime.close();await api.drainBackground?.();if(!sharedDb)db.close();},
    async call(path,method='GET',body,owner='owner'){
      const response=await api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
      return {status:response.status,body:await response.json()};
    },
    async create(id='retry-business',owner='owner'){const result=await this.call('/api/businesses','POST',{record:record(id)},owner);assert.equal(result.status,201);return result.body.business;},
    async start(id='retry-business',owner='owner'){const result=await this.call(`/api/businesses/${id}/stages/1/start`,'POST',{},owner);assert.equal(result.status,200,JSON.stringify(result.body));return result.body.business;},
    async project(id='retry-business',owner='owner'){return (await this.call('/api/workspace','GET',undefined,owner)).body.businesses.find(project=>project.id===id);},
    job(id='retry-business',owner='owner'){return db.prepare('SELECT * FROM jobs WHERE owner_id=? AND business_id=? AND stage=1').bind(owner,id).first();},
    run(id='retry-business',owner='owner'){return db.prepare("SELECT * FROM pmf_runs WHERE owner_id=? AND business_id=? AND status!='superseded'").bind(owner,id).first();}
  };
}
async function paused(f,id='retry-business',owner='owner'){await f.create(id,owner);await f.start(id,owner);await f.api.processDue();const project=await f.project(id,owner);assert.equal(project.phases[0].status,'paused');return project;}
async function within(promise,ms=2000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Background dispatch did not finish promptly')),ms);})]);}finally{clearTimeout(timer);}}

test('failed real research retries at the 20-minute boundary and reuses its run, paid checkpoint and ledger',async t=>{
  let invocation=0;
  const f=fixture({pmf:async(_,ctx)=>{invocation++;if(!await ctx.load('plans:0')){await settled(ctx);await ctx.save('plans:0',{saved:true});}if(invocation===1)throw quota();return output();}});t.after(()=>f.close());
  const project=await paused(f),run=await f.run(),failedJob=await f.job();
  assert.equal(project.phases[0].autoResume.enabled,true);assert.equal(project.phases[0].autoResume.intervalMs,TWENTY_MINUTES);assert.equal(project.phases[0].autoResume.nextAttemptAt,f.clock.value+TWENTY_MINUTES);
  f.advance(TWENTY_MINUTES-1);assert.equal((await f.api.processDue()).completed,0);assert.equal(f.calls,1);
  f.advance(1);
  await f.call('/api/workspace');await f.call('/api/businesses/retry-business/evaluations/1/1');await f.call('/api/businesses/retry-business/plans/1/report');
  assert.deepEqual(await f.job(),failedJob,'HTTP reads must not claim an overdue paid attempt or move its schedule');assert.equal(f.calls,1);
  assert.equal((await f.api.processDue()).completed,1);assert.equal(f.calls,2);const finished=await f.project(),retained=await f.run();
  assert.equal(retained.id,run.id);assert.equal(retained.requests,1);assert.equal(retained.tokens,80);assert.equal(retained.reserved_tokens,0);assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_runs').first()).count,1);
  assert.equal(finished.phases[0].status,'complete');assert.equal(finished.phases[0].autoResume.enabled,false);assert.equal(finished.phases[0].autoResume.nextAttemptAt,null);
  f.advance(TWENTY_MINUTES*3);await f.api.processDue();assert.equal(f.calls,2,'Completed research has no further scheduled attempts');
});

test('each failed retry waits another full 20 minutes without a tight loop',async t=>{
  let invocation=0;const f=fixture({pmf:async()=>{if(++invocation<3)throw quota();return output();}});t.after(()=>f.close());await paused(f);
  f.advance(TWENTY_MINUTES);await f.api.processDue();assert.equal(f.calls,2);assert.equal((await f.project()).phases[0].autoResume.nextAttemptAt,f.clock.value+TWENTY_MINUTES);
  await f.api.processDue();f.advance(TWENTY_MINUTES-1);await f.api.processDue();assert.equal(f.calls,2);
  f.advance(1);assert.equal((await f.api.processDue()).completed,1);assert.equal(f.calls,3);
});

test('manual pause cancels retries while already paused and manual Resume still continues immediately',async t=>{
  let invocation=0;const f=fixture({pmf:async()=>{if(++invocation===1)throw quota();return output();}});t.after(()=>f.close());
  const project=await paused(f),result=await f.call('/api/businesses/retry-business/stages/1/pause','POST',{expectedRevision:project.revision});assert.equal(result.status,200);
  assert.equal(result.body.business.phases[0].autoResume.enabled,false);assert.equal(result.body.business.phases[0].autoResume.nextAttemptAt,null);assert.equal((await f.job()).last_error,null);
  f.advance(TWENTY_MINUTES*4);await f.api.processDue();assert.equal(f.calls,1);await f.start();assert.equal((await f.api.processDue()).completed,1);assert.equal(f.calls,2);
});

test('manual pause during running work fences late writes and does not schedule a retry',async t=>{
  const entered=deferred(),release=deferred();const f=fixture({pmf:async(_,ctx)=>{entered.resolve();await release.promise;await ctx.save('late',{mustNotPersist:true});return output();}});t.after(()=>{release.resolve();return f.close();});
  await f.create();await f.start();const processing=f.api.processDue();await entered.promise;
  assert.equal((await f.call('/api/businesses/retry-business/stages/1/pause','POST',{})).status,200);release.resolve();await processing;
  assert.equal((await f.project()).phases[0].autoResume.enabled,false);assert.equal(await f.db.prepare("SELECT task_key FROM pmf_checkpoints WHERE task_key='late'").first(),null);
  f.advance(TWENTY_MINUTES*2);await f.api.processDue();assert.equal(f.calls,1);
});

test('automatic Resume never resets a request budget and a later raised limit resumes the same work',async t=>{
  const db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,9,0)};t.after(()=>db.close());
  const pmf=async(_,ctx)=>{for(const key of ['plans:0','plans:1'])if(!await ctx.load(key)){await settled(ctx);await ctx.save(key,{saved:true});}return output();};
  let f=fixture({db,clock,pmf,settings:{...env,OPENAI_PMF_MAX_REQUESTS:'1'}});t.after(()=>f.close());await paused(f);const run=await f.run();assert.equal(run.requests,1);
  f.advance(TWENTY_MINUTES);await f.api.processDue();assert.equal(f.calls,2);assert.equal((await f.project()).phases[0].status,'paused');assert.equal((await f.run()).requests,1);assert.equal((await f.run()).request_limit,1);assert.equal((await f.run()).tokens,80);
  await f.close();f=fixture({db,clock,pmf,settings:{...env,OPENAI_PMF_MAX_REQUESTS:'2'}});f.advance(TWENTY_MINUTES);assert.equal((await f.api.processDue()).completed,1);
  const retained=await f.run();assert.equal(retained.id,run.id);assert.equal(retained.requests,2);assert.equal(retained.tokens,160);assert.equal((await f.project()).phases[0].status,'complete');
});

test('persisted overdue failure resumes once after a server/database restart without browser activity',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-auto-resume-')),filename=join(folder,'workspace.sqlite'),clock={value:Date.UTC(2026,11,9,0)};let db=openSqliteDatabase(filename),f=fixture({db,clock,pmf:async(_,ctx)=>{await ctx.save('saved-unit',{retained:true});throw quota();}});
  t.after(async()=>{await f.close();db.close();await rm(filename,{force:true});await rmdir(folder);});await paused(f);const run=await f.run();await f.close();db.close();
  clock.value+=TWENTY_MINUTES*5;db=openSqliteDatabase(filename);f=fixture({db,clock,pmf:async(_,ctx)=>{assert.equal((await ctx.load('saved-unit')).retained,true);return output();}});
  await f.call('/api/workspace');assert.equal(f.calls,0);assert.equal((await f.api.processDue()).completed,1);await f.api.processDue();assert.equal(f.calls,1);assert.equal((await f.run()).id,run.id);
});

test('a readiness failure moves the next attempt forward without running or resetting saved research',async t=>{
  const db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,9,0)};let f=fixture({db,clock,pmf:async(_,ctx)=>{await ctx.save('saved-unit',{retained:true});throw quota();}});
  t.after(async()=>{await f.close();db.close();});await paused(f);const run=await f.run();await f.close();
  f=fixture({db,clock,client:{ready:false}});f.advance(TWENTY_MINUTES);await f.api.processDue();assert.equal(f.calls,0);assert.equal((await f.project()).phases[0].status,'paused');assert.equal((await f.project()).phases[0].autoResume.nextAttemptAt,clock.value+TWENTY_MINUTES);
  const job=await f.job();await f.api.processDue();await f.call('/api/workspace');assert.deepEqual(await f.job(),job,'An unavailable key must not cause one attempt per server tick');assert.equal((await f.run()).id,run.id);assert.equal((await f.run()).requests,0);await f.close();
  f=fixture({db,clock,pmf:async(_,ctx)=>{assert.equal((await ctx.load('saved-unit')).retained,true);return output();}});f.advance(TWENTY_MINUTES);assert.equal((await f.api.processDue()).completed,1);assert.equal((await f.run()).id,run.id);
});

test('a changed provider never automatically restarts or relabels the saved research run',async t=>{
  const db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,9,0)};let f=fixture({db,clock,pmf:async()=>{throw quota();}});
  t.after(async()=>{await f.close();db.close();});await paused(f);const run=await f.run();await f.close();
  f=fixture({db,clock,settings:{BUSINESS_ENGINE_PMF_PROVIDER:'gemini',GEMINI_API_KEY:'synthetic-gemini-key-never-live',TAVILY_API_KEY:'tvly-synthetic-test-key-never-live'}});f.advance(TWENTY_MINUTES);await f.api.processDue();
  assert.equal(f.calls,0);assert.equal((await f.project()).phases[0].status,'paused');assert.equal((await f.project()).phases[0].autoResume.nextAttemptAt,clock.value+TWENTY_MINUTES);const retained=await f.run();assert.equal(retained.id,run.id);assert.equal(JSON.parse(retained.config_json).provider,'openai');assert.equal(retained.requests,0);assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_runs').first()).count,1);
});

test('owner-scoped processing cannot resume another owner’s overdue paid work',async t=>{
  const invocations=new Map();const f=fixture({pmf:async project=>{const count=(invocations.get(project.params.name)||0)+1;invocations.set(project.params.name,count);if(count===1)throw quota();return output();}});t.after(()=>f.close());
  await paused(f,'owner-a-business','owner-a');await paused(f,'owner-b-business','owner-b');f.advance(TWENTY_MINUTES);assert.equal((await f.api.processDue('owner-a')).completed,1);assert.equal((await f.project('owner-a-business','owner-a')).phases[0].status,'complete');assert.equal((await f.project('owner-b-business','owner-b')).phases[0].status,'paused');assert.equal(f.calls,3);
  assert.equal((await f.api.processDue('owner-b')).completed,1);assert.equal(f.calls,4);
});

for(const action of ['reset','delete'])test(action+' removes the automatic retry eligibility of old research',async t=>{
  const f=fixture({pmf:async()=>{throw quota();}});t.after(()=>f.close());const project=await paused(f);
  if(action==='reset'){project.params.notes='A different customer and implementation brief';assert.equal((await f.call('/api/businesses/retry-business','PUT',{record:project,expectedRevision:project.revision})).status,200);assert.equal((await f.project()).phases[0].status,'idle');}
  else assert.equal((await f.call('/api/businesses/retry-business','DELETE',{expectedRevision:project.revision})).status,200);
  f.advance(TWENTY_MINUTES*2);await f.api.processDue();assert.equal(f.calls,1);assert.equal(await f.run(),null);
});

test('drafts and paused demo records without a real research run are never enrolled automatically',async t=>{
  const f=fixture();t.after(()=>f.close());await f.create('draft');await f.create('imported-demo');
  await f.db.prepare("UPDATE jobs SET status='paused',last_error='A simulated failure',updated_at=? WHERE business_id='imported-demo' AND stage=1").bind(f.clock.value-TWENTY_MINUTES*3).run();
  await f.api.processDue();assert.equal(f.calls,0);assert.equal((await f.project('draft')).phases[0].status,'idle');assert.equal((await f.project('imported-demo')).phases[0].status,'paused');assert.equal((await f.project('imported-demo')).phases[0].autoResume.enabled,false);
});

test('automatic and manual Resume racing across workers cannot repeat paid work',async t=>{
  const db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,9,0)},entered=deferred(),release=deferred();let invocation=0;
  const pmf=async(_,ctx)=>{invocation++;if(!await ctx.load('paid-unit')){await settled(ctx);await ctx.save('paid-unit',{saved:true});}if(invocation===1)throw quota();entered.resolve();await release.promise;return output();};
  const f=fixture({db,clock,pmf}),other=fixture({db,clock,pmf});t.after(async()=>{release.resolve();await f.close();await other.close();db.close();});const project=await paused(f);f.advance(TWENTY_MINUTES);
  const first=f.api.processDue(),second=other.api.processDue(),manual=f.call('/api/businesses/retry-business/stages/1/start','POST',{expectedRevision:project.revision});await within(entered.promise);
  assert.equal(invocation,2);release.resolve();const results=await Promise.all([first,second,manual]);assert.ok([200,409].includes(results[2].status));assert.equal(invocation,2);assert.equal((await f.run()).requests,1);assert.equal((await f.project()).phases[0].status,'complete');
});

test('background dispatch stays responsive and does not starve another project behind eight long live jobs',async t=>{
  const entered=deferred(),release=deferred();let held=0;
  const f=fixture({pmf:async project=>{if(project.id.startsWith('long-')){if(++held===8)entered.resolve();await release.promise;}return output();}});t.after(()=>{release.resolve();return f.close();});
  for(let index=0;index<8;index++){await f.create('long-'+index);await f.start('long-'+index);}await f.create('last-job');await f.start('last-job');
  await within(f.api.processDue(undefined,{dispatchLive:true}));await within(entered.promise);
  await within(f.api.processDue(undefined,{dispatchLive:true}));
  await within((async()=>{while((await f.job('last-job')).status!=='complete')await new Promise(resolve=>setTimeout(resolve,5));})());
  assert.equal(held,8);release.resolve();assert.equal(typeof f.api.drainBackground,'function');await f.api.drainBackground();assert.equal((await f.project('long-0')).phases[0].status,'complete');
});

test('the local server timer resumes overdue research without a subsequent HTTP request',async t=>{
  let running,attempts=0;
  const engine={isBackgroundStage:stage=>stage===1,capabilities:()=>({pmf:{provider:'openai',ready:true}}),async generateStage(project,stage,at,ctx){
    attempts++;
    if(attempts===1){await running.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES (?,?,?,?,?,'paused',?,?,?,?)").bind('timer-run',ctx.ownerId,project.id,'fixture-brief',ctx.jobToken,900,12000000,Date.now(),Date.now()).run();throw quota();}
    return output();
  }};
  running=await startServer({port:0,database:':memory:',backgroundInterval:10,stageEngine:engine});t.after(()=>running.close());
  const call=async(path,body)=>fetch(running.url+path,{method:'POST',headers:{Origin:running.url,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await call('/api/businesses',{record:record('timer-business')})).status,201);assert.equal((await call('/api/businesses/timer-business/stages/1/start',{})).status,200);
  const job=()=>running.db.prepare("SELECT * FROM jobs WHERE business_id='timer-business' AND stage=1").first();
  await within((async()=>{while((await job()).status!=='paused')await new Promise(resolve=>setTimeout(resolve,5));})());
  await running.db.prepare("UPDATE jobs SET updated_at=? WHERE business_id='timer-business' AND stage=1").bind(Date.now()-TWENTY_MINUTES-1000).run();
  await within((async()=>{while((await job()).status!=='complete')await new Promise(resolve=>setTimeout(resolve,5));})());assert.equal(attempts,2);
});


test('exhausted citation repairs survive restart, stop automatic retries and keep manual Resume available',async t=>{
 const db=openSqliteDatabase(':memory:'),clock={value:Date.UTC(2026,11,11,12)};
 const failure=()=>Object.assign(new Error('Private failed response'),{code:'validation',reason:'citation_repair_exhausted',researchTaskKey:'dossier:16:0:chapter:executive_summary'});
 let f=fixture({db,clock,pmf:async(_,ctx)=>{await settled(ctx);await ctx.save('saved-work',{retained:true});throw failure();}});
 t.after(async()=>{await f.close();db.close();});
 const project=await paused(f),run=await f.run();
 assert.equal(project.phases[0].lastFailure.reason,'citation_repair_exhausted');
 assert.equal(project.phases[0].autoResume.enabled,false);
 assert.equal(project.phases[0].autoResume.nextAttemptAt,null);
 assert.match(project.phases[0].error,/Automatic retries are stopped/);
 f.advance(TWENTY_MINUTES*4);await f.api.processDue();assert.equal(f.calls,1);
 await f.close();
 f=fixture({db,clock,pmf:async(_,ctx)=>{assert.deepEqual(await ctx.load('saved-work'),{retained:true});return output();}});
 await f.api.processDue();assert.equal(f.calls,0);
 await f.start();assert.equal((await f.api.processDue()).completed,1);
 assert.equal((await f.run()).id,run.id);assert.equal((await f.run()).requests,1);
 assert.equal((await f.project()).phases[0].status,'complete');
});
