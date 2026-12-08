import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const origin='https://businessengine.test';
const env={BUSINESS_ENGINE_PMF_PROVIDER:'openai',OPENAI_API_KEY:'mock-private-key'};
const record=(id='robot-factory')=>({id,created:true,activeStep:1,params:{name:id,industry:'Robotics and automation',capital:100000,roi:18,region:'Serbia',advantages:'Integration team',linkedin:'',website:'',notes:''}});
const output=()=>({stage:1,provider:'openai',ideas:[{id:1,name:'A researched plan',score:80}],selectedIds:[1],evaluations:{1:[{id:'technical',score:80,reasoning:'A saved assessment'}]},research:{sources:[{id:'S001',url:'https://example.com/source'}]},usage:{totalTokens:80}});
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const requestMeta={estimatedInputTokens:100,maxOutputTokens:100};

function fixture(pmf){
  const db=openSqliteDatabase(':memory:');let calls=0;
  const runtime=createRuntimeEngine({db,documentVersion:0,env,simulation:{generateStage:()=>({...output(),provider:'simulation'})},client:{ready:true},heartbeatMs:100000,livePmf:{async run(...args){calls++;return pmf?pmf(...args):output();}}});
  const api=createApi({db,engine:runtime,durations:[10,10,10,10]});
  return {db,runtime,api,get calls(){return calls;},async close(){await runtime.close();db.close();},
    async call(path,method='GET',body,owner='owner',headers={}){
      const response=await api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner);
      return {status:response.status,body:await response.json()};
    },async create(id='robot-factory',owner='owner'){
      const response=await this.call('/api/businesses','POST',{record:record(id)},owner);assert.equal(response.status,201,JSON.stringify(response.body));return response.body.business;
    },async start(id='robot-factory',owner='owner'){
      const response=await this.call(`/api/businesses/${id}/stages/1/start`,'POST',{},owner);assert.equal(response.status,200,JSON.stringify(response.body));return response.body.business;
    },async project(id='robot-factory',owner='owner'){
      return (await this.call('/api/workspace','GET',undefined,owner)).body.businesses.find(item=>item.id===id);
    }
  };
}

test('deletion cascades saved research and evaluations while preserving other projects and owners',async t=>{
  const f=fixture(async(_,ctx)=>{const reservationId=await ctx.reserveRequest(requestMeta);await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80});await ctx.save('concepts',{version:1,data:{saved:true}});return output();});t.after(()=>f.close());
  await f.create();await f.start();await f.create('another-project');await f.start('another-project');await f.create('robot-factory','another-owner');await f.start('robot-factory','another-owner');await f.api.processDue();
  const project=await f.project();assert.equal(project.phases[0].status,'complete');
  for(const [table,count] of [['businesses',3],['jobs',12],['stage_outputs',3],['idea_evaluations',3],['stage_metadata',3],['pmf_runs',3],['pmf_checkpoints',3],['pmf_requests',3]])assert.equal((await f.db.prepare(`SELECT count(*) AS count FROM ${table}`).first()).count,count);
  const deleted=await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:project.revision});assert.deepEqual(deleted,{status:200,body:{deletedId:'robot-factory'}});
  for(const [table,count] of [['businesses',2],['jobs',8],['stage_outputs',2],['idea_evaluations',2],['stage_metadata',2],['pmf_runs',2],['pmf_checkpoints',2],['pmf_requests',2]])assert.equal((await f.db.prepare(`SELECT count(*) AS count FROM ${table}`).first()).count,count);
  assert.equal(await f.project(),undefined);assert.equal((await f.project('another-project')).phases[0].status,'complete');assert.equal((await f.project('robot-factory','another-owner')).phases[0].status,'complete');
});

test('deletion requires the owner, a current revision, JSON and same-origin writes',async t=>{
  const f=fixture();t.after(()=>f.close());await f.create();
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:1},'stranger')).status,404);
  assert.equal((await f.call('/api/businesses/missing','DELETE',{expectedRevision:1})).status,404);
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{})).status,400);
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:'1'})).status,400);
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:1},'owner',{Origin:'https://other.example'})).status,403);
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:1},'owner',{'Content-Type':'text/plain'})).status,415);
  await f.start();assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:1})).status,409);assert.ok(await f.project());assert.equal(f.calls,0);
});

test('deleting the last project preserves workspace initialization and prevents seed reimport',async t=>{
  const f=fixture();t.after(()=>f.close());const project=await f.create();
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:project.revision})).status,200);
  assert.ok(await f.db.prepare('SELECT owner_id FROM workspace_imports WHERE owner_id=?').bind('owner').first());
  assert.equal((await f.call('/api/import','POST',{businesses:[record()]})).status,409);assert.deepEqual((await f.call('/api/workspace')).body.businesses,[]);assert.equal(f.calls,0);
});

