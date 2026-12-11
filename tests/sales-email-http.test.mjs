import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {startServer} from '../server/local.mjs';
import {emailMock} from './fixtures/sales-email.mjs';
test('only signed email callbacks and opaque opt-out pages bypass owner authentication',async t=>{
 const client=emailMock(),running=await startServer({port:0,database:':memory:',emailClient:client,backgroundInterval:100000,authorize:r=>r.headers.get('Authorization')==='test-owner'?'owner':new Response('Sign in',{status:401})});t.after(()=>running.close());
 for(const path of ['/','/api/config','/api/workspace','/server/sales-email.mjs'])assert.equal((await fetch(running.url+path)).status,401,path);
 assert.equal((await fetch(running.url+'/sales-email/webhook',{method:'POST',body:'{}'})).status,400);assert.equal((await fetch(running.url+'/sales-email/unsubscribe/'+'a'.repeat(48))).status,200);assert.equal((await fetch(running.url+'/sales-email/api/config')).status,404);
 const raw=JSON.stringify({type:'email.delivered',data:{email_id:'unrelated-email-id'}}),timestamp=String(Math.floor(Date.now()/1000)),id='msg_http_test',sig=createHmac('sha256',Buffer.from(client.cfg.webhookSecret.slice(6),'base64')).update(id+'.'+timestamp+'.'+raw).digest('base64');const response=await fetch(running.url+'/sales-email/webhook',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+sig},body:raw});assert.equal(response.status,200);assert.equal(client.sent.length,0);
});
