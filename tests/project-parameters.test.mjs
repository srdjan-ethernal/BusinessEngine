import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';
import {canonicalBrief,ideationSettings,publicIdeationKeywords,INNOVATION_LEVELS,IDEA_DIVERSITIES,projectAgentIds} from '../server/project-parameters.mjs';

const record=(overrides={})=>({id:'parameter-project',created:true,params:{name:'A new business',industry:'Healthcare services',capital:100000,roi:18,region:'Serbia',advantages:'Experienced founder',linkedin:'',website:'',notes:'A small pilot',...overrides}});
const output=()=>({stage:1,provider:'openai',ideas:[{id:1,name:'Saved business idea',score:80}],selectedIds:[1],evaluations:{1:[{id:'technical',score:80,reasoning:'Saved assessment'}]}});
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
function fixture(run){
  const db=openSqliteDatabase(':memory:');let calls=0;
  const runtime=createRuntimeEngine({db,documentVersion:0,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,client:{ready:true},heartbeatMs:100000,livePmf:{async run(...args){calls++;return run?run(...args):output();}}});
  const api=createApi({db,engine:runtime,durations:[10,10,10,10]});
  return {db,runtime,api,get calls(){return calls;},async close(){await runtime.close();db.close();},async call(path,method='GET',body){const response=await api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');return {status:response.status,body:await response.json()};},async create(params={}){const response=await this.call('/api/businesses','POST',{record:record(params)});assert.equal(response.status,201,JSON.stringify(response.body));return response.body.business;},async start(){const response=await this.call('/api/businesses/parameter-project/stages/1/start','POST',{});assert.equal(response.status,200);return response.body.business;},async project(){return (await this.call('/api/workspace')).body.businesses[0];},async save(project){return this.call('/api/businesses/parameter-project','PUT',{record:project,expectedRevision:project.revision});}};
}

test('free-text industry and new-project defaults are accepted while invalid enums and long industries fail',async t=>{
  const f=fixture();t.after(()=>f.close());const input=record();delete input.params.region;const created=await f.call('/api/businesses','POST',{record:input});assert.equal(created.status,201);assert.equal(created.body.business.params.region,'Europe');assert.equal(created.body.business.params.industry,'Healthcare services');assert.equal(created.body.business.params.innovationLevel,'standard');assert.equal(created.body.business.params.ideaDiversity,'balanced');
  for(const params of [{industry:'x'.repeat(121)},{innovationLevel:'unknown'},{innovationLevel:null},{ideaDiversity:'WIDE'},{ideaDiversity:3}]){const invalid=record(params);invalid.id='invalid-project';assert.equal((await f.call('/api/businesses','POST',{record:invalid})).status,400);}
});

test('an omitted market during update retains the existing region',async t=>{
  const f=fixture();t.after(()=>f.close());const project=await f.create();delete project.params.region;const saved=await f.save(project);assert.equal(saved.status,200);assert.equal(saved.body.business.params.region,'Serbia');
});

test('review agents are a validated project selection and normalize to catalogue order',async t=>{
  const f=fixture();t.after(()=>f.close());const project=await f.create({agentIds:['legal','finance']});assert.deepEqual(project.params.agentIds,['finance','legal']);assert.equal(project.phases[0].agentCount,2);assert.equal(project.phases[0].assessments,200);
  delete project.params.agentIds;assert.deepEqual((await f.save(project)).body.business.params.agentIds,['finance','legal']);
  for(const agentIds of [[],['unknown'],['robotics'],['government'],['finance','finance'],'finance',null,[1]]){
    const invalid=record({agentIds});invalid.id='invalid-agents';assert.equal((await f.call('/api/businesses','POST',{record:invalid})).status,400);
    assert.throws(()=>projectAgentIds({agentIds}));
  }
  const ids=simulation.agentDefinitions.map(agent=>agent.id);assert.deepEqual(projectAgentIds({}),ids);
  assert.deepEqual(canonicalBrief({...record().params,agentIds:[...ids].reverse()}),canonicalBrief(record().params));
  assert.deepEqual(canonicalBrief({...record().params,agentIds:['legal','finance']}).agentIds,['finance','legal']);
});

test('default all-agent normalization retains paid checkpoints, while a different panel resets the run',async t=>{
  const f=fixture(async(_,ctx)=>{await ctx.save('paid-research',{retained:true});throw new Error('Paused');});t.after(()=>f.close());
  await f.create();await f.start();await f.api.processDue();const before=await f.db.prepare('SELECT * FROM pmf_runs').first(),job=await f.db.prepare('SELECT token FROM jobs WHERE stage=1').first();
  let project=await f.project();project.params.agentIds=simulation.agentDefinitions.map(agent=>agent.id).reverse();assert.equal((await f.save(project)).status,200);
  assert.deepEqual(await f.db.prepare('SELECT token FROM jobs WHERE stage=1').first(),job);assert.equal((await f.project()).phases[0].runId,before.id);
  project=await f.project();project.params.agentIds=['finance'];assert.equal((await f.save(project)).status,200);assert.ok((await f.project()).phases.every(phase=>phase.status==='idle'));
  assert.equal((await f.db.prepare('SELECT status FROM pmf_runs WHERE id=?').bind(before.id).first()).status,'superseded');
  assert.ok(await f.db.prepare("SELECT value_json FROM pmf_checkpoints WHERE run_id=? AND task_key='paid-research'").bind(before.id).first());
});

test('a selected review panel resumes the same run and keeps its paid checkpoint',async t=>{
  let calls=0;
  const f=fixture(async(_,ctx)=>{if(++calls===1){const reservationId=await ctx.reserveRequest({estimatedInputTokens:10,maxOutputTokens:20});await ctx.recordUsage({reservationId,inputTokens:10,outputTokens:20,totalTokens:30});await ctx.save('paid-research',{retained:true});throw new Error('Paused');}assert.equal((await ctx.load('paid-research')).retained,true);const result=output();result.evaluations[1]=simulation.agentDefinitions.filter(agent=>['finance','legal'].includes(agent.id)).map(agent=>({...agent,score:80,reasoning:'Saved assessment'}));return result;});t.after(()=>f.close());
  await f.create({agentIds:['legal','finance']});await f.start();await f.api.processDue();const before=await f.db.prepare('SELECT * FROM pmf_runs').first();
  const paused=await f.project();assert.equal(paused.phases[0].agentCount,2);assert.equal(paused.phases[0].rosterChanged,false);assert.deepEqual(JSON.parse(before.config_json).agentIds,['finance','legal']);
  await f.start();assert.equal((await f.api.processDue()).completed,1);const after=await f.db.prepare('SELECT * FROM pmf_runs').first();assert.equal(after.id,before.id);assert.equal(after.requests,1);assert.equal(after.tokens,30);assert.equal((await f.project()).phases[0].agentCount,2);
});

test('plan count is a validated saved parameter, defaults to100 and omitted updates retain the chosen count',async t=>{
  const f=fixture();t.after(()=>f.close());let project=await f.create({planCount:13});assert.equal(project.params.planCount,13);
  delete project.params.planCount;assert.equal((await f.save(project)).body.business.params.planCount,13);
  for(const value of [0,-1,101,1.5,'1',null]){
    const invalid=record({planCount:value});invalid.id='invalid-count';assert.equal((await f.call('/api/businesses','POST',{record:invalid})).status,400);
  }
  project=await f.project();project.params.planCount=1;assert.equal((await f.save(project)).body.business.params.planCount,1);
  assert.deepEqual(canonicalBrief({...record().params,planCount:100}),canonicalBrief(record().params));
});

test('changing plan count resets results and prevents the old paid run from continuing',async t=>{
  const f=fixture(async(_,ctx)=>{await ctx.save('old-plan',{retained:true});throw new Error('Interrupted');});t.after(()=>f.close());
  await f.create();await f.start();await f.api.processDue();const run=await f.db.prepare('SELECT * FROM pmf_runs').first();
  const project=await f.project();assert.equal(project.params.planCount,100);project.params.planCount=1;
  assert.equal((await f.save(project)).status,200);assert.ok((await f.project()).phases.every(phase=>phase.status==='idle'));
  assert.equal((await f.db.prepare('SELECT status FROM pmf_runs WHERE id=?').bind(run.id).first()).status,'superseded');assert.deepEqual((await f.project()).results,{});
});

test('normalizing legacy default fields preserves paid run identity, checkpoints and completed history',async t=>{
  let invocation=0;const f=fixture(async(_,ctx)=>{if(++invocation===1){const reservationId=await ctx.reserveRequest({estimatedInputTokens:10,maxOutputTokens:20});await ctx.recordUsage({reservationId,inputTokens:10,outputTokens:20,totalTokens:30});await ctx.save('concepts',{version:1,data:{retained:true}});throw new Error('Interrupted');}assert.equal((await ctx.load('concepts')).data.retained,true);return output();});t.after(()=>f.close());
  await f.create();await f.start();await f.api.processDue();const row=await f.db.prepare('SELECT record_json FROM businesses').first(),legacy=JSON.parse(row.record_json);delete legacy.params.innovationLevel;delete legacy.params.ideaDiversity;delete legacy.params.planCount;await f.db.prepare('UPDATE businesses SET record_json=?').bind(JSON.stringify(legacy)).run();
  const before=await f.db.prepare('SELECT * FROM pmf_runs').first(),job=await f.db.prepare('SELECT token FROM jobs WHERE stage=1').first();assert.equal(before.brief_hash,createHash('sha256').update(JSON.stringify(legacy.params)).digest('hex'));
  let project=await f.project();assert.equal(project.phases[0].runId,before.id);assert.equal(project.params.innovationLevel,'standard');assert.equal(project.params.ideaDiversity,'balanced');assert.equal((await f.save(project)).status,200);assert.equal((await f.db.prepare('SELECT token FROM jobs WHERE stage=1').first()).token,job.token);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'paused');
  await f.start();assert.equal((await f.api.processDue()).completed,1);assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_runs').first()).count,1);assert.equal((await f.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
  const historical=await f.db.prepare('SELECT ideas_json FROM stage_outputs').first();project=await f.project();delete project.params.innovationLevel;delete project.params.ideaDiversity;assert.equal((await f.save(project)).status,200);assert.deepEqual(await f.db.prepare('SELECT ideas_json FROM stage_outputs').first(),historical);assert.equal((await f.project()).phases[0].status,'complete');
});

test('meaningful novelty or diversity edits reset saved outputs and fence in-flight paid work',async t=>{
  const entered=deferred(),release=deferred();let first=true;
  const f=fixture(async(_,ctx)=>{if(first){first=false;await ctx.save('concepts',{version:1,data:{old:true}});entered.resolve();await release.promise;await ctx.save('late',{mustNotPersist:true});}return output();});t.after(()=>f.close());await f.create();await f.start();const running=f.api.processDue();await entered.promise;
  let project=await f.project();project.params.innovationLevel='breakthrough';assert.equal((await f.save(project)).status,200);release.resolve();await running;project=await f.project();assert.equal(project.phases[0].status,'idle');assert.equal(project.results[1],undefined);assert.equal(await f.db.prepare("SELECT task_key FROM pmf_checkpoints WHERE task_key='late'").first(),null);assert.equal((await f.db.prepare('SELECT status FROM pmf_runs').first()).status,'superseded');
  await f.start();await f.api.processDue();project=await f.project();assert.equal(project.phases[0].status,'complete');project.params.ideaDiversity='wide';assert.equal((await f.save(project)).status,200);project=await f.project();assert.ok(project.phases.every(phase=>phase.status==='idle'));assert.deepEqual(project.results,{});const hashes=(await f.db.prepare('SELECT brief_hash FROM pmf_runs').all()).results;assert.equal(new Set(hashes.map(row=>row.brief_hash)).size,2);
});

test('ideation instructions distinguish novelty from evidence and keep public queries free of private brief data',()=>{
  const defaults=record().params;assert.deepEqual(canonicalBrief({...defaults,innovationLevel:'standard',ideaDiversity:'balanced'}),defaults);assert.notDeepEqual(canonicalBrief({...defaults,innovationLevel:'innovative'}),defaults);assert.equal(publicIdeationKeywords(defaults),'');
  for(const innovationLevel of Object.keys(INNOVATION_LEVELS))for(const ideaDiversity of Object.keys(IDEA_DIVERSITIES)){const settings=ideationSettings({...defaults,innovationLevel,ideaDiversity});assert.equal(settings.innovationLevel,innovationLevel);assert.equal(settings.ideaDiversity,ideaDiversity);assert.match(settings.generationDirective,/never proof/);assert.match(settings.evaluationDirective,/Do not automatically reward innovation/);assert.match(settings.diversityDescription,/100 distinct/);}
  const keywords=publicIdeationKeywords({...defaults,innovationLevel:'breakthrough',ideaDiversity:'wide',notes:'PRIVATE_NOTE',website:'https://private.example'});assert.equal(keywords,'breakthrough technology industry value chain opportunities');assert.equal(keywords.includes('PRIVATE_NOTE'),false);assert.equal(keywords.includes('private.example'),false);assert.match(ideationSettings({ideaDiversity:'concentrated'}).diversityDescription,/one customer problem/);
});

test('simulation defaults preserve known-profile data and custom industries use neutral proposals',()=>{
  const legacy=record({industry:'Robotics and automation'}),timestamp='2026-12-08T12:00:00Z';const before=simulation.generateStage(legacy,1,timestamp),after=simulation.generateStage({...legacy,params:{...legacy.params,innovationLevel:'standard',ideaDiversity:'balanced'}},1,timestamp);assert.deepEqual(after,before);
  const custom=simulation.generateStage(record({industry:'Ocean cleanup services'}),1,timestamp);assert.ok(custom.ideas.every(idea=>!/(?:robot|cobot|AMR|palletizing|welding)/i.test(idea.name)));assert.ok(Object.values(custom.evaluations).flat().every(rating=>!rating.reasoning.includes('a robotic pilot')));
  for(const [industry,match] of [['rObOtIcS and automation',/Cobot|Robot|Vision|Digital twin|gripper|training|inspection|maintenance|packaging|Laboratory|AMR|Order picking/i],['ECOMMERCE DROPSHIPPING',/Desk organizers|Home office accessories|Travel organizers|Smart kitchen|Pet supplies|Fitness accessories|Home decor|Eco-friendly|Personalized gifts|LED lighting|Phone accessories|Camping equipment|Practical household|Personal care|Hobby equipment/],['AMAZON REFERRALS',/guide|comparison|recommendation|reviews/i]])assert.ok(simulation.generateStage(record({industry}),1,timestamp).ideas.every(idea=>match.test(idea.name)));
});

test('simulation novelty and diversity alter proposal variants while retaining 100 distinct ideas',()=>{
  const base=record({industry:'Ocean cleanup services'}),timestamp='2026-12-08T12:00:00Z',baseline=simulation.generateStage(base,1,timestamp),baselineNames=new Map(baseline.ideas.map(idea=>[idea.id,idea.name]));
  for(const innovationLevel of Object.keys(INNOVATION_LEVELS).filter(value=>value!=='standard')){const output=simulation.generateStage({...base,params:{...base.params,innovationLevel}},1,timestamp);assert.equal(new Set(output.ideas.map(idea=>idea.name)).size,100);assert.ok(output.ideas.every(idea=>idea.innovationApproach&&idea.name!==baselineNames.get(idea.id)));}
  for(const ideaDiversity of ['concentrated','focused','broad','wide']){const output=simulation.generateStage({...base,params:{...base.params,ideaDiversity}},1,timestamp);assert.equal(new Set(output.ideas.map(idea=>idea.name)).size,100);assert.ok(output.ideas.every(idea=>idea.ideaScope));if(ideaDiversity==='concentrated')assert.equal(new Set(output.ideas.map(idea=>idea.icp)).size,1);if(ideaDiversity==='wide')assert.ok(output.ideas.every(idea=>idea.ideaScope.includes('chosen industry value chain')));}
});
