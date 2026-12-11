import test from 'node:test';
import assert from 'node:assert/strict';
import {createResendClient,emailConfiguration} from '../server/resend-client.mjs';
const env={RESEND_API_KEY:'re_test_private_key_1234567890',SALES_EMAIL_FROM:'Robots <sales@example.com>',SALES_EMAIL_REPLY_DOMAIN:'reply.example.com',RESEND_WEBHOOK_SECRET:'whsec_'+Buffer.alloc(32,7).toString('base64'),PUBLIC_ORIGIN:'https://sales.example.com'};
const payload={from:env.SALES_EMAIL_FROM,to:['buyer@example.com'],subject:'Your pilot proposal',text:'Test proposal',reply_to:'be-token@reply.example.com'};
test('Resend transport pins the endpoint, keeps credentials in headers and sends a stable idempotency key',async()=>{
 let request;const client=createResendClient({env,fetchImpl:async(url,options)=>{request={url,...options};return new Response(JSON.stringify({id:'test-provider-email-id'}),{status:200});}});assert.equal(emailConfiguration(env).ready,true);assert.equal((await client.send(payload,{idempotencyKey:'businessengine/test-message'})).id,'test-provider-email-id');assert.equal(request.url,'https://api.resend.com/emails');assert.equal(request.redirect,'error');assert.equal(request.headers['Idempotency-Key'],'businessengine/test-message');assert.equal(request.headers.Authorization,'Bearer '+env.RESEND_API_KEY);assert.ok(!request.body.includes(env.RESEND_API_KEY));
});
test('Resend errors do not leak provider details and distinguish uncertainty and rate limits',async()=>{
 for(const [status,uncertain,retryable] of [[429,false,true],[403,false,false],[500,true,true]]){const client=createResendClient({env,fetchImpl:async()=>new Response('PRIVATE ACCOUNT DETAIL',{status})});await assert.rejects(client.send(payload,{idempotencyKey:'message'}),e=>e.uncertain===uncertain&&e.retryable===retryable&&!e.message.includes('PRIVATE'));}
 const client=createResendClient({env,fetchImpl:async()=>{throw new Error('PRIVATE TOKEN');}});await assert.rejects(client.send(payload,{idempotencyKey:'message'}),e=>e.uncertain&&!e.message.includes('PRIVATE'));assert.equal(emailConfiguration({...env,PUBLIC_ORIGIN:'http://sales.example.com'}).ready,false);
});
