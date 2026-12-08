import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {agentDefinitions} from '../server/engine.mjs';

const origin='https://businessengine.test';
const env={BUSINESS_ENGINE_PMF_PROVIDER:'openai',OPENAI_API_KEY:'not-an-actual-key'};
const record=(id='real-business')=>({id,created:true,activeStep:1,params:{name:'Robotic cell integrator',industry:'Robotics and automation',capital:100000,roi:18,region:'Serbia',advantages:'Experienced integration team',linkedin:'',website:'',notes:'Pilot projects for SMEs'}});
const output=(provider='openai')=>({stage:1,provider,generatedAt:'2026-12-08T12:00:00Z',ideas:[{id:1,name:'Source-grounded pilot',score:80,plan:{sourceIds:['S001'],executiveSummary:'A saved plan'}}],selectedIds:[1],evaluations:{1:[{id:'technical',score:80,reasoning:'Saved assessment',evidence:['A source'],next:'Interview a customer'}]},research:{sources:[{id:'S001',url:'https://example.com/research',title:'Research'}]},usage:{totalTokens:80}});
const simulation={generateStage:()=>output('simulation'),agentDefinitions};
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const stats=completed=>({completed,total:249,phase:'planning',researchCompleted:8,researchTotal:8,plansCompleted:5,plansTotal:100,evaluationsCompleted:0,evaluationsTotal:2200});

function fixture(options={}){
  const db=options.db||openSqliteDatabase(':memory:');let timestamp=Date.UTC(2026,11,8,12,0);
  const runtime=createRuntimeEngine({db,documentVersion:0,env:options.env||env,simulation,client:options.client||{ready:true},livePmf:options.pmf||{run:async()=>output()},now:()=>timestamp,leaseMs:60000,heartbeatMs:100000});
  const api=createApi({db,engine:runtime,now:()=>timestamp,durations:[10,10,10,10]});
  return {db,runtime,api,advance:value=>timestamp+=value,
    async call(path,method='GET',body,owner='owner'){
      const response=await api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
      return {status:response.status,body:await response.json()};
    },async close(){await runtime.close();if(!options.db)db.close();}
  };
}
const create=async(f,id)=>{const result=await f.call('/api/businesses','POST',{record:record(id)});assert.equal(result.status,201);return result.body.business;};
const start=async(f,id='real-business')=>{const response=await f.call(`/api/businesses/${id}/stages/1/start`,'POST',{});assert.equal(response.status,200,JSON.stringify(response.body));return response.body.business;};
const requestMeta={estimatedInputTokens:100,maxOutputTokens:100,webSearch:false};
async function settled(ctx){const reservationId=await ctx.reserveRequest(requestMeta);await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80,webSearchCalls:1});}

test('missing API key fails closed, while historical imports remain simulation',async t=>{
  const f=fixture({env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:{ready:false},pmf:{run:()=>{throw new Error('must not run');}}});t.after(()=>f.close());
  const config=await f.call('/api/config');assert.equal(config.body.capabilities.pmf.ready,false);assert.equal(config.body.provider,'openai');assert.equal(JSON.stringify(config).includes('not-an-actual-key'),false);
  const seed={...record(),phases:[{status:'complete'},{status:'idle'},{status:'idle'},{status:'idle'}]};
  assert.equal((await f.call('/api/import','POST',{businesses:[seed]})).status,200);
  let project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.results[1].provider,'simulation');assert.equal(project.phases[0].live,false);
  assert.equal((await f.call('/api/businesses/real-business/stages/1/restart','POST',{expectedRevision:project.revision})).status,422);
  project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.phases[0].status,'complete');
  await create(f,'not-configured');assert.equal((await f.call('/api/businesses/not-configured/stages/1/start','POST',{})).status,422);
  assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_requests').first()).count,0);
});

