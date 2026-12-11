import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';

const pdf=new TextEncoder().encode('%PDF-1.7\n'+('Stored PDF artifact '.repeat(12))+'\n%%EOF');
const record=()=>({id:'dossier-business',created:true,params:{name:'Industrial services project',industry:'Industrial services',capital:150000,roi:18,region:'Europe',advantages:'Experienced delivery team',linkedin:'',website:'',notes:'A regional service pilot'}});
const dossier=ideaId=>({version:1,ideaId,title:'Business proposal '+ideaId,pageCount:24,generatedAt:'2026-12-08T19:00:00Z',provider:'openai',model:'gpt-6.1-terra',sections:[],sources:[]});
function output(documentVersion=1){
  const ideas=Array.from({length:100},(_,index)=>({id:index+1,name:'Business proposal '+(index+1),score:80}));
  return {stage:1,provider:'openai',documentVersion,ideas,selectedIds:ideas.slice(0,50).map(idea=>idea.id),evaluations:Object.fromEntries(ideas.map(idea=>[idea.id,simulation.agentDefinitions.map(agent=>({id:agent.id,score:80,reasoning:'A saved role assessment.'}))]))};
}
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
function fixture(run){
  const db=openSqliteDatabase(':memory:');let calls=0;
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:{ready:true},simulation,heartbeatMs:100000,livePmf:{async run(...args){calls++;return run(...args);}}});
  const api=createApi({db,engine:runtime,durations:[10,10,10,10]});
  const call=async(path,method='GET',body)=>api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');
  return {db,runtime,api,call,get calls(){return calls;},async create(){const response=await call('/api/businesses','POST',{record:record()});assert.equal(response.status,201);return (await response.json()).business;},async start(){const response=await call('/api/businesses/dossier-business/stages/1/start','POST',{});assert.equal(response.status,200);return (await response.json()).business;},async project(){return (await (await call('/api/workspace')).json()).businesses[0];},async close(){await runtime.close();db.close();}};
}
async function paidCheckpoint(ctx){
  const reservationId=await ctx.reserveRequest({estimatedInputTokens:20,maxOutputTokens:40});
  await ctx.recordUsage({reservationId,inputTokens:20,outputTokens:40,totalTokens:60});
  await ctx.save('completed-model-task',{version:1,data:{retained:true}});
}

test('a new detailed run publishes only after all 100 PDFs are durably saved',async t=>{
  const f=fixture(async(_,ctx)=>{
    assert.equal(ctx.documentVersion,1);
    for(let id=1;id<=100;id++)await ctx.saveDossier(dossier(id),pdf);
    assert.equal((await f.call('/api/businesses/dossier-business/plans/1/pdf')).status,404,'Artifacts remain private until the run and stage publish');
    await ctx.report({phase:'complete',completed:749,reportsCompleted:100,reportsTotal:100,evaluationsCompleted:2200});
    return output();
  });t.after(()=>f.close());await f.create();await f.start();assert.equal((await f.api.processDue()).completed,1);
  const run=await f.db.prepare('SELECT * FROM pmf_runs').first(),project=await f.project();assert.equal(run.status,'complete');assert.equal(run.completed,749);assert.equal(JSON.parse(run.config_json).documentVersion,1);assert.equal(project.phases[0].status,'complete');assert.equal(project.phases[0].workTotal,749);assert.equal(project.results[1].dossierRunId,run.id);assert.equal(project.results[1].ideas.filter(idea=>idea.report?.status==='ready').length,100);
  const response=await f.call('/api/businesses/dossier-business/plans/100/pdf');assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),pdf);assert.equal(f.calls,1);
});

test('99 saved reports cannot publish a detailed stage or expose partial PDFs',async t=>{
  const f=fixture(async(_,ctx)=>{for(let id=1;id<=99;id++)await ctx.saveDossier(dossier(id),pdf);return output();});t.after(()=>f.close());await f.create();await f.start();assert.equal((await f.api.processDue()).completed,0);
  const project=await f.project();assert.equal(project.phases[0].status,'paused');assert.equal(project.results[1],undefined);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'paused');assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,99);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM stage_outputs').first()).count,0);assert.equal((await f.call('/api/businesses/dossier-business/plans/1/pdf')).status,404);
});

test('a new detailed run cannot silently downgrade to an output without its document format',async t=>{
  const f=fixture(async()=>{const compact=output(0);delete compact.documentVersion;return compact;});t.after(()=>f.close());await f.create();await f.start();assert.equal((await f.api.processDue()).completed,0);assert.equal((await f.project()).phases[0].status,'paused');assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM stage_outputs').first()).count,0);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'paused');
});

test('resume reuses saved model checkpoints and PDFs without another paid attempt',async t=>{
  let invocation=0,paid=0;const writes=[];
  const f=fixture(async(_,ctx)=>{
    invocation++;if(!await ctx.load('completed-model-task')){paid++;await paidCheckpoint(ctx);}else assert.equal((await ctx.load('completed-model-task')).data.retained,true);
    for(let id=1;id<=100;id++){
      const saved=await ctx.loadDossier(id);
      if(saved){assert.deepEqual(saved,dossier(id));continue;}
      await ctx.saveDossier(dossier(id),pdf);writes.push(id);
      if(invocation===1&&id===7)throw new Error('Interrupted after successful durable PDF writes');
    }
    return output();
  });t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();let project=await f.project();assert.equal(project.phases[0].status,'paused');const before=await f.db.prepare('SELECT id,requests FROM pmf_runs').first(),firstPdf=await f.db.prepare('SELECT pdf_bytes FROM plan_dossiers WHERE idea_id=1').first();assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,7);
  await f.start();assert.equal((await f.api.processDue()).completed,1);project=await f.project();assert.equal(project.phases[0].status,'complete');assert.equal((await f.db.prepare('SELECT id FROM pmf_runs').first()).id,before.id);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);assert.equal(paid,1);assert.equal(writes.length,100);assert.equal(new Set(writes).size,100);assert.deepEqual(await f.db.prepare('SELECT pdf_bytes FROM plan_dossiers WHERE idea_id=1').first(),firstPdf);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM pmf_checkpoints').first()).count,1);
});

