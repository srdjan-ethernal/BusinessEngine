import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import * as simulation from '../server/engine.mjs';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const twentyMinutes=20*60*1000;
const output=()=>({stage:1,provider:'openai',ideas:[{id:1,name:'Saved customer pilot',score:80}],selectedIds:[1],evaluations:{1:[{id:'technical',score:80,reasoning:'Saved pilot assessment'}]}});
async function until(check){const deadline=Date.now()+5000;while(Date.now()<deadline){if(await check())return;await new Promise(resolve=>setTimeout(resolve,15));}assert.fail('The server background task did not reach its expected state.');}
async function serverWithPmf(pmf){
  let runtime;
  const proxy=Object.fromEntries(['generateStage','capabilities','enrichBusiness','validateStart','cancel','cancelDeleted','isBackgroundStage','close'].map(name=>[name,(...args)=>runtime[name](...args)]));
  const running=await startServer({port:0,database:':memory:',backgroundInterval:10,durations:[10,10,10,10],stageEngine:proxy});
  runtime=createRuntimeEngine({db:running.db,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,documentVersion:0,client:{ready:true},livePmf:pmf});
  const call=async(path,body)=>{
    const response=await fetch(running.url+path,{method:'POST',headers:{Origin:running.url,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.ok(response.ok,await response.clone().text());return response.json();
  };
  const create=async id=>{
    await call('/api/businesses',{record:{id,created:true,params:{name:'Customer pilot',industry:'Repair services',region:'Europe',capital:100000,roi:18,advantages:'A delivery team',notes:'',linkedin:'',website:''}}});
    await call('/api/businesses/'+id+'/stages/1/start',{});
  };
  return {...running,call,create};
}

test('the server timer resumes overdue research with no browser requests and reuses the paid checkpoint',async t=>{
  let calls=0;
  const running=await serverWithPmf({async run(_,ctx){
    calls++;
    if(!await ctx.load('saved-research')){
      const reservationId=await ctx.reserveRequest({estimatedInputTokens:10,maxOutputTokens:20});
      await ctx.recordUsage({reservationId,inputTokens:10,outputTokens:20,totalTokens:30});
      await ctx.save('saved-research',{preserved:true});
      const error=new Error('Synthetic quota pause');error.code='rate_limit';throw error;
    }
    return output();
  }});t.after(()=>running.close());
  await running.create('background-retry');
  const job=()=>running.db.prepare("SELECT * FROM jobs WHERE business_id='background-retry' AND stage=1").first();
  await until(async()=>(await job()).status==='paused');assert.equal(calls,1);
  await running.db.prepare("UPDATE jobs SET updated_at=? WHERE business_id='background-retry' AND stage=1").bind(Date.now()-twentyMinutes-1).run();
  // No HTTP requests after this point: the server's own timer must resume it.
  await until(async()=>(await job()).status==='complete');
  assert.equal(calls,2);assert.equal((await running.db.prepare('SELECT requests FROM pmf_runs').first()).requests,1);
  assert.equal((await running.db.prepare('SELECT count(*) AS count FROM pmf_checkpoints').first()).count,1);
});

test('closing the server aborts and drains a dispatched live task before closing SQLite',async()=>{
  let entered=false,aborted=false;
  const running=await serverWithPmf({async run(_,ctx){
    entered=true;
    await new Promise((resolve,reject)=>ctx.signal.addEventListener('abort',()=>{aborted=true;reject(ctx.signal.reason);},{once:true}));
    return output();
  }});
  try{await running.create('shutdown-research');await until(()=>entered);await running.close();assert.equal(aborted,true);}
  finally{if(!aborted)await running.close();}
});

test('a dispatched task queued before shutdown cannot start new paid work after the runtime closes',async()=>{
  const db=openSqliteDatabase(':memory:');let calls=0,entered,release;
  const pending=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  const runtime=createRuntimeEngine({db,documentVersion:0,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,client:{ready:true},livePmf:{async run(){calls++;return output();}}});
  const engine={generateStage:async(...args)=>{entered();await gate;return runtime.generateStage(...args);},capabilities:runtime.capabilities,enrichBusiness:runtime.enrichBusiness,validateStart:runtime.validateStart,isBackgroundStage:runtime.isBackgroundStage};
  const api=createApi({db,engine});
  const call=(path,body)=>api.fetch(new Request('https://test.example'+path,{method:'POST',headers:{Origin:'https://test.example','Content-Type':'application/json'},body:JSON.stringify(body)}),'owner');
  try{
    assert.equal((await call('/api/businesses',{record:{id:'queued',created:true,params:{name:'Queued research',industry:'Repair services',region:'Europe',capital:100000,roi:18,advantages:'A delivery team'}}})).status,201);
    assert.equal((await call('/api/businesses/queued/stages/1/start',{})).status,200);
    await api.processDue(undefined,{dispatchLive:true});await pending;
    await runtime.close();release();await api.drainBackground();
    assert.equal(calls,0);assert.equal((await db.prepare('SELECT count(*) AS count FROM pmf_requests').first()).count,0);
  }finally{release();await runtime.close();await api.drainBackground();db.close();}
});