test('HTTP reads do not execute paid work and saved research survives publication',async t=>{
  let calls=0;const f=fixture({pmf:{async run(_,ctx){calls++;await settled(ctx);await ctx.save('research:0',{version:1,data:{finding:'Stored'}});await ctx.report(stats(1));return output();}}});t.after(()=>f.close());
  await create(f);await start(f);
  let project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(calls,0);assert.equal(project.phases[0].progress,0);
  assert.equal((await f.api.processDue()).completed,1);assert.equal(calls,1);
  project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.phases[0].status,'complete');assert.equal(project.results[1].research.sources[0].id,'S001');assert.equal(project.results[1].usage.totalTokens,80);
  const run=await f.db.prepare('SELECT * FROM pmf_runs').first();assert.equal(run.requests,1);assert.equal(run.tokens,80);assert.equal(run.reserved_tokens,0);
  const ratings=await f.call('/api/businesses/real-business/evaluations/1/1');assert.equal(ratings.body.ratings[0].reasoning,'Saved assessment');
});

test('completed checkpoints and billing counters resume from a reopened SQLite database',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-live-'));const filename=join(folder,'workspace.sqlite');
  let db=openSqliteDatabase(filename);let first=true;let paid=0;
  const pmf={async run(_,ctx){if(!await ctx.load('plans:0')){paid++;await settled(ctx);await ctx.save('plans:0',{version:1,data:{saved:true}});await ctx.report(stats(1));}if(first){first=false;throw new Error('Network interrupted');}return output();}};
  let f=fixture({db,pmf});await create(f);await start(f);await f.api.processDue();assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'paused');await f.runtime.close();db.close();
  db=openSqliteDatabase(filename);f=fixture({db,pmf});t.after(async()=>{await f.runtime.close();db.close();await rm(filename,{force:true});await rmdir(folder);});
  await start(f);assert.equal((await f.api.processDue()).completed,1);assert.equal(paid,1);assert.equal((await db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
});

test('pause fences in-flight saves and resume keeps earlier completed units',async t=>{
  const entered=deferred(),release=deferred();let invocation=0;
  const f=fixture({pmf:{async run(_,ctx){invocation++;if(!await ctx.load('research:0'))await ctx.save('research:0',{version:1,data:{retained:true}});if(invocation===1){entered.resolve();await release.promise;await ctx.save('late',{mustNotPersist:true});}return output();}}});t.after(()=>f.close());
  await create(f);await start(f);const running=f.api.processDue();await entered.promise;
  assert.equal((await f.call('/api/businesses/real-business/stages/1/pause','POST',{})).status,200);release.resolve();await running;
  assert.equal(await f.db.prepare("SELECT task_key FROM pmf_checkpoints WHERE task_key='late'").first(),null);
  await start(f);await f.api.processDue();assert.equal(invocation,2);assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_checkpoints').first()).count,1);
});

test('a separate worker cannot duplicate a leased live run',async t=>{
  const entered=deferred(),release=deferred();let calls=0;
  const f=fixture({pmf:{async run(){calls++;entered.resolve();await release.promise;return output();}}});t.after(()=>f.close());
  const other=fixture({db:f.db,pmf:{async run(){calls++;return output();}}});t.after(()=>other.runtime.close());
  await create(f);await start(f);const processing=f.api.processDue();await entered.promise;
  assert.equal((await other.api.processDue()).completed,0);assert.equal(calls,1);assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'running');release.resolve();await processing;
});

test('budget stops calls atomically and a raised limit allows resuming',async t=>{
  const pmf={async run(_,ctx){for(const key of ['plans:0','plans:1'])if(!await ctx.load(key)){await settled(ctx);await ctx.save(key,{version:1,data:{stored:true}});}return output();}};
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());
  let f=fixture({db,env:{...env,OPENAI_PMF_MAX_REQUESTS:'1'},pmf});await create(f);await start(f);await f.api.processDue();
  let project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.phases[0].status,'paused');assert.match(project.phases[0].error,/budget/);assert.equal((await db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);await f.runtime.close();
  f=fixture({db,env:{...env,OPENAI_PMF_MAX_REQUESTS:'3'},pmf});t.after(()=>f.runtime.close());await start(f);await f.api.processDue();assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'complete');assert.equal((await db.prepare('SELECT requests FROM pmf_runs').first()).requests,2);
});

