import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {brief} from './fixtures/gtm.mjs';

test('HTTP document uploads accept files above the JSON limit and keep originals authenticated',async t=>{
 const running=await startServer({port:0,database:':memory:',backgroundInterval:100000,authorize:request=>request.headers.get('Authorization')==='test-owner'?'owner':new Response('Sign in',{status:401})});t.after(()=>running.close());
 const headers={Origin:running.url,Authorization:'test-owner'};
 const created=await fetch(running.url+'/api/businesses',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({record:{id:'http-input',created:false,params:{...brief,startStep:3}}})});
 assert.equal(created.status,201);const revision=(await created.json()).business.revision;
 const body=Buffer.from('HTTP_BUSINESS_PLAN'+ ' '.repeat(2*1024*1024+1));
 const path='/api/businesses/http-input/starting-documents?'+new URLSearchParams({kind:'business-plan',filename:'plan.txt',revision});
 const uploaded=await fetch(running.url+path,{method:'POST',headers:{...headers,'Content-Type':'application/octet-stream'},body});assert.equal(uploaded.status,201,await uploaded.clone().text());
 const {document}=await uploaded.json();assert.equal(document.bytes,body.length);
 const original='/api/businesses/http-input/starting-documents/'+document.id+'/download';
 assert.equal((await fetch(running.url+original)).status,401);
 const downloaded=await fetch(running.url+original,{headers});assert.equal(downloaded.status,200);assert.match(downloaded.headers.get('content-disposition'),/attachment/);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),body);
 assert.equal((await fetch(running.url+'/api/businesses',{method:'POST',headers,body})).status,413);
 assert.equal((await fetch(running.url+path,{method:'POST',headers,body:Buffer.alloc(8*1024*1024+1)})).status,413);
});