test('deleting active research aborts its controller and fences late saves and paid attempts',async t=>{
  const entered=deferred();let aborted=false;
  const f=fixture(async(_,ctx)=>{
    await ctx.reserveRequest(requestMeta);await ctx.save('concepts',{version:1,data:{saved:true}});entered.resolve();
    await new Promise(resolve=>ctx.signal.addEventListener('abort',resolve,{once:true}));aborted=true;
    await assert.rejects(()=>ctx.reserveRequest(requestMeta),{name:'AbortError'});await assert.rejects(()=>ctx.save('late',{secret:'PRIVATE_PROVIDER_BODY'}),{name:'AbortError'});throw new Error('PRIVATE_PROVIDER_BODY mock-private-key');
  });t.after(()=>f.close());
  await f.create();await f.start();assert.equal((await f.call('/api/workspace')).status,200);assert.equal(f.calls,0);
  const processing=f.api.processDue();await entered.promise;const project=await f.project();const deleted=await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:project.revision});assert.equal(deleted.status,200);await processing;
  assert.equal(aborted,true);const workspace=await f.call('/api/workspace');assert.deepEqual(workspace.body.businesses,[]);assert.equal(f.calls,1);assert.equal(JSON.stringify(workspace).includes('PRIVATE_PROVIDER_BODY'),false);assert.equal(JSON.stringify(workspace).includes('mock-private-key'),false);
  for(const table of ['jobs','stage_outputs','pmf_runs','pmf_checkpoints','pmf_requests'])assert.equal((await f.db.prepare(`SELECT count(*) AS count FROM ${table}`).first()).count,0);
});

test('a delayed deletion cancellation leaves a recreated ID and other active projects running',async t=>{
  const oldEntered=deferred(),oldRelease=deferred(),newEntered=deferred(),newRelease=deferred(),otherEntered=deferred(),otherRelease=deferred(),cancelEntered=deferred(),cancelRelease=deferred();let oldSignal,newSignal,otherSignal,incarnation=0;
  const f=fixture(async(project,ctx)=>{
    await ctx.save('concepts',{version:1,data:{saved:true}});
    if(project.id==='untouched'){otherSignal=ctx.signal;otherEntered.resolve();await otherRelease.promise;}
    else if(++incarnation===1){oldSignal=ctx.signal;oldEntered.resolve();await oldRelease.promise;await assert.rejects(()=>ctx.save('late',{}),{name:'AbortError'});throw ctx.signal.reason;}
    else{newSignal=ctx.signal;newEntered.resolve();await newRelease.promise;}
    return output();
  });t.after(()=>f.close());
  await f.create();await f.start();const oldProcessing=f.api.processDue('owner');await oldEntered.promise;
  await f.create('untouched','other-owner');await f.start('untouched','other-owner');const otherProcessing=f.api.processDue('other-owner');await otherEntered.promise;
  const cancel=f.runtime.cancelDeleted;f.runtime.cancelDeleted=async(...args)=>{cancelEntered.resolve();await cancelRelease.promise;return cancel(...args);};
  const project=await f.project();const deleting=f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:project.revision});await cancelEntered.promise;
  await f.create();await f.start();const newProcessing=f.api.processDue('owner');await newEntered.promise;cancelRelease.resolve();assert.equal((await deleting).status,200);
  assert.equal(oldSignal.aborted,true);assert.equal(newSignal.aborted,false);assert.equal(otherSignal.aborted,false);oldRelease.resolve();newRelease.resolve();otherRelease.resolve();await Promise.all([oldProcessing,newProcessing,otherProcessing]);
  assert.equal((await f.project()).phases[0].status,'complete');assert.equal((await f.project('untouched','other-owner')).phases[0].status,'complete');assert.equal((await f.db.prepare('SELECT count(*) AS count FROM pmf_runs').first()).count,2);
});

test('a delete waiting behind recreation cannot delete the replacement with the same revision',async t=>{
  const f=fixture();t.after(()=>f.close());const project=await f.create();const batch=f.db.batch.bind(f.db);let replaced=false;
  f.db.batch=async statements=>{
    if(!replaced&&statements.some(item=>item.sql.startsWith('DELETE FROM businesses'))){
      replaced=true;await f.db.prepare('DELETE FROM businesses WHERE owner_id=? AND id=?').bind('owner','robot-factory').run();await f.create();
    }
    return batch(statements);
  };
  assert.equal((await f.call('/api/businesses/robot-factory','DELETE',{expectedRevision:project.revision})).status,409);assert.equal((await f.project()).revision,1);assert.equal(f.calls,0);
});