test('changing the brief immediately fences report writes from the old worker',async t=>{
  const entered=deferred(),release=deferred();let rejected;
  const f=fixture(async(_,ctx)=>{await ctx.saveDossier(dossier(1),pdf);entered.resolve();await release.promise;try{await ctx.saveDossier(dossier(2),pdf);}catch(error){rejected=error;throw error;}return output();});
  let processing;t.after(async()=>{release.resolve();if(processing)await processing;await f.close();});await f.create();await f.start();processing=f.api.processDue();await entered.promise;
  let project=await f.project();project.params.notes='A changed brief requiring a new analysis';const response=await f.call('/api/businesses/dossier-business','PUT',{record:project,expectedRevision:project.revision});assert.equal(response.status,200);release.resolve();await processing;
  assert.equal(rejected?.name,'AbortError');assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,1);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'superseded');project=await f.project();assert.equal(project.phases[0].status,'idle');assert.deepEqual(project.results,{});assert.equal((await f.call('/api/businesses/dossier-business/plans/1/pdf')).status,404);
});

test('a legacy snapshot without documentVersion resumes compact work with its old 249-task total',async t=>{
  const seen=[];const f=fixture(async(_,ctx)=>{seen.push(ctx.documentVersion);if(seen.length===1){await paidCheckpoint(ctx);throw new Error('Saved work from an older deployment');}assert.equal(ctx.documentVersion,0);assert.equal((await ctx.load('completed-model-task')).data.retained,true);return output(0);});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
  const run=await f.db.prepare('SELECT * FROM pmf_runs').first(),snapshot=JSON.parse(run.config_json);delete snapshot.documentVersion;await f.db.prepare('UPDATE pmf_runs SET config_json=? WHERE id=?').bind(JSON.stringify(snapshot),run.id).run();let project=await f.project();assert.equal(project.phases[0].documentVersion,0);assert.equal(project.phases[0].workTotal,249);
  await f.start();assert.equal((await f.api.processDue()).completed,1);project=await f.project();assert.deepEqual(seen,[1,0]);assert.equal(project.phases[0].workTotal,249);assert.equal(project.phases[0].status,'complete');assert.equal(project.results[1].dossierRunId,undefined);assert.ok(project.results[1].ideas.every(idea=>!idea.report));assert.equal((await f.db.prepare('SELECT completed FROM pmf_runs').first()).completed,249);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,0);
});

test('an unsupported saved document version stops before another model or report call',async t=>{
  const f=fixture(async(_,ctx)=>{await paidCheckpoint(ctx);throw new Error('Interrupted before upgrade');});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();const run=await f.db.prepare('SELECT * FROM pmf_runs').first(),snapshot=JSON.parse(run.config_json);snapshot.documentVersion=2;await f.db.prepare('UPDATE pmf_runs SET config_json=? WHERE id=?').bind(JSON.stringify(snapshot),run.id).run();
  await f.start();assert.equal((await f.api.processDue()).completed,0);assert.equal(f.calls,1);const project=await f.project();assert.equal(project.phases[0].status,'paused');assert.match(project.phases[0].error,/restart/i);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,0);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM stage_outputs').first()).count,0);
});

test('published reports retain their actual page counts outside the former 20-30 page range',async t=>{
 for(const pageCount of [12,35]){
  const f=fixture(async(_,ctx)=>{for(let id=1;id<=100;id++)await ctx.saveDossier({...dossier(id),pageCount},pdf);return output();});t.after(()=>f.close());await f.create();await f.start();assert.equal((await f.api.processDue()).completed,1);assert.equal((await f.project()).phases[0].status,'complete');assert.equal((await f.db.prepare('SELECT MIN(page_count) AS n FROM plan_dossiers').first()).n,pageCount);
 }
});


test('archived projects retain downloadable PDFs and assessments without restarting a completed stage',async t=>{
 const f=fixture(async(_,ctx)=>{for(let id=1;id<=100;id++)await ctx.saveDossier(dossier(id),pdf);return output();});t.after(()=>f.close());
 await f.create();await f.start();await f.api.processDue();
 const project=await f.project();
 let response=await f.call('/api/businesses/dossier-business/archive','POST',{archived:true,expectedRevision:project.revision});assert.equal(response.status,200);
 let archived=await f.project();assert.ok(archived.archivedAt);assert.equal(archived.phases[0].status,'complete');
 assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM plan_dossiers').first()).n,100);
 response=await f.call('/api/businesses/dossier-business/plans/1/pdf');assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),pdf);
 assert.equal((await f.call('/api/businesses/dossier-business/evaluations/1/1')).status,200);
 await f.api.processDue();assert.equal(f.calls,1);
 assert.equal((await f.call('/api/businesses/dossier-business/archive','POST',{archived:false,expectedRevision:archived.revision})).status,200);
 await f.api.processDue();assert.equal(f.calls,1);assert.equal((await f.project()).phases[0].status,'complete');
});
