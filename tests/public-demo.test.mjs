import test from 'node:test';
import assert from 'node:assert/strict';
import {startHetznerServer,hashPassword} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';

for(const mode of ['saas','legacy-basic'])test(`${mode}: anonymous visitors can explore the isolated browser demo`,async t=>{
  const password='synthetic-public-demo-password';
  const env=mode==='saas'?{BUSINESS_ENGINE_INITIAL_PASSWORD:password}:{BUSINESS_ENGINE_AUTH_MODE:mode,BUSINESS_ENGINE_USERNAME:'owner',BUSINESS_ENGINE_PASSWORD_HASH:hashPassword(password)};
  const server=await startHetznerServer({env,port:0,database:':memory:',stageEngine:simulation});t.after(()=>server.close());
  const get=(path,options={})=>fetch(server.url+path,{redirect:'manual',...options});
  const redirect=await get('/demo?view=businesses');assert.equal(redirect.status,308);assert.equal(redirect.headers.get('location'),'/demo/?view=businesses');
  const response=await get('/demo/');assert.equal(response.status,200);const html=await response.text();assert.match(html,/Public demo · No account needed/);assert.match(html,/<title>BusinessEngine · Interactive demo<\/title>/);assert.equal(response.headers.get('x-businessengine-scope'),null);
  for(const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)){
    const asset=match[1];if(/^(?:data:|https?:|\/)/.test(asset))continue;
    assert.equal((await get('/demo/'+asset)).status,200,asset);
  }
  const runtime=await (await get('/demo/runtime-config.js')).text();assert.match(runtime,/BUSINESS_ENGINE_API = null/);assert.match(runtime,/BUSINESS_ENGINE_TENANT = null/);assert.match(runtime,/BUSINESS_ENGINE_DEMO = true/);
  const head=await get('/demo/',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.equal((await get('/demo/app.js',{method:'POST',body:'{}'})).status,405);
  for(const path of ['/demo/api/workspace','/demo/admin.html','/demo/company.html','/demo/server/schema.sql','/demo/%2e%2e%2fserver%2flocal.mjs'])assert.equal((await get(path)).status,404,path);
  for(const path of ['/api/workspace','/api/config','/runtime-config.js','/app.js','/app'])assert.ok([302,401].includes((await get(path)).status),path);
  assert.equal((await server.db.prepare('SELECT count(*) AS n FROM businesses').first()).n,0,'Exploring demo assets must not import sample businesses into a company');
  if(mode==='saas'){
    const login=await get('/api/auth/login',{method:'POST',headers:{Origin:server.url,'Content-Type':'application/json'},body:JSON.stringify({email:'srdjan@ethernal.tech',password})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
    const signedIn=await get('/demo/runtime-config.js',{headers:{Cookie:cookie}});assert.equal(await signedIn.text(),runtime);assert.equal(signedIn.headers.get('x-businessengine-scope'),null);
    const sessionClient=await (await get('/demo/tenant-client.js',{headers:{Cookie:cookie}})).text();assert.doesNotMatch(sessionClient,/fetch\(|BUSINESS_ENGINE_TENANT|\/api\//);
    const workspace=await get('/api/workspace',{headers:{Cookie:cookie}});assert.equal(workspace.status,200);assert.equal((await server.db.prepare('SELECT count(*) AS n FROM businesses').first()).n,0);
  }
});
