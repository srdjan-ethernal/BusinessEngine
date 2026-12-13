import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createProjectInsights,checkpointLabel} from '../server/project-insights.mjs';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';

function fixture(database=':memory:'){
  let time=Date.UTC(2026,11,13,10),generated=0;const db=openSqliteDatabase(database);
  const engine={...simulation,generateStage(...args){generated++;return simulation.generateStage(...args);},async enrichBusiness(record,owner){
    const runs=(await db.prepare("SELECT id,stage FROM pmf_runs WHERE owner_id=? AND business_id=? AND status!='superseded'").bind(owner,record.id).all()).results;
    for(const r of runs)Object.assign(record.phases[r.stage-1],{runId:r.id,live:true,provider:'openai'});return record;
  }};
  const api=createApi({db,engine,insights:createProjectInsights({db,now:()=>time}),now:()=>time,durations:[1e9,1e9,1e9,1e9]});
  const call=async(path,method='GET',body,owner='team-one')=>{const response=await api.fetch(new Request('https://example.test/api/businesses/pilot-project/'+path,{method,headers:{Origin:'https://example.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,'trusted-user');return {response,data:response.headers.get('content-type')?.includes('json')?await response.json():await response.arrayBuffer()};};
  async function seed(owner='team-one'){
    const response=await api.fetch(new Request('https://example.test/api/businesses',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({record:{id:'pilot-project',created:true,params:{name:'Private pilot',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineering team',planCount:1}}})}),owner);assert.equal(response.status,201);
  }
  async function run(owner='team-one',id='current-run'){
    await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at,stage) VALUES(?,?,?,?,?,'paused',100,100000,?,?,1)").bind(id,owner,'pilot-project','brief','job',time,time).run();
    for(const [key,data] of [['research:0',{findings:['Accepted finding'],sources:[{id:'S1',url:'https://example.org',title:'Evidence'}]}],['plans:0',{plans:[{id:1,name:'Pilot plan'}]}],['dossier:1:0:chapter:market',{sections:[{title:'Market',body:'Accepted market draft'}]}],['dossier:1:0:chapter:market:draft',{secret:'Unvalidated response'}],['research:0:search',{secret:'Search raw body'}]]){
      await db.prepare('INSERT INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) VALUES(?,?,?,?)').bind(id,key,JSON.stringify({version:1,model:'test-model',data}),time).run();
    }
    await db.prepare("INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) VALUES(?,?,?,1,'{}',?,1,?,'openai','test-model')").bind(id,owner,'pilot-project',new TextEncoder().encode('%PDF-1.4 saved test'),new Date(time).toISOString()).run();
  }
  return {db,call,seed,run,processDue:()=>api.processDue(),get generated(){return generated;},advance(ms){time+=ms;}};
}

test('explicit pilot observations are idempotent, scoped and attributed by the host',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();f.advance(120000);
  const observation={id:'pilot-useful-001',kind:'useful_result',stage:1,minutes:0,note:'Found a critical assumption',usage:'internal_pilot'};
  let result=await f.call('pilot/events','POST',observation);assert.equal(result.response.status,201,JSON.stringify(result.data));assert.equal(result.data.pilot.timeToUsefulResultMs,120000);assert.equal(result.data.pilot.events[0].actorId,'trusted-user');
  assert.equal((await f.call('pilot/events','POST',observation)).response.status,200);
  assert.equal((await f.call('pilot/events','POST',{...observation,note:'Different content'})).response.status,409);
  assert.equal((await f.call('pilot/events','POST',{...observation,actorId:'forged-user'})).response.status,400);
  assert.equal((await f.call('pilot/events','POST',{...observation,id:'invalid-usage-001',usage:'verified_customer'})).response.status,400);
  assert.equal((await f.call('pilot/events','POST',{id:'pilot-help-001',kind:'manual_intervention',stage:2,minutes:15,note:'Helped interpret an assumption'})).response.status,201);
  assert.equal((await f.call('pilot/events','POST',{id:'pilot-help-002',kind:'manual_intervention',stage:2,minutes:-1})).response.status,400);
  result=await f.call('insights');assert.equal(result.data.pilot.events.length,2);assert.equal(result.data.pilot.manualHelpMinutes,15);assert.equal(result.data.pilot.manualInterventions,1);assert.equal(result.data.pilot.usageCounts.internal_pilot,1);
  assert.equal((await f.call('insights','GET',undefined,'another-team')).response.status,404);
  await f.seed('another-team');assert.equal((await f.call('insights','GET',undefined,'another-team')).data.pilot.events.length,0);
  assert.equal((await f.call('pilot/export')).data.pilot.events.length,2);assert.equal(f.generated,0);
});

test('reading accepted drafts and validated PDFs before stage completion never calls AI or exposes rejected payloads',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();await f.run();
  const list=await f.call('saved-work');assert.equal(list.response.status,200);assert.equal(list.data.total,4);assert.ok(list.data.items.every(x=>!x.key?.endsWith(':draft')&&!x.key?.endsWith(':search')));
  const artifact=await f.call('saved-work/artifact?runId=current-run&key=research%3A0');assert.equal(artifact.response.status,200);assert.equal(artifact.data.data.findings[0],'Accepted finding');assert.match(artifact.data.status,/draft/);
  assert.equal((await f.call('saved-work/artifact?runId=current-run&key=research%3A0%3Asearch')).response.status,404);
  assert.equal((await f.call('saved-work/artifact?runId=current-run&ideaId=1')).response.status,200);
  assert.equal((await f.call('saved-work/artifact?runId=current-run&ideaId=1','GET',undefined,'other')).response.status,404);
  assert.equal((await f.call('saved-work?offset=-1')).response.status,400);
  const insight=await f.call('insights');assert.equal(insight.data.activity[0].acceptedCheckpoints,3);assert.equal(insight.data.activity[0].lastCheckpoint.label,'Plan 1 · chapter market');
  for(let i=0;i<3;i++)await f.call('insights');assert.equal(f.generated,0);assert.equal((await f.call('pilot/export')).data.pilot.events.length,0);
  await f.db.prepare("UPDATE pmf_runs SET status='superseded' WHERE id='current-run'").run();
  assert.equal((await f.call('saved-work/artifact?runId=current-run&ideaId=1')).response.status,404);
});

test('pilot observations survive database reopen, archived projects are read-only and deletion cascades',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'business-pilot-')),path=join(dir,'db.sqlite');
  let f=fixture(path);t.after(async()=>{f.db.close();await rm(dir,{recursive:true,force:true});});await f.seed();await f.call('pilot/events','POST',{id:'pilot-observation-01',kind:'decision',stage:1,note:'Keep one candidate'});f.db.close();
  f=fixture(path);assert.equal((await f.call('pilot/export')).data.pilot.decisions,1);
  await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',123) WHERE owner_id='team-one'").run();
  assert.equal((await f.call('pilot/events','POST',{id:'pilot-observation-02',kind:'decision',stage:1})).response.status,409);
  assert.equal((await f.call('pilot/export')).response.status,200);
  await f.db.prepare("DELETE FROM businesses WHERE owner_id='team-one'").run();assert.equal((await f.db.prepare('SELECT count(*) AS n FROM project_pilot_events').first()).n,0);
});

test('checkpoint labels only accept recognized durable work, never recovery/search/raw task names',()=>{
  for(const key of ['research:0:search','dossier:1:0:chapter:market:draft','dossier:1:0:recovery','private-api-key=example','constructor'])assert.equal(checkpointLabel(key),null);
  assert.equal(checkpointLabel('gtm:strategy:3'),'Candidate 3 · GTM strategy');
});

test('stage timestamps record actual transitions atomically and retrying an observation after completion stays idempotent',async t=>{
  const f=fixture();t.after(()=>f.db.close());await f.seed();f.advance(120000);
  const before=(await f.call('insights')).data.pilot;assert.equal(before.stages[0].startedAt,null);
  const observation={id:'before-stage-observation',kind:'decision',stage:1,usage:'internal_pilot'};
  await f.call('pilot/events','POST',observation);
  await f.call('stages/1/start','POST',{});await f.call('stages/1/start','POST',{});
  let pilot=(await f.call('pilot/export')).data.pilot;assert.equal(pilot.transitions.length,1);assert.equal(pilot.stages[0].startedAt-before.createdAt,120000);
  f.advance(2000);await f.call('stages/1/pause','POST',{});await f.call('stages/1/pause','POST',{});
  f.advance(2000);await f.call('stages/1/start','POST',{});f.advance(1e9);await f.processDue();
  pilot=(await f.call('pilot/export')).data.pilot;assert.deepEqual(pilot.transitions.map(e=>e.kind),['started','paused','started','completed']);assert.ok(pilot.stages[0].completedAt>pilot.stages[0].startedAt);assert.equal(pilot.source,'simulation');
  assert.equal((await f.call('pilot/events','POST',observation)).response.status,200);
  await f.call('pilot/events','POST',{id:'after-stage-observation',kind:'experiment_completed',stage:1,usage:'customer_project'});
  pilot=(await f.call('pilot/export')).data.pilot;assert.equal(pilot.events.find(e=>e.id==='after-stage-observation').usage,'simulation');assert.equal(pilot.usageCounts.simulation,1);assert.equal(pilot.completedExperiments,1);
});