test('editing the brief or restarting supersedes old checkpoints and stale completion',async t=>{
  const entered=deferred(),release=deferred();let first=true;
  const f=fixture({pmf:{async run(_,ctx){await ctx.save('concepts',{version:1,data:{old:true}});if(first){first=false;entered.resolve();await release.promise;}return output();}}});t.after(()=>f.close());
  await create(f);await start(f);const running=f.api.processDue();await entered.promise;
  let project=(await f.call('/api/workspace')).body.businesses[0];project.params.notes='A changed customer brief';
  assert.equal((await f.call('/api/businesses/real-business','PUT',{record:project,expectedRevision:project.revision})).status,200);release.resolve();await running;
  assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'idle');assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'superseded');
  await start(f);await f.api.processDue();project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.phases[0].status,'complete');
  assert.equal((await f.call('/api/businesses/real-business/stages/1/restart','POST',{expectedRevision:project.revision})).status,200);
  assert.equal((await f.call('/api/workspace')).body.businesses[0].results[1],undefined);assert.equal((await f.db.prepare("SELECT count(*) AS count FROM pmf_runs WHERE status='superseded'").first()).count,2);
});

test('model errors never leak secrets and progress cannot move backwards',async t=>{
  const f=fixture({pmf:{async run(_,ctx){await ctx.report(stats(10));await ctx.report(stats(1));throw new Error('SECRET_KEY provider body');}}});t.after(()=>f.close());
  await create(f);await start(f);await f.api.processDue();const response=await f.call('/api/workspace');assert.equal(response.body.businesses[0].phases[0].stats.completed,10);assert.equal(JSON.stringify(response).includes('SECRET_KEY'),false);
});

test('an expired worker lease can recover and fences a late old completion',async t=>{
  const entered=deferred(),release=deferred();
  const f=fixture({pmf:{async run(_,ctx){await ctx.save('research:0',{version:1,data:{retained:true}});entered.resolve();await release.promise;const result=output();result.ideas[0].name='Late old worker';return result;}}});t.after(()=>f.close());
  const other=fixture({db:f.db,pmf:{async run(_,ctx){assert.ok(await ctx.load('research:0'));const result=output();result.ideas[0].name='Recovered worker';return result;}}});t.after(()=>other.runtime.close());
  await create(f);await start(f);const old=f.api.processDue();await entered.promise;other.advance(61000);assert.equal((await other.api.processDue()).completed,1);release.resolve();await old;
  assert.equal((await other.call('/api/workspace')).body.businesses[0].results[1].ideas[0].name,'Recovered worker');
});

test('token reservations are atomic under concurrency and usage settlement is idempotent',async t=>{
  const f=fixture({env:{...env,OPENAI_PMF_MAX_TOKENS:'2000'},pmf:{async run(_,ctx){
    const attempts=await Promise.allSettled([ctx.reserveRequest(requestMeta),ctx.reserveRequest(requestMeta)]);
    assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);const reservationId=attempts.find(x=>x.status==='fulfilled').value;
    const usage={reservationId,inputTokens:30,outputTokens:50,totalTokens:80};await Promise.all([ctx.recordUsage(usage),ctx.recordUsage(usage)]);await ctx.recordUsage(usage);
    throw attempts.find(x=>x.status==='rejected').reason;
  }}});t.after(()=>f.close());await create(f);await start(f);await f.api.processDue();
  const run=await f.db.prepare('SELECT requests,tokens,reserved_tokens FROM pmf_runs').first();assert.equal(run.requests,1);assert.equal(run.tokens,80);assert.equal(run.reserved_tokens,0);
  assert.match((await f.call('/api/workspace')).body.businesses[0].phases[0].error,/budget/);
});

test('changed model configuration requires an explicit research restart',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());let calls=0;
  const pmf={async run(_,ctx){calls++;await ctx.save('research:0',{version:1,data:{saved:true}});throw new Error('interrupted');}};
  let f=fixture({db,pmf});await create(f);await start(f);await f.api.processDue();await f.runtime.close();
  f=fixture({db,env:{...env,OPENAI_PMF_MODEL:'another-model'},pmf});t.after(()=>f.runtime.close());await start(f);await f.api.processDue();
  const project=(await f.call('/api/workspace')).body.businesses[0];assert.match(project.phases[0].error,/provider, model or agent team changed/);assert.equal(calls,1);
});

