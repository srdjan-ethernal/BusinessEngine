import test from 'node:test';
import assert from 'node:assert/strict';
import {startHetznerServer,hashPassword} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';
import {readFile} from 'node:fs/promises';

for(const mode of ['saas','legacy-basic'])test(`${mode} serves the public SaaS brochure and login links without exposing workspace assets or APIs`,async t=>{
  const env=mode==='saas'?{BUSINESS_ENGINE_INITIAL_PASSWORD:'synthetic-landing-bootstrap-password'}:{BUSINESS_ENGINE_AUTH_MODE:'legacy-basic',BUSINESS_ENGINE_USERNAME:'owner',BUSINESS_ENGINE_PASSWORD_HASH:hashPassword('synthetic-landing-basic-password')};
  const running=await startHetznerServer({env,port:0,database:':memory:',stageEngine:simulation});t.after(()=>running.close());
  const get=path=>fetch(running.url+path,{redirect:'manual'});
  const landing=await get('/marketing.html');assert.equal(landing.status,200);const html=await landing.text();assert.match(html,/href="https:\/\/5\.222\.85\.53\/login"/);assert.match(html,/Company workspaces/);assert.doesNotMatch(html,/srdjan@|password_hash|synthetic-landing/);
  for(const text of ['From business ideas to','Customer experiments','Customer discovery with a sharing boundary.','CRM &amp; RELATIONSHIPS','MY WORK','DECISION LOG','Continue, Pivot, Stop or Gather more evidence'])assert.ok(html.includes(text),text);
  const downloadLinks=[...html.matchAll(/href="([^"]+\.pdf)"\s+download="FORGE-Product-Brochure.pdf"/g)];assert.ok(downloadLinks.length>=3);assert.equal(new Set(downloadLinks.map(m=>m[1])).size,1);
  const brochurePath='/'+downloadLinks[0][1],brochure=await get(brochurePath),expected=await readFile(new URL('../downloads/FORGE-Product-Brochure.pdf',import.meta.url));
  assert.equal(brochure.status,200);assert.equal(brochure.headers.get('content-type'),'application/pdf');assert.equal(brochure.headers.get('content-disposition'),'attachment; filename="FORGE-Product-Brochure.pdf"');assert.equal(brochure.headers.get('content-length'),String(expected.byteLength));assert.equal(brochure.headers.get('x-content-type-options'),'nosniff');assert.equal(brochure.headers.get('x-businessengine-scope'),null);assert.deepEqual(Buffer.from(await brochure.arrayBuffer()),expected);assert.equal(expected.subarray(0,5).toString(),'%PDF-');
  const head=await fetch(running.url+brochurePath,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-type'),'application/pdf');assert.equal(head.headers.get('content-length'),String(expected.byteLength));assert.equal((await head.arrayBuffer()).byteLength,0);
  assert.equal((await fetch(running.url+brochurePath,{method:'POST',body:'{}',redirect:'manual'})).status,405);
  const demoBrochure=await get('/demo'+brochurePath);assert.equal(demoBrochure.status,200);assert.equal(demoBrochure.headers.get('content-type'),'application/pdf');assert.deepEqual(Buffer.from(await demoBrochure.arrayBuffer()),expected);
  assert.ok([302,401].includes((await get('/downloads/private-export.json')).status));assert.equal((await get('/demo/downloads/private-export.json')).status,404);
  for(const path of ['/investment.html','/project-pages.css?v=saas'])assert.equal((await get(path)).status,200,path);
  for(const path of ['/api/workspace','/api/config','/api/auth/me'])assert.equal((await get(path)).status,401,path);
  if(mode==='saas'){const root=await get('/');assert.equal(root.status,200);assert.match(await root.text(),/From business ideas to/);}else assert.equal((await get('/')).status,401);
  for(const path of ['/app','/index.html','/app.js','/runtime-config.js','/admin','/company'])assert.ok([302,401].includes((await get(path)).status),path);
  const method=await fetch(running.url+'/marketing.html',{method:'POST',body:'{}',redirect:'manual'});assert.equal(method.status,405);
  const forged=await fetch(running.url+'/api/workspace',{headers:{'oai-authenticated-user-id':'hetzner-owner','X-Forwarded-User':'hetzner-owner'},redirect:'manual'});assert.equal(forged.status,401);
});

test('SaaS uses the root address as its public landing and sends successful sign-ins to the protected app',async t=>{
  const password='synthetic-root-routing-password',running=await startHetznerServer({env:{BUSINESS_ENGINE_INITIAL_PASSWORD:password},port:0,database:':memory:',stageEngine:simulation});t.after(()=>running.close());
  const call=(path,options={})=>fetch(running.url+path,{redirect:'manual',...options});
  const root=await call('/');assert.equal(root.status,200);const html=await root.text();assert.match(html,/From business ideas to/);assert.doesNotMatch(html,/BUSINESS_ENGINE_TENANT|src="app\.js/);
  assert.equal((await call('/',{method:'HEAD'})).status,200);assert.equal((await call('/',{method:'POST',body:'{}'})).status,405);
  for(const path of ['/app','/app/','/index.html']){const denied=await call(path);assert.equal(denied.status,302);assert.equal(denied.headers.get('location'),'/login');}
  const login=await call('/api/auth/login',{method:'POST',headers:{Origin:running.url,'Content-Type':'application/json'},body:JSON.stringify({email:'srdjan@ethernal.tech',password})});assert.equal(login.status,200);assert.equal((await login.json()).redirectTo,'/app');const cookie=login.headers.get('set-cookie').split(';')[0];
  const app=await call('/app',{headers:{Cookie:cookie}});assert.equal(app.status,200);assert.match(await app.text(),/id="app"/);assert.ok(app.headers.get('x-businessengine-scope'));
  const slash=await call('/app/',{headers:{Cookie:cookie}});assert.equal(slash.status,308);assert.equal(slash.headers.get('location'),'/app');
  const signedInRoot=await call('/',{headers:{Cookie:cookie}});assert.equal(signedInRoot.status,200);assert.match(await signedInRoot.text(),/From business ideas to/);assert.equal(signedInRoot.headers.get('x-businessengine-scope'),null);
  for(const path of ['/company','/admin']){const response=await call(path,{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(await response.text(),/href="\/app">(?:← )?My businesses/);}
  const runtime=await call('/runtime-config.js',{headers:{Cookie:cookie}});assert.equal(runtime.status,200);assert.match(await runtime.text(),/BUSINESS_ENGINE_TENANT/);
});
