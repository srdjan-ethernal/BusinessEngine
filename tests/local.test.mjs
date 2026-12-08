import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {get as httpGet} from 'node:http';
import {agentDefinitions} from '../server/engine.mjs';

test('local HTTP host serves the app, isolates files, and runs jobs without a browser', async t => {
  const running = await startServer({port:0,database:':memory:',backgroundInterval:10,durations:[20,20,20,20]});
  t.after(() => running.close());
  const call = async (path, body, extra={}) => fetch(running.url+path, {method:body?'POST':'GET',
    headers:{Origin:running.url,'Content-Type':'application/json',...extra},...(body?{body:JSON.stringify(body)}:{})});
  const home=await call('/'); assert.equal(home.status,200); assert.match(await home.text(),/Business Engine/);
  assert.match(await (await call('/runtime-config.js')).text(),/BUSINESS_ENGINE_API = '\/api'/);
  assert.equal((await call('/server/schema.sql')).status,404);
  assert.equal((await call('/.git/config')).status,404);
  const rejectedHost = await new Promise((resolve,reject) => {
    httpGet(running.url+'/api/config',{headers:{Host:'malicious.example'}},response => {response.resume();resolve(response.statusCode);}).once('error',reject);
  });
  assert.equal(rejectedHost,403);
  const record={id:'http-business',created:true,activeStep:1,params:{name:'HTTP robotics',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia',advantages:'Engineering team',linkedin:'',website:'',notes:''}};
  assert.equal((await call('/api/businesses',{record},{Origin:'https://malicious.example'})).status,403);
  const created=await call('/api/businesses',{record}); assert.equal(created.status,201);
  assert.equal((await call('/api/businesses/http-business/stages/1/start',{})).status,200);
  await new Promise(resolve => setTimeout(resolve,180));
  const job=await running.db.prepare('SELECT status FROM jobs WHERE owner_id=? AND business_id=? AND stage=1').bind('local-owner','http-business').first();
  assert.equal(job.status,'complete','server timer, without a subsequent API poll, must finish the stage');
  const ratings=await (await call('/api/businesses/http-business/evaluations/1/1')).json();
  assert.equal(ratings.ratings.length,agentDefinitions.length);
  assert.ok(ratings.ratings.every(r => !['robotics','government'].includes(r.id)));
  assert.ok(ratings.ratings.every(r => r.reasoning && r.evidence.length && r.next));
});
