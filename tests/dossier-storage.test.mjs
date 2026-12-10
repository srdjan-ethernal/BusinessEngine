import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {createDossierStore} from '../server/dossier-store.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const pdf=new TextEncoder().encode('%PDF-1.7\n'+('persisted report bytes '.repeat(12))+'\n%%EOF');
const dossier=(ideaId=1)=>({version:1,ideaId,title:'Industrial services business plan',pageCount:24,generatedAt:'2026-12-08T18:00:00Z',provider:'gemini',model:'gemini-test-model',sections:[],sources:[]});
const record=id=>({id,created:true,params:{name:'Industry plan',industry:'Industrial services',capital:150000,roi:18,region:'Europe',advantages:'An experienced services team',linkedin:'',website:'',notes:'Regional pilot'}});

async function fixture(filename=':memory:'){
  const db=openSqliteDatabase(filename);let calls=0;
  const engine={generateStage(){calls++;throw new Error('GET must never generate a report');},isBackgroundStage:stage=>stage===1,capabilities:()=>({pmf:{provider:'gemini',ready:true}})};
  const api=createApi({db,engine}),store=createDossierStore({db,now:()=>1000});
  const call=async(path,{owner='owner',method='GET',body}={})=>api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
  async function create(id='business',owner='owner'){
    const response=await call('/api/businesses',{owner,method:'POST',body:{record:record(id)}});assert.equal(response.status,201);return (await response.json()).business;
  }
  async function run(id='business',runId='run',owner='owner'){
    await db.prepare("UPDATE jobs SET status='running',token='job-token',started_at=1 WHERE owner_id=? AND business_id=? AND stage=1").bind(owner,id).run();
    await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,lease_token,lease_expires,request_limit,token_limit,created_at,updated_at) VALUES(?,?,?,?,?,'running','lease',10000,1000,8000000,1,1)").bind(runId,owner,id,'brief','job-token').run();
    return {runId,ownerId:owner,businessId:id,leaseToken:'lease'};
  }
  async function publish(id='business',runId='run',owner='owner'){
    await db.prepare("UPDATE pmf_runs SET status='complete' WHERE id=?").bind(runId).run();
    await db.prepare("UPDATE jobs SET status='complete',token='publication-fence' WHERE owner_id=? AND business_id=? AND stage=1").bind(owner,id).run();
    await db.prepare('INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?,?,1,?,?,?,?)').bind(owner,id,'gemini','2026-12-08T18:00:00Z',JSON.stringify([{id:1,name:'Saved offer',score:80}]),'[1]').run();
    await db.prepare('INSERT INTO stage_metadata(owner_id,business_id,stage,metadata_json) VALUES(?,?,1,?)').bind(owner,id,JSON.stringify({dossierRunId:runId})).run();
  }
  return {db,api,store,call,create,run,publish,get calls(){return calls;},close:()=>db.close()};
}

test('report JSON and saved PDF are isolated to their owner and published run without generation on reads',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.create();await f.create('business','other');const context=await f.run();await f.store.save({...context,dossier:dossier(),pdf});
  for(const suffix of ['report','pdf'])assert.equal((await f.call('/api/businesses/business/plans/1/'+suffix)).status,404,'Draft artifacts are not yet published');
  assert.equal((await f.call('/api/workspace')).status,200);assert.equal(f.calls,0);
  await f.publish();let response=await f.call('/api/businesses/business/plans/1/report');assert.equal(response.status,200);const document=await response.json();assert.deepEqual(document.report,dossier());assert.equal(document.metadata.pageCount,24);
  response=await f.call('/api/businesses/business/plans/1/pdf');assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/pdf');assert.match(response.headers.get('content-disposition'),/^attachment; filename="BusinessEngine-business-plan-001.pdf"$/);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual(new Uint8Array(await response.arrayBuffer()),pdf);
  for(const suffix of ['report','pdf']){assert.equal((await f.call('/api/businesses/business/plans/1/'+suffix,{owner:'other'})).status,404);assert.equal((await f.call('/api/businesses/business/plans/1/'+suffix,{owner:''})).status,401);assert.equal((await f.call('/api/businesses/business/plans/2/'+suffix)).status,404);}
  response=await f.call('/api/workspace');const idea=(await response.json()).businesses[0].results[1].ideas[0];assert.equal(idea.report.status,'ready');assert.equal(idea.report.pageCount,24);assert.equal(idea.report.pdfUrl,'/api/businesses/business/plans/1/pdf');assert.equal(Object.hasOwn(idea.report,'sections'),false);assert.equal(Object.hasOwn(idea.report,'pdf_bytes'),false);assert.equal(f.calls,0);
});