test('a stale pre-reset invocation cannot supersede the newer brief',async t=>{
  const entered=deferred(),release=deferred();
  const f=fixture({pmf:{async run(_,ctx){await ctx.save('concepts',{version:1,data:{current:true}});entered.resolve();await release.promise;return output();}}});t.after(()=>f.close());
  const old=await create(f);await start(f);const oldJob=await f.db.prepare('SELECT token FROM jobs WHERE stage=1').first();
  old.params.notes='A different current brief';assert.equal((await f.call('/api/businesses/real-business','PUT',{record:old,expectedRevision:2})).status,200);
  await start(f);const current=f.api.processDue();await entered.promise;
  const stale=record();await assert.rejects(()=>f.runtime.generateStage(stale,1,'2026-12-08T12:00:00Z',{ownerId:'owner',businessId:stale.id,jobToken:oldJob.token}),{name:'AbortError'});
  assert.equal((await f.db.prepare("SELECT status FROM pmf_runs WHERE status!='superseded'").first()).status,'running');release.resolve();await current;
  assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'complete');
});

test('restart atomically discards old checkpoints without cancelling a concurrent new start',async t=>{
  const cancelEntered=deferred(),cancelRelease=deferred(),newEntered=deferred(),newRelease=deferred();let calls=0;
  const f=fixture({pmf:{async run(_,ctx){calls++;assert.equal(await ctx.load('concepts'),null);await ctx.save('concepts',{version:1,data:{call:calls}});if(calls===2){newEntered.resolve();await newRelease.promise;assert.equal(ctx.signal.aborted,false);}return output();}}});t.after(()=>f.close());
  await create(f);await start(f);await f.api.processDue();const old=(await f.call('/api/workspace')).body.businesses[0];
  const cancel=f.runtime.cancel;f.runtime.cancel=async(...args)=>{if(args[2]?.staleOnly){cancelEntered.resolve();await cancelRelease.promise;}return cancel(...args);};
  const restarting=f.call('/api/businesses/real-business/stages/1/restart','POST',{expectedRevision:old.revision});await cancelEntered.promise;
  await start(f);const processing=f.api.processDue();await newEntered.promise;cancelRelease.resolve();assert.equal((await restarting).status,200);newRelease.resolve();await processing;
  assert.equal(calls,2);assert.equal((await f.call('/api/workspace')).body.businesses[0].phases[0].status,'complete');assert.equal((await f.db.prepare("SELECT count(*) AS count FROM pmf_runs WHERE status='superseded'").first()).count,1);
});

test('published usage includes billed attempts discarded before a successful checkpoint',async t=>{
  const f=fixture({pmf:{async run(_,ctx){await settled(ctx);await settled(ctx);const result=output();result.usage.completedRequests=1;return result;}}});t.after(()=>f.close());
  await create(f);await start(f);await f.api.processDue();const usage=(await f.call('/api/workspace')).body.businesses[0].results[1].usage;
  assert.equal(usage.totalTokens,160);assert.equal(usage.requests,2);assert.equal(usage.completedRequests,1);assert.equal(usage.reservedTokens,0);
});

test('losing the worker lease immediately before finalization cannot publish an output',async t=>{
  const f=fixture();t.after(()=>f.close());await create(f);await start(f);
  const prepare=f.db.prepare.bind(f.db);
  f.db.prepare=sql=>{const prepared=prepare(sql);if(!sql.startsWith("UPDATE pmf_runs SET status='complete'"))return prepared;
    return {bind(...values){const bound=prepared.bind(...values);return {async run(){await prepare("UPDATE pmf_runs SET lease_token='replacement-worker'").run();return bound.run();}};}};
  };
  assert.equal((await f.api.processDue()).completed,0);const project=(await f.call('/api/workspace')).body.businesses[0];assert.equal(project.results[1],undefined);assert.equal(project.phases[0].status,'running');
});
