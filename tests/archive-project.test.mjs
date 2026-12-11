import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {emailFixture} from './fixtures/sales-email.mjs';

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

const archive=async(f,archived=true,id='robot-factory',owner='owner')=>f.call('/api/businesses/'+id+'/archive','POST',{archived,expectedRevision:(await f.project(id,owner)).revision},owner);

test('archive retains saved research, outputs and accounting; restore never resumes work automatically',async t=>{
 let invocation=0;
 const f=fixture(async(_,ctx)=>{
  invocation++;
  if(!await ctx.load('saved-research')){const reservationId=await ctx.reserveRequest(requestMeta);await ctx.recordUsage({reservationId,inputTokens:30,outputTokens:50,totalTokens:80});await ctx.save('saved-research',{retained:true});}
  if(invocation===1)throw Object.assign(new Error('Quota unavailable'),{code:'quota'});
  return output();
 });t.after(()=>f.close());
 await f.create();await f.start();await f.api.processDue();
 const before=await f.db.prepare('SELECT * FROM pmf_runs').first();
 const result=await archive(f);assert.equal(result.status,200,JSON.stringify(result.body));
 assert.ok(result.body.business.archivedAt);assert.equal(result.body.business.phases[0].autoResume.enabled,false);
 await f.db.prepare('UPDATE jobs SET updated_at=0 WHERE business_id=?').bind('robot-factory').run();
 await f.api.processDue();assert.equal(f.calls,1);
 for(const suffix of ['/stages/1/start','/stages/1/restart','/launch','/pitches/marketing/requests','/sales/start','/marketing/connection','/starting-point'])assert.equal((await f.call('/api/businesses/robot-factory'+suffix,'POST',{})).status,409,suffix);
 assert.equal((await archive(f,false)).status,200);
 await f.api.processDue();assert.equal(f.calls,1);
 await f.start();assert.equal((await f.api.processDue()).completed,1);
 const after=await f.db.prepare('SELECT * FROM pmf_runs').first();assert.equal(after.id,before.id);assert.equal(after.requests,1);assert.equal(after.tokens,80);
 const completed=await f.project(),saved=structuredClone(completed.results);
 assert.equal((await archive(f)).status,200);assert.deepEqual((await f.project()).results,saved);
 assert.equal((await archive(f,false)).status,200);assert.deepEqual((await f.project()).results,saved);assert.equal(f.calls,2);
});

test('archiving active work aborts and fences late saves without affecting another project or owner',async t=>{
 const entered=deferred();let aborted=false;
 const f=fixture(async(project,ctx)=>{
  if(project.id!=='robot-factory')return output();
  await ctx.save('saved-research',{retained:true});entered.resolve();
  await new Promise(resolve=>ctx.signal.addEventListener('abort',resolve,{once:true}));aborted=true;
  await assert.rejects(ctx.save('late',{}),{name:'AbortError'});await assert.rejects(ctx.reserveRequest(requestMeta),{name:'AbortError'});throw ctx.signal.reason;
 });t.after(()=>f.close());
 await f.create();await f.start();const processing=f.api.processDue();await entered.promise;
 await f.create('other-project');
 await f.create('same-id','other-owner');
 assert.equal((await archive(f)).status,200);await processing;assert.equal(aborted,true);
 assert.equal((await f.project()).phases[0].status,'paused');assert.ok((await f.project()).archivedAt);
 assert.equal((await f.project('other-project')).archivedAt,undefined);assert.equal((await f.project('same-id','other-owner')).archivedAt,undefined);
 assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM pmf_checkpoints').first()).n,1);
 assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM stage_outputs').first()).n,0);
});

