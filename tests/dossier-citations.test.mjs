import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createDossierStore} from '../server/dossier-store.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const project={id:'citation-project',created:true,params:{name:'A source-grounded proposal',industry:'Industrial services',capital:100000,roi:18,region:'Europe',advantages:'Experienced operators',linkedin:'',website:'',notes:'A regional pilot'}};
const shared={id:'S001',url:'https://shared.example/industry-evidence',title:'Shared industry evidence'};
const bytes=new TextEncoder().encode('%PDF-1.7\n'+('Stored PDF test bytes '.repeat(10))+'\n%%EOF');
async function fixture(){
  const db=openSqliteDatabase(':memory:');let generations=0;
  const api=createApi({db,engine:{generateStage(){generations++;throw new Error('Reads must not generate.');},isBackgroundStage:stage=>stage===1,capabilities:()=>({pmf:{provider:'gemini',ready:true}})}});
  const store=createDossierStore({db,now:()=>1000});
  const call=async(path,{owner='owner',method='GET',body}={})=>api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
  async function publish(owner='owner'){
    const created=await call('/api/businesses',{owner,method:'POST',body:{record:project}});assert.equal(created.status,201);
    await db.prepare("UPDATE jobs SET status='running',token='job-token' WHERE owner_id=? AND business_id=? AND stage=1").bind(owner,project.id).run();
    const runId='run-'+owner;
    await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,lease_token,lease_expires,request_limit,token_limit,created_at,updated_at) VALUES(?,?,?,?,?,'running','lease',10000,1000,12000000,1,1)").bind(runId,owner,project.id,'brief','job-token').run();
    for(const ideaId of [1,2]){
      const source={id:'P'+String(ideaId).padStart(3,'0')+'S01',url:'https://'+owner+'.example/proposal-'+ideaId,title:'Evidence for '+owner+' idea '+ideaId};
      await store.save({runId,ownerId:owner,businessId:project.id,leaseToken:'lease',pdf:bytes,dossier:{version:1,ideaId,title:'A detailed plan',pageCount:24,generatedAt:'2026-12-08T18:00:00Z',provider:'gemini',model:'saved-model',sections:[],sources:[shared,source]}});
    }
    await db.prepare("UPDATE pmf_runs SET status='complete' WHERE id=?").bind(runId).run();
    await db.prepare("UPDATE jobs SET status='complete' WHERE owner_id=? AND business_id=? AND stage=1").bind(owner,project.id).run();
    await db.prepare('INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?,?,1,?,?,?,?)').bind(owner,project.id,'gemini','2026-12-08T18:00:00Z',JSON.stringify([{id:1,name:'First saved offer',score:80},{id:2,name:'Second saved offer',score:80}]),'[1]').run();
    await db.prepare('INSERT INTO stage_metadata(owner_id,business_id,stage,metadata_json) VALUES(?,?,1,?)').bind(owner,project.id,JSON.stringify({dossierRunId:runId,research:{sources:[shared],findings:[],coverageLimit:'Shared public sources only; proposal-specific sources are stored in its detailed report.'}})).run();
    for(const ideaId of [1,2])await db.prepare('INSERT INTO idea_evaluations(owner_id,business_id,stage,idea_id,ratings_json,provider,generated_at) VALUES(?,?,1,?,?,?,?)').bind(owner,project.id,ideaId,JSON.stringify([{id:'technical',score:80,reasoning:'A saved assessment with cited source evidence.',sourceIds:['S001','P'+String(ideaId).padStart(3,'0')+'S01']}]),'gemini','2026-12-08T18:00:00Z').run();
  }
  return {db,call,publish,get generations(){return generations;},close:()=>db.close()};
}

test('PMF evaluation responses include shared and current proposal citations without loading other reports',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.publish();await f.publish('other');
  const route='/api/businesses/citation-project/evaluations/1/1';
  let response=await f.call(route);assert.equal(response.status,200);const owner=await response.json();
  assert.deepEqual(owner.research.sources.map(source=>source.id),['S001','P001S01']);
  assert.equal(owner.research.sources.find(source=>source.id==='P001S01').url,'https://owner.example/proposal-1');
  assert.equal(JSON.stringify(owner).includes('proposal-2'),false);assert.equal(JSON.stringify(owner).includes('other.example'),false);
  assert.deepEqual(owner.ratings[0].sourceIds,['S001','P001S01']);
  response=await f.call(route,{owner:'other'});const other=await response.json();
  assert.equal(other.research.sources.find(source=>source.id==='P001S01').url,'https://other.example/proposal-1');assert.equal(JSON.stringify(other).includes('owner.example'),false);
  assert.equal((await f.call(route,{owner:'outsider'})).status,404);assert.equal((await f.call(route,{owner:''})).status,401);
  const workspace=await (await f.call('/api/workspace')).json();assert.deepEqual(workspace.businesses[0].results[1].research.sources,[shared],'Workspace research must remain compact rather than collecting every proposal source');
  assert.equal(f.generations,0);
});

test('unpublished or superseded dossier sources cannot appear in evaluation responses',async t=>{
  const f=await fixture();t.after(()=>f.close());await f.publish();const route='/api/businesses/citation-project/evaluations/1/1';
  assert.ok((await (await f.call(route)).json()).research.sources.some(source=>source.id==='P001S01'));
  await f.db.prepare("UPDATE pmf_runs SET status='superseded' WHERE id='run-owner'").run();
  let response=await (await f.call(route)).json();assert.equal(response.research,undefined);assert.equal(JSON.stringify(response).includes('owner.example'),false);
  await f.db.prepare("UPDATE pmf_runs SET status='complete' WHERE id='run-owner'").run();
  await f.db.prepare("UPDATE stage_metadata SET metadata_json='{}' WHERE owner_id='owner'").run();
  response=await (await f.call(route)).json();assert.equal(response.research,undefined);
  await f.db.prepare('UPDATE stage_metadata SET metadata_json=? WHERE owner_id=?').bind(JSON.stringify({dossierRunId:'run-owner',research:{sources:[shared]}}),'owner').run();
  await f.db.prepare("UPDATE jobs SET status='paused' WHERE owner_id='owner' AND stage=1").run();
  response=await (await f.call(route)).json();assert.equal(response.research,undefined);assert.equal(f.generations,0);
});
