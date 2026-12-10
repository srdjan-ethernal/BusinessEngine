import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {strategy} from './fixtures/gtm.mjs';
import {createAiLogStore} from '../server/ai-log-store.mjs';
const origin='https://businessengine.test';
function fixture({fail,env:overrides={},liveGtm,detailed=false,count=1}={}){
  const db=openSqliteDatabase(':memory:'),calls=[];let timestamp=Date.UTC(2026,11,9,12,0);
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai',...overrides},simulation,documentVersion:detailed?1:0,client:mockGtmClient({calls,fail}),livePmf:{async run(_,ctx){const result=pmfOutput(count);if(detailed){const bytes=new TextEncoder().encode('%PDF-1.7\n'+'Retained PMF PDF artifact. '.repeat(10));await ctx.saveDossier({version:1,ideaId:1,title:'Saved PMF analysis',pageCount:24,generatedAt:'2026-12-09T10:00:00Z',provider:'openai',model:'test-model'},bytes);result.documentVersion=1;}return result;}},liveGtm,now:()=>timestamp});
  const api=createApi({db,engine:runtime,now:()=>timestamp,durations:[10,10,10,10]});
  const call=async(path,method='GET',body,owner='owner')=>{const response=await api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);return {status:response.status,body:await response.json()};};
  return {db,api,runtime,calls,call,advance:ms=>timestamp+=ms,project:async()=>(await call('/api/workspace')).body.businesses[0],async create(){assert.equal((await call('/api/businesses','POST',{record:{id:'gtm-project',created:true,activeStep:1,params:{...brief,planCount:count}}})).status,201);assert.equal((await call('/api/businesses/gtm-project/stages/1/start','POST',{})).status,200);await api.processDue();},async start(){const project=await this.project();const response=await call('/api/businesses/gtm-project/stages/2/start','POST',{expectedRevision:project.revision});assert.equal(response.status,200,JSON.stringify(response));},async close(){await runtime.close();db.close();}};
}
test('GTM uses a separate durable ledger, source-backed evaluations and read-only GETs',async t=>{
  const f=fixture();t.after(()=>f.close());await f.create();await f.start();
  await f.project();await f.call('/api/config');assert.equal(f.calls.length,0);
  assert.equal((await f.api.processDue()).completed,1);
  const project=await f.project();assert.equal(project.phases[1].status,'complete');assert.equal(project.phases[1].progress,100);assert.equal(project.results[2].ideas[0].gtm.region,'Europe');
  const runs=(await f.db.prepare('SELECT stage,status,requests,tokens,reserved_tokens FROM pmf_runs ORDER BY stage').all()).results;
  assert.deepEqual(runs.map(run=>[run.stage,run.status]),[[1,'complete'],[2,'complete']]);assert.equal(runs[1].requests,4);assert.equal(runs[1].tokens,1200);assert.equal(runs[1].reserved_tokens,0);
  const review=await f.call('/api/businesses/gtm-project/evaluations/2/1');assert.equal(review.status,200);assert.equal(review.body.ratings.length,2);assert.equal(review.body.research.sources[0].id,'G001S01');
  assert.equal((await f.call('/api/businesses/gtm-project/evaluations/2/1','GET',undefined,'another-owner')).status,404);
  const logs=await f.call('/api/ai-logs?businessId=gtm-project');assert.equal(logs.status,200);assert.ok(JSON.stringify(logs.body).includes('gtm:research:1'));
  const exported=await f.call('/api/ai-logs/export?businessId=gtm-project');assert.equal(exported.status,200);assert.ok(exported.body.runs.some(run=>run.stage===2));
  assert.equal(f.calls.length,4);
});
test('automatic GTM resume waits 20 minutes and retains previous work and limits',async t=>{
  let fail=true;const f=fixture({fail:options=>fail&&options.kind==='gtm_agent_review'});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
  let project=await f.project();assert.equal(project.phases[1].status,'paused');assert.equal(project.phases[1].stats.plansCompleted,1);assert.equal(project.phases[1].autoResume.enabled,true);assert.equal(project.phases[1].autoResume.intervalMs,1200000);
  f.advance(1199999);await f.api.processDue();assert.equal(f.calls.length,3);
  fail=false;f.advance(1);await f.api.processDue();project=await f.project();assert.equal(project.phases[1].status,'complete');assert.equal(f.calls.filter(call=>call.kind==='gtm_research').length,1);assert.equal(f.calls.filter(call=>call.kind==='gtm_strategy').length,1);
  const run=await f.db.prepare('SELECT requests,token_limit FROM pmf_runs WHERE stage=2').first();assert.equal(run.requests,4);assert.equal(run.token_limit,12000000);
});
test('manual GTM pause disables automatic resume and fences late saves',async t=>{
  let release,entered;const waiting=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  const f=fixture({liveGtm:{async run(_,ctx){await ctx.save('gtm:first',{saved:true});entered();await gate;await ctx.save('gtm:late',{saved:true});throw new Error('must not complete');}}});t.after(()=>f.close());
  await f.create();await f.start();const processing=f.api.processDue();await waiting;
  assert.equal((await f.call('/api/businesses/gtm-project/stages/2/pause','POST',{})).status,200);release();await processing;
  const project=await f.project();assert.equal(project.phases[1].autoResume.enabled,false);assert.equal(await f.db.prepare("SELECT task_key FROM pmf_checkpoints WHERE task_key='gtm:late'").first(),null);
  f.advance(3600000);await f.api.processDue();assert.equal((await f.project()).phases[1].status,'paused');
});
test('restart GTM preserves completed PMF, PDFs, checkpoints and stage-one ledger',async t=>{
  const f=fixture();t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
  const first=await f.db.prepare('SELECT id FROM pmf_runs WHERE stage=1').first();
  await f.db.prepare('INSERT INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) VALUES (?,?,?,?)').bind(first.id,'pmf:retained','{}',1).run();
  const pdf=new TextEncoder().encode('%PDF-1.7 retained');await f.db.prepare('INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(first.id,'owner','gtm-project',1,'{}',pdf,24,'2026-12-09T12:00:00Z','openai','test-model').run();
  const project=await f.project(),before=JSON.stringify(project.results[1]);
  const restarted=await f.call('/api/businesses/gtm-project/stages/2/restart','POST',{expectedRevision:project.revision});assert.equal(restarted.status,200,JSON.stringify(restarted));
  assert.equal(restarted.body.business.phases[0].status,'complete');assert.equal(restarted.body.business.phases[1].status,'running');assert.equal(JSON.stringify(restarted.body.business.results[1]),before);assert.equal(restarted.body.business.results[2],undefined);
  assert.equal((await f.db.prepare('SELECT status FROM pmf_runs WHERE stage=1').first()).status,'complete');assert.deepEqual((await f.db.prepare('SELECT pdf_bytes FROM plan_dossiers').first()).pdf_bytes,pdf);assert.ok(await f.db.prepare("SELECT * FROM pmf_checkpoints WHERE task_key='pmf:retained'").first());
  await f.api.processDue();assert.equal((await f.project()).phases[1].status,'complete');assert.equal((await f.db.prepare("SELECT count(*) AS n FROM pmf_runs WHERE stage=2 AND status!='superseded'").first()).n,1);
});
test('published PMF PDF remains downloadable during GTM execution and restart',async t=>{
  const f=fixture({detailed:true});t.after(()=>f.close());await f.create();
  const pdfPath='/api/businesses/gtm-project/plans/1/pdf',readPdf=()=>f.api.fetch(new Request(origin+pdfPath),'owner');
  const before=await readPdf();assert.equal(before.status,200);const bytes=new Uint8Array(await before.arrayBuffer());
  await f.start();assert.equal((await readPdf()).status,200);await f.api.processDue();const project=await f.project();
  assert.equal((await f.call('/api/businesses/gtm-project/stages/2/restart','POST',{expectedRevision:project.revision})).status,200);
  const after=await readPdf();assert.equal(after.status,200);assert.deepEqual(new Uint8Array(await after.arrayBuffer()),bytes);
});
test('restarting PMF invalidates both stage ledgers and removes obsolete GTM output',async t=>{
  const f=fixture();t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();const project=await f.project();
  assert.equal((await f.call('/api/businesses/gtm-project/stages/1/restart','POST',{expectedRevision:project.revision})).status,200);
  assert.equal((await f.db.prepare("SELECT count(*) AS n FROM pmf_runs WHERE status='superseded'").first()).n,2);assert.equal((await f.project()).results[2],undefined);assert.equal((await f.project()).phases[1].status,'idle');
});
test('GTM budget failure preserves checkpoints and does not fall back to simulation',async t=>{
  const f=fixture({env:{OPENAI_PMF_MAX_REQUESTS:'1'}});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
  const project=await f.project();assert.equal(project.phases[1].status,'paused');assert.match(project.phases[1].error,/budget/);assert.equal(project.results[2],undefined);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs WHERE stage=2').first()).requests,1);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs WHERE stage=1').first()).requests,0);
});
test('GTM evaluation API returns only that candidate’s evidence without duplicating all sources in metadata',async t=>{
  const f=fixture({count:4});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
  for(const id of [1,2]){const review=await f.call('/api/businesses/gtm-project/evaluations/2/'+id);assert.equal(review.status,200);assert.ok(review.body.research.sources.every(source=>source.id.startsWith('G00'+id)));}
  const metadata=JSON.parse((await f.db.prepare('SELECT metadata_json FROM stage_metadata WHERE stage=2').first()).metadata_json);assert.equal(metadata.research.sources,undefined);
});
test('switching to simulation retains paused GTM history and cannot substitute simulated results on resume',async t=>{
  const f=fixture({fail:options=>options.kind==='gtm_agent_review'});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();await f.runtime.close();
  const runtime=createRuntimeEngine({db:f.db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'simulation'},simulation,documentVersion:0});t.after(()=>runtime.close());
  let simulationTime=Date.now();const api=createApi({db:f.db,engine:runtime,now:()=>simulationTime,durations:[1,1,1,1]});
  let response=await api.fetch(new Request(origin+'/api/workspace'),'owner'),project=(await response.json()).businesses[0];assert.equal(project.phases[1].live,true);assert.equal(project.phases[1].provider,'openai');assert.equal(project.phases[1].stats.plansCompleted,1);
  await api.fetch(new Request(origin+'/api/businesses/gtm-project/stages/2/start',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'}),'owner');simulationTime+=1000;await api.processDue();
  response=await api.fetch(new Request(origin+'/api/workspace'),'owner');project=(await response.json()).businesses[0];assert.equal(project.phases[1].status,'paused');assert.equal(project.results[2],undefined);assert.match(project.phases[1].error,/Go-To-Market/);
});

test('a legacy paused GTM run recovers the matching logged response as a correction draft without repeating source research',async t=>{
 let unavailable=true;const f=fixture({fail:options=>unavailable&&options.kind==='gtm_strategy'});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
 const run=await f.db.prepare('SELECT * FROM pmf_runs WHERE stage=2').first(),config=JSON.parse(run.config_json),draft=strategy();draft.channels=draft.channels.filter(c=>c.channel!=='social');draft.channels.push({...draft.channels[0],channel:'events'});
 const logs=createAiLogStore({db:f.db});
 const response=data=>({status:'completed',model:'test-model',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(data)}]}]});
 await logs.record({ownerId:'owner',businessId:'gtm-project',runId:run.id,taskKey:'gtm:strategy:1',provider:'openai',model:config.planning,event:'response_received',httpStatus:200,payload:response(draft)});
 await logs.record({ownerId:'owner',businessId:'gtm-project',runId:run.id,taskKey:'gtm:strategy:1',provider:'openai',model:'different-model',event:'response_received',httpStatus:200,payload:response({...draft,positioning:'Wrong model response must never become the correction input.'})});
 unavailable=false;await f.start();await f.api.processDue();const project=await f.project();assert.equal(project.phases[1].status,'complete');assert.equal(f.calls.filter(c=>c.kind==='gtm_research').length,1);const corrected=f.calls.filter(c=>c.kind==='gtm_strategy').at(-1).input;assert.deepEqual(corrected.revisionDraft,draft);assert.deepEqual(corrected.validationIssues.find(issue=>issue.reason==='gtm_channels').missingChannels,['social']);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM pmf_runs WHERE stage=2').first()).n,1);
});

test('GTM can inherit proposal-specific PMF references only from its published detailed dossier',async t=>{
 const f=fixture({detailed:true});t.after(()=>f.close());await f.create();
 const row=await f.db.prepare('SELECT ideas_json FROM stage_outputs WHERE stage=1').first(),ideas=JSON.parse(row.ideas_json);ideas[0].plan.sourceIds.push('P001S01');await f.db.prepare('UPDATE stage_outputs SET ideas_json=? WHERE stage=1').bind(JSON.stringify(ideas)).run();
 const doc=await f.db.prepare('SELECT run_id,document_json FROM plan_dossiers WHERE idea_id=1').first(),document=JSON.parse(doc.document_json);document.sources=[{id:'P001S01',url:'https://example.org/proposal-evidence',title:'Proposal-specific evidence'}];await f.db.prepare('UPDATE plan_dossiers SET document_json=? WHERE run_id=? AND idea_id=1').bind(JSON.stringify(document),doc.run_id).run();
 await f.start();await f.api.processDue();const sent=f.calls.find(c=>c.kind==='gtm_strategy').input.research.sources;assert.ok(sent.some(source=>source.id==='P001S01'&&source.originStage===1));assert.equal((await f.project()).phases[1].status,'complete');
});
