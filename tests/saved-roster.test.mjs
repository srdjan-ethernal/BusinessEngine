import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {agentDefinitions} from '../server/engine.mjs';

test('saved roster counts follow each owner and stage without changing historical assessments or averages',async t=>{
  const db=openSqliteDatabase(':memory:');t.after(()=>db.close());let clock=1000;
  const current=agentDefinitions.map(agent=>({...agent,score:80,reasoning:'Saved assessment',evidence:['Stored evidence'],next:'Customer validation'}));
  const previous=[...current,{id:'robotics',name:'Robotics expert',category:'Product',score:20},{id:'government',name:'Public funding expert',category:'Capital',score:40}];
  const engine=ratings=>({generateStage(_record,stage,generatedAt){const score=Math.round(ratings.reduce((sum,item)=>sum+item.score,0)/ratings.length*10)/10;return {stage,generatedAt,provider:'simulation',ideas:[{id:1,name:'Saved proposal',score}],selectedIds:[1],evaluations:{1:ratings}};}});
  const oldApi=createApi({db,engine:engine(previous),now:()=>clock,durations:[1,1,1,1]});
  const currentApi=createApi({db,engine:engine(current),now:()=>clock,durations:[1,1,1,1]});
  const call=async(api,owner,path,method='GET',value)=>{
    const response=await api.fetch(new Request('https://businessengine.test'+path,{method,headers:{Origin:'https://businessengine.test','Content-Type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})}),owner);
    return {status:response.status,body:await response.json()};
  };
  const record={id:'same-project',created:true,params:{name:'Stored project',industry:'Manufacturing',capital:10000,roi:12,region:'Serbia',advantages:'Delivery team',linkedin:'',website:'',notes:''}};
  const finish=async(api,owner,stage)=>{assert.equal((await call(api,owner,`/api/businesses/same-project/stages/${stage}/start`,'POST',{})).status,200);clock+=2;assert.equal((await api.processDue(owner)).completed,1);};
  assert.equal(current.length,22);assert.equal(previous.length,24);
  assert.equal((await call(oldApi,'owner-a','/api/businesses','POST',{record})).status,201);
  await finish(oldApi,'owner-a',1);
  const original=(await db.prepare('SELECT ratings_json FROM idea_evaluations WHERE owner_id=? AND stage=1').bind('owner-a').first()).ratings_json;
  const historicScore=(await call(oldApi,'owner-a','/api/workspace')).body.businesses[0].results[1].ideas[0].score;
  await finish(currentApi,'owner-a',2);
  assert.equal((await call(currentApi,'owner-b','/api/businesses','POST',{record})).status,201);await finish(currentApi,'owner-b',1);
  const a=(await call(currentApi,'owner-a','/api/workspace')).body.businesses[0];
  const b=(await call(currentApi,'owner-b','/api/workspace')).body.businesses[0];
  assert.equal(a.results[1].agentCount,24);assert.equal(a.results[2].agentCount,22);assert.equal(b.results[1].agentCount,22);
  assert.equal(a.results[1].ideas[0].score,historicScore);assert.notEqual(historicScore,b.results[1].ideas[0].score);
  const saved=await call(currentApi,'owner-a','/api/businesses/same-project/evaluations/1/1');
  assert.equal(saved.body.ratings.length,24);assert.ok(saved.body.ratings.some(agent=>agent.id==='robotics'));assert.ok(saved.body.ratings.some(agent=>agent.id==='government'));
  assert.equal((await db.prepare('SELECT ratings_json FROM idea_evaluations WHERE owner_id=? AND stage=1').bind('owner-a').first()).ratings_json,original);
  const fresh=await call(currentApi,'owner-b','/api/businesses/same-project/evaluations/1/1');assert.equal(fresh.body.ratings.length,22);assert.ok(fresh.body.ratings.every(agent=>!['robotics','government'].includes(agent.id)));
});