test('stale run, publication marker, selected output, and reset cannot expose a saved document',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.create();const context=await f.run();await f.store.save({...context,dossier:dossier(),pdf});await f.publish();
  const route='/api/businesses/business/plans/1/pdf';assert.equal((await f.call(route)).status,200);
  await f.db.prepare("UPDATE pmf_runs SET status='superseded' WHERE id='run'").run();assert.equal((await f.call(route)).status,404);
  await f.db.prepare("UPDATE pmf_runs SET status='complete' WHERE id='run'").run();await f.db.prepare("UPDATE stage_metadata SET metadata_json='{}'").run();assert.equal((await f.call(route)).status,404);
  await f.db.prepare('UPDATE stage_metadata SET metadata_json=?').bind(JSON.stringify({dossierRunId:'run'})).run();await f.db.prepare("UPDATE stage_outputs SET ideas_json='[]'").run();assert.equal((await f.call(route)).status,404);
  await f.db.prepare('UPDATE stage_outputs SET ideas_json=?').bind(JSON.stringify([{id:1,name:'Saved offer',report:{status:'ready',pdfUrl:'https://external.example'}}])).run();
  let response=await f.call('/api/workspace');let project=(await response.json()).businesses[0];assert.match(project.results[1].ideas[0].report.pdfUrl,/^\/api\//);
  project.params.notes='A changed project brief';response=await f.call('/api/businesses/business',{method:'PUT',body:{record:project,expectedRevision:project.revision}});assert.equal(response.status,200);assert.deepEqual((await response.json()).business.results,{});assert.equal((await f.call(route)).status,404);assert.equal(f.calls,0);
});

test('only the current worker lease and job token can save artifacts, and invalid or oversized files fail',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.create();const context=await f.run();
  await assert.rejects(f.store.save({...context,leaseToken:'stale',dossier:dossier(),pdf}),error=>error.name==='AbortError');
  for(const input of [{dossier:{...dossier(),pageCount:0},pdf},{dossier:{...dossier(),pageCount:-1},pdf},{dossier:{...dossier(),ideaId:101},pdf},{dossier:{...dossier(),provider:'simulation'},pdf},{dossier:dossier(),pdf:new TextEncoder().encode('not a PDF')}])await assert.rejects(f.store.save({...context,...input}));
  const oversized=new Uint8Array(1900001);oversized.set(new TextEncoder().encode('%PDF-'));await assert.rejects(f.store.save({...context,dossier:dossier(),pdf:oversized}),/storage limit/);
  await f.store.save({...context,dossier:dossier(),pdf});assert.deepEqual(await f.store.load({...context,ideaId:1}),dossier());assert.equal(await f.store.load({...context,ownerId:'other',ideaId:1}),null);
  await f.db.prepare("UPDATE pmf_runs SET lease_expires=500 WHERE id='run'").run();await assert.rejects(f.store.save({...context,dossier:dossier(2),pdf}),error=>error.name==='AbortError');await f.db.prepare("UPDATE pmf_runs SET lease_expires=10000 WHERE id='run'").run();
  await f.db.prepare("UPDATE jobs SET token='new-token' WHERE stage=1").run();await assert.rejects(f.store.save({...context,dossier:dossier(2),pdf}),error=>error.name==='AbortError');
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,1);
});

test('stored artifacts survive a SQLite restart and project deletion cascades them',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'business-dossiers-'));const filename=join(directory,'reports.sqlite');let f=await fixture(filename);t.after(async()=>{f.close();await rm(directory,{recursive:true,force:true});});await f.create();const context=await f.run();await f.store.save({...context,dossier:dossier(),pdf});await f.publish();f.close();
  f=await fixture(filename);let response=await f.call('/api/businesses/business/plans/1/pdf');assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),pdf);
  const project=(await (await f.call('/api/workspace')).json()).businesses[0];response=await f.call('/api/businesses/business',{method:'DELETE',body:{expectedRevision:project.revision}});assert.equal(response.status,200);assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,0);assert.equal((await f.call('/api/businesses/business/plans/1/pdf')).status,404);
});

test('Munito documents retain their provider and model when persisted and loaded',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.create();const context=await f.run();
  const document={...dossier(),provider:'munito',model:'qwen/qwen3.8-27b'};
  assert.deepEqual(await f.store.save({...context,dossier:document,pdf}),{ideaId:1,pageCount:24,generatedAt:document.generatedAt,provider:'munito',model:document.model});
  assert.deepEqual(await f.store.load({...context,ideaId:1}),document);
  assert.deepEqual(new Uint8Array((await f.db.prepare('SELECT pdf_bytes FROM plan_dossiers').first()).pdf_bytes),pdf);
});

test('installed databases migrate page-count constraints without changing PDFs, JSON or ownership',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'business-dossier-pages-')),filename=join(directory,'reports.sqlite');let f=await fixture(filename);t.after(async()=>{f.close();await rm(directory,{recursive:true,force:true});});await f.create();const context=await f.run();await f.store.save({...context,dossier:dossier(),pdf});
 // Recreate the actual old constraint, then reopen through the deployment adapter.
 await f.db.exec(readFileSync(new URL('../server/migrate-munito.sql',import.meta.url),'utf8'));f.close();f=await fixture(filename);
 assert.deepEqual(await f.store.load({...context,ideaId:1}),dossier());assert.deepEqual(new Uint8Array((await f.db.prepare('SELECT pdf_bytes FROM plan_dossiers WHERE idea_id=1').first()).pdf_bytes),pdf);
 await f.store.save({...context,dossier:{...dossier(2),pageCount:37},pdf});await f.store.save({...context,dossier:{...dossier(3),pageCount:12},pdf});
 assert.equal((await f.store.load({...context,ideaId:2})).pageCount,37);assert.equal((await f.store.load({...context,ideaId:3})).pageCount,12);
 f.close();f=await fixture(filename);assert.equal((await f.store.load({...context,ideaId:2})).pageCount,37);assert.equal((await f.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
});
