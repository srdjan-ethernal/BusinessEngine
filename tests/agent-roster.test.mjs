import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as simulation from '../server/engine.mjs';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {PMF_AGENT_COUNT,PMF_TOTAL_TASKS,pmfWorkTotal} from '../server/live-pmf.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const originalIds=['technical','robotics','research','pmf','product','market','finance','economics','vc','angel','government','exit','gtm','marketing','sales','pricing','content','partnerships','legal','operations','delivery','support','data','risk'];
const activeIds=originalIds.filter(id=>!['robotics','government'].includes(id));
const record=(id='roster-project')=>({id,created:true,activeStep:1,params:{name:'Robotics integration',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia',advantages:'Engineering team',linkedin:'',website:'',notes:'Measured manufacturing pilots'}});
const hash=value=>{let result=0;for(const character of value)result=(result*31+character.charCodeAt(0))>>>0;return result;};
const originalScore=(params,ideaId,stage,code)=>{
  // Historical seeds predate these default-valued fields added by API hydration.
  const originalParams={...params};if(originalParams.innovationLevel==='standard')delete originalParams.innovationLevel;if(originalParams.ideaDiversity==='balanced')delete originalParams.ideaDiversity;if(originalParams.planCount===100)delete originalParams.planCount;
  return 62+hash(hash(JSON.stringify(originalParams))+'|'+(ideaId-1)+'|'+stage+'|'+(Number(code.slice(1))-1))%370/10;
};
const generatedOutput=()=>({stage:1,provider:'openai',ideas:Array.from({length:100},(_,index)=>({id:index+1,name:'Current plan '+(index+1),score:80})),selectedIds:Array.from({length:50},(_,index)=>index+1),evaluations:Object.fromEntries(Array.from({length:100},(_,index)=>[index+1,simulation.agentDefinitions.map(agent=>({...agent,score:80,provider:'openai',reasoning:'A saved assessment for the current team',evidence:['Recorded source evidence'],next:'Validate the pilot with customers.'}))]))});

function fixture(run){
  const db=openSqliteDatabase(':memory:');let calls=0;
  const runtime=createRuntimeEngine({db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},documentVersion:0,simulation,client:{ready:true},heartbeatMs:100000,livePmf:{async run(...args){calls++;return run?run(...args):generatedOutput();}}});
  const api=createApi({db,engine:runtime,durations:[10,10,10,10]});
  return {db,runtime,api,get calls(){return calls;},async close(){await runtime.close();db.close();},async call(path,method='GET',body){const response=await api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');return {status:response.status,body:await response.json()};},async create(id='roster-project'){const response=await this.call('/api/businesses','POST',{record:record(id)});assert.equal(response.status,201);return response.body.business;},async start(id='roster-project'){const response=await this.call(`/api/businesses/${id}/stages/1/start`,'POST',{});assert.equal(response.status,200);return response.body.business;},async project(id='roster-project'){return (await this.call('/api/workspace')).body.businesses.find(project=>project.id===id);}};
}
async function paidCheckpoint(ctx){const reservationId=await ctx.reserveRequest({estimatedInputTokens:100,maxOutputTokens:100});await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80});await ctx.save('concepts',{version:1,data:{saved:true}});}

test('active roster removes only two roles and retains every remaining deterministic score and code',()=>{
  assert.deepEqual(simulation.agentDefinitions.map(agent=>agent.id),activeIds);assert.equal(PMF_AGENT_COUNT,22);assert.equal(PMF_TOTAL_TASKS,749);assert.equal(pmfWorkTotal(24),269);assert.equal(pmfWorkTotal(22,1),749);
  const project=record(),first=simulation.generateStage(project,1);assert.equal(Object.values(first.evaluations).flat().length,2200);
  for(const idea of first.ideas){const ratings=first.evaluations[idea.id];assert.equal(ratings.length,22);for(const rating of ratings){assert.equal(rating.code,'A'+String(originalIds.indexOf(rating.id)+1).padStart(2,'0'));assert.equal(rating.score,originalScore(project.params,idea.id,1,rating.code));}assert.equal(idea.score,Math.round(ratings.reduce((sum,rating)=>sum+rating.score,0)/22*10)/10);}
  const chosen=first.ideas[0];project.results={1:{provider:'openai',ideas:[chosen],selectedIds:[chosen.id]}};
  for(const stage of [2,3,4]){const output=simulation.generateStage(project,stage);assert.equal(output.evaluations[chosen.id].length,22);for(const rating of output.evaluations[chosen.id])assert.equal(rating.score,originalScore(project.params,chosen.id,stage,rating.code));project.results[stage]=output;}
});

test('new live work publishes derived roster counts and stores the exact active agent IDs',async t=>{
  const f=fixture(async(_,ctx)=>{await ctx.report({phase:'evaluation',completed:249,evaluationsCompleted:2200,plansCompleted:100,researchCompleted:8});return generatedOutput();});t.after(()=>f.close());await f.create();await f.start();
  const capability=(await f.call('/api/config')).body.capabilities.pmf;assert.equal(capability.agentCount,22);assert.equal(capability.assessments,2200);assert.equal(capability.workTotal,249);assert.equal(f.calls,0);
  assert.equal((await f.api.processDue()).completed,1);const project=await f.project();assert.equal(project.results[1].agentCount,22);assert.equal(project.phases[0].agentCount,22);assert.equal(project.phases[0].assessments,2200);assert.equal(project.phases[0].stats.evaluationsTotal,2200);assert.equal(project.phases[0].workTotal,249);assert.equal(project.phases[0].rosterChanged,false);assert.deepEqual(JSON.parse((await f.db.prepare('SELECT config_json FROM pmf_runs').first()).config_json).agentIds,activeIds);
});

test('completed historical 24-agent snapshots retain original ratings, averages and phase counts',async t=>{
  const f=fixture();t.after(()=>f.close());
  for(const provider of ['simulation','openai','gemini']){
    const id='historical-'+provider,created=await f.create(id),ideas=Array.from({length:100},(_,index)=>({id:index+1,name:'Historical plan '+(index+1),score:71.5}));
    const ratings=originalIds.map((agentId,index)=>({id:agentId,code:'A'+String(index+1).padStart(2,'0'),name:'Historical '+agentId,score:60+index,reasoning:'Original saved assessment '+agentId,provider}));
    await f.db.batch([
      f.db.prepare("UPDATE jobs SET status='complete' WHERE owner_id='owner' AND business_id=? AND stage=1").bind(id),
      f.db.prepare('INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?,?,?,?,?,?,?)').bind('owner',id,1,provider,'2026-11-01T00:00:00Z',JSON.stringify(ideas),JSON.stringify(ideas.slice(0,50).map(idea=>idea.id))),
      ...ideas.map(idea=>f.db.prepare('INSERT INTO idea_evaluations(owner_id,business_id,stage,idea_id,ratings_json,provider,generated_at) VALUES(?,?,?,?,?,?,?)').bind('owner',id,1,idea.id,JSON.stringify(ratings),provider,'2026-11-01T00:00:00Z'))
    ]);
    if(provider!=='simulation')await f.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,config_json,completed,progress_json,request_limit,token_limit,created_at,updated_at) VALUES(?,?,?,?,?,'complete',?,?,?,?,?,?,?)").bind('old-'+provider,'owner',id,createHash('sha256').update(JSON.stringify(created.params)).digest('hex'),'old-token',JSON.stringify({provider,research:'old-model',planning:'old-model',evaluation:'old-model'}),269,JSON.stringify({phase:'complete',completed:269,total:269,plansCompleted:100,plansTotal:100,evaluationsCompleted:2400,evaluationsTotal:2400}),300,8000000,1,1).run();
    const before=await f.db.prepare('SELECT ideas_json FROM stage_outputs WHERE business_id=?').bind(id).first(),beforeRatings=(await f.db.prepare('SELECT ratings_json FROM idea_evaluations WHERE business_id=? ORDER BY idea_id').bind(id).all()).results;
    const project=await f.project(id);assert.equal(project.results[1].agentCount,24);assert.equal(project.phases[0].agentCount,24);assert.equal(project.phases[0].assessments,2400);assert.equal(project.phases[0].workTotal,269);assert.equal(project.phases[0].provider,provider);assert.equal(project.phases[0].rosterChanged,false);assert.equal(project.results[1].ideas[0].score,71.5);
    const evaluation=await f.call(`/api/businesses/${id}/evaluations/1/1`);assert.deepEqual(evaluation.body.ratings,ratings);assert.ok(evaluation.body.ratings.some(agent=>agent.id==='robotics'));assert.ok(evaluation.body.ratings.some(agent=>agent.id==='government'));
    assert.deepEqual(await f.db.prepare('SELECT ideas_json FROM stage_outputs WHERE business_id=?').bind(id).first(),before);assert.deepEqual((await f.db.prepare('SELECT ratings_json FROM idea_evaluations WHERE business_id=? ORDER BY idea_id').bind(id).all()).results,beforeRatings);
  }
  assert.equal(f.calls,0);
});

test('paused old rosters require explicit restart and keep their paid checkpoints and accounting',async t=>{
  for(const oldIds of [undefined,originalIds]){
    let invocation=0;const f=fixture(async(_,ctx)=>{invocation++;assert.equal(await ctx.load('concepts'),null);await paidCheckpoint(ctx);if(invocation===1)throw new Error('Interrupted old process');return generatedOutput();});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();
    const old=await f.db.prepare('SELECT * FROM pmf_runs').first(),snapshot=JSON.parse(old.config_json);if(oldIds)snapshot.agentIds=oldIds;else delete snapshot.agentIds;await f.db.prepare('UPDATE pmf_runs SET config_json=?,progress_json=? WHERE id=?').bind(JSON.stringify(snapshot),JSON.stringify({phase:'evaluation',completed:20,total:269,plansTotal:100,evaluationsTotal:2400}),old.id).run();
    const checkpoint=await f.db.prepare('SELECT value_json FROM pmf_checkpoints WHERE run_id=?').bind(old.id).first();let project=await f.project();assert.equal(project.phases[0].agentCount,24);assert.equal(project.phases[0].workTotal,269);assert.equal(project.phases[0].rosterChanged,true);
    await f.start();assert.equal((await f.api.processDue()).completed,0);assert.equal(f.calls,1);assert.deepEqual(await f.db.prepare('SELECT value_json FROM pmf_checkpoints WHERE run_id=?').bind(old.id).first(),checkpoint);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs WHERE id=?').bind(old.id).first()).requests,1);
    project=await f.project();assert.equal(project.phases[0].status,'paused');assert.match(project.phases[0].error,/restart/i);assert.equal((await f.call('/api/businesses/roster-project/stages/1/restart','POST',{expectedRevision:project.revision})).status,200);assert.equal((await f.api.processDue()).completed,1);project=await f.project();assert.equal(project.phases[0].agentCount,22);assert.equal(project.phases[0].rosterChanged,false);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs WHERE id=?').bind(old.id).first()).status,'superseded');assert.deepEqual(await f.db.prepare('SELECT value_json FROM pmf_checkpoints WHERE run_id=?').bind(old.id).first(),checkpoint);
  }
});

test('the current roster resumes saved paid work without repeating its checkpoint',async t=>{
  let invocation=0;const f=fixture(async(_,ctx)=>{if(++invocation===1){await paidCheckpoint(ctx);throw new Error('Interrupted');}assert.equal((await ctx.load('concepts')).data.saved,true);return generatedOutput();});t.after(()=>f.close());await f.create();await f.start();await f.api.processDue();assert.equal((await f.project()).phases[0].rosterChanged,false);await f.start();assert.equal((await f.api.processDue()).completed,1);assert.equal(f.calls,2);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
});

test('a saved 24-agent simulation keeps its original selected cohort and PMF data in the next stage',async t=>{
  const f=fixture();t.after(()=>f.close());const created=await f.create(),current=simulation.generateStage(created,1),currentSelected=new Set(current.selectedIds),selected=current.ideas.filter(idea=>!currentSelected.has(idea.id)).map(idea=>idea.id);
  assert.equal(selected.length,50);assert.ok(selected.every(id=>!currentSelected.has(id)));
  const historicalRatings=ideaId=>originalIds.map((id,index)=>({id,code:'A'+String(index+1).padStart(2,'0'),score:originalScore(created.params,ideaId,1,'A'+String(index+1).padStart(2,'0')),reasoning:'Original saved simulation assessment '+id,provider:'simulation'}));
  const ideas=current.ideas.map(idea=>({...idea,name:'Original saved offer '+idea.id,score:Math.round(historicalRatings(idea.id).reduce((sum,rating)=>sum+rating.score,0)/24*10)/10,price:9999,investment:55555,monthlyCash:777,icp:'Original customer profile',snapshotNote:'Retain original PMF data'})),encodedIdeas=JSON.stringify(ideas);
  await f.db.batch([
    f.db.prepare("UPDATE jobs SET status='complete' WHERE owner_id='owner' AND business_id='roster-project' AND stage=1"),
    f.db.prepare('INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?,?,?,?,?,?,?)').bind('owner','roster-project',1,'simulation','2026-11-01T00:00:00Z',encodedIdeas,JSON.stringify(selected)),
    ...ideas.map(idea=>f.db.prepare('INSERT INTO idea_evaluations(owner_id,business_id,stage,idea_id,ratings_json,provider,generated_at) VALUES(?,?,?,?,?,?,?)').bind('owner','roster-project',1,idea.id,JSON.stringify(historicalRatings(idea.id)),'simulation','2026-11-01T00:00:00Z'))
  ]);
  const saved=await f.project();assert.equal(saved.results[1].agentCount,24);assert.equal((await f.call('/api/businesses/roster-project/stages/2/start','POST',{expectedRevision:saved.revision})).status,200);await new Promise(resolve=>setTimeout(resolve,15));await f.api.processDue();const project=await f.project(),next=project.results[2];
  assert.equal(next.ideas.length,50);assert.deepEqual([...next.ideas.map(idea=>idea.id)].sort((a,b)=>a-b),[...selected].sort((a,b)=>a-b));assert.equal(next.agentCount,22);assert.equal(next.selectedIds.length,25);
  for(const idea of next.ideas){const previous=ideas.find(saved=>saved.id===idea.id);for(const field of ['name','score','price','investment','monthlyCash','icp','snapshotNote'])assert.equal(idea[field],previous[field]);const evaluation=await f.call(`/api/businesses/roster-project/evaluations/2/${idea.id}`);assert.equal(evaluation.body.ratings.length,22);assert.ok(evaluation.body.ratings.every(rating=>activeIds.includes(rating.id)&&rating.score===originalScore(created.params,idea.id,2,rating.code)));}
  assert.equal((await f.db.prepare("SELECT ideas_json FROM stage_outputs WHERE business_id='roster-project' AND stage=1").first()).ideas_json,encodedIdeas);assert.equal(f.calls,0);
});
