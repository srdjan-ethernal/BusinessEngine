import test from 'node:test';
import assert from 'node:assert/strict';
import {startHetznerServer,hashPassword} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';

for(const mode of ['saas','legacy-basic'])test(`${mode} serves the public SaaS brochure and login links without exposing workspace assets or APIs`,async t=>{
  const env=mode==='saas'?{BUSINESS_ENGINE_INITIAL_PASSWORD:'synthetic-landing-bootstrap-password'}:{BUSINESS_ENGINE_AUTH_MODE:'legacy-basic',BUSINESS_ENGINE_USERNAME:'owner',BUSINESS_ENGINE_PASSWORD_HASH:hashPassword('synthetic-landing-basic-password')};
  const running=await startHetznerServer({env,port:0,database:':memory:',stageEngine:simulation});t.after(()=>running.close());
  const get=path=>fetch(running.url+path,{redirect:'manual'});
  const landing=await get('/marketing.html');assert.equal(landing.status,200);const html=await landing.text();assert.match(html,/href="https:\/\/5\.222\.85\.53\/login"/);assert.match(html,/Company workspaces/);assert.doesNotMatch(html,/srdjan@|password_hash|synthetic-landing/);
  for(const path of ['/investment.html','/project-pages.css?v=saas'])assert.equal((await get(path)).status,200,path);
  for(const path of ['/api/workspace','/api/config','/api/auth/me'])assert.equal((await get(path)).status,401,path);
  for(const path of ['/','/app.js','/runtime-config.js','/admin','/company'])assert.ok([302,401].includes((await get(path)).status),path);
  const method=await fetch(running.url+'/marketing.html',{method:'POST',body:'{}',redirect:'manual'});assert.equal(method.status,405);
  const forged=await fetch(running.url+'/api/workspace',{headers:{'oai-authenticated-user-id':'hetzner-owner','X-Forwarded-User':'hetzner-owner'},redirect:'manual'});assert.equal(forged.status,401);
});