test('archive and restore require ownership, same origin and a current revision',async t=>{
 const f=fixture();t.after(()=>f.close());const project=await f.create();
 const path='/api/businesses/robot-factory/archive',body={archived:true,expectedRevision:project.revision};
 assert.equal((await f.call(path,'POST',body,'stranger')).status,404);
 assert.equal((await f.call(path,'POST',body,'owner',{Origin:'https://other.example'})).status,403);
 assert.equal((await f.call(path,'POST',{...body,archived:'true'})).status,400);
 assert.equal((await f.call(path,'POST',{archived:true})).status,409);
 assert.equal((await f.call(path,'POST',body)).status,200);
 assert.equal((await f.call(path,'POST',{...body,archived:false})).status,409);
 assert.ok((await f.project()).archivedAt);
});

test('archive stops Sales drafts, email queues, scheduled marketing and pending pitches while keeping their history',async t=>{
 const e=await emailFixture(t),{f}=e;
 await e.configure({firstDelayMinutes:60});await e.run();assert.equal(e.client.sent.length,0);
 const original=await f.db.prepare('SELECT * FROM sales_ai_jobs LIMIT 1').first();
 const copy={...original,id:'another-ai-draft',version:original.version+1,status:'queued',quote_id:null};
 await f.db.prepare('INSERT INTO sales_ai_jobs('+Object.keys(copy).join(',')+') VALUES('+Object.keys(copy).map(()=>'?').join(',')+')').bind(...Object.values(copy)).run();
 await f.db.prepare('UPDATE marketing_campaigns SET automation_enabled=1').run();
 await f.db.prepare("INSERT INTO marketing_posts(id,campaign_id,ordinal,platform,status,content_json,updated_at) VALUES('pending-post','campaign-1',0,'linkedin','scheduled','{}',1)").run();
 await f.db.prepare("INSERT INTO project_pitches(id,owner_id,business_id,kind,version,status,snapshot_revision,input_hash,snapshot_json,instructions,provider,model,token_limit,created_at,updated_at) VALUES('pending-pitch','owner','sales-project','marketing',1,'queued',1,'hash','{}','','openai','test-model',100000,1,1)").run();
 const tables=['sales_opportunities','sales_quotes','sales_followups','sales_email_outbox','marketing_leads','starting_documents'];
 const counts=await Promise.all(tables.map(table=>f.db.prepare('SELECT COUNT(*) AS n FROM '+table).first()));
 const response=await f.call(f.scope+'/archive','POST',{archived:true,expectedRevision:(await f.project()).revision});assert.equal(response.status,200,JSON.stringify(response.body));
 assert.equal((await f.db.prepare('SELECT enabled FROM sales_email_settings').first()).enabled,0);
 assert.equal((await f.db.prepare('SELECT enabled FROM sales_automation_settings').first()).enabled,0);
 assert.equal((await f.db.prepare("SELECT status FROM sales_ai_jobs WHERE id='another-ai-draft'").first()).status,'cancelled');
 assert.equal((await f.db.prepare("SELECT status FROM sales_ai_jobs WHERE id=?").bind(original.id).first()).status,'ready');
 assert.equal((await f.db.prepare('SELECT SUM(automation_enabled) AS n FROM marketing_campaigns').first()).n,0);
 assert.equal((await f.db.prepare("SELECT status FROM marketing_posts WHERE id='pending-post'").first()).status,'draft');
 assert.equal((await f.db.prepare("SELECT status FROM project_pitches WHERE id='pending-pitch'").first()).status,'failed');
 e.clock.time+=86400000;await f.delivery.processDue();await f.delivery.drain();await f.automation.processDue();await f.automation.drain();assert.equal(e.client.sent.length,0);
 assert.deepEqual(await Promise.all(tables.map(table=>f.db.prepare('SELECT COUNT(*) AS n FROM '+table).first())),counts);
 assert.equal((await f.call(f.scope+'/archive','POST',{archived:false,expectedRevision:(await f.project()).revision})).status,200);
 await f.delivery.processDue();await f.delivery.drain();assert.equal(e.client.sent.length,0);
 assert.equal((await f.db.prepare('SELECT enabled FROM sales_email_settings').first()).enabled,0);
});
