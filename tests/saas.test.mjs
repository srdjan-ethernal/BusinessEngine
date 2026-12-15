import {randomUUID} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startHetznerServer,hashPassword} from '../server/hetzner.mjs';
import {createSaasAuth} from '../server/saas-auth.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as simulation from '../server/engine.mjs';

const email='srdjan@ethernal.tech',initialPassword='synthetic-bootstrap-test-password';
const record=id=>({id,created:true,activeStep:1,params:{name:'Private robot project',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Engineering',notes:'',website:'',linkedin:''}});
async function fixture(t,options={}){
  const server=await startHetznerServer({env:{BUSINESS_ENGINE_INITIAL_PASSWORD:initialPassword},port:0,database:':memory:',stageEngine:simulation,...options});t.after(()=>server.close());
  async function call(path,{method='GET',body,cookie,scope,headers={}}={}){
    const response=await fetch(server.url+path,{method,redirect:'manual',headers:{Origin:server.url,...(cookie?{Cookie:cookie}:{}),...(scope?{'X-BusinessEngine-Scope':scope}:{}),...headers,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const text=await response.text();let data;try{data=JSON.parse(text);}catch{}
    return {status:response.status,headers:response.headers,text,data};
  }
  async function login(account=email,password=initialPassword){
    const result=await call('/api/auth/login',{method:'POST',body:{email:account,password}});assert.equal(result.status,200,result.text);
    const cookie=result.headers.get('set-cookie').split(';')[0],me=await call('/api/auth/me',{cookie});
    return {cookie,scope:me.data.company.id+'/'+me.data.user.id,profile:me.data};
  }
  return {server,call,login};
}

test('SaaS seeds Ethernal once, uses a real login page, hashes passwords and sessions, and ignores forged identities',async t=>{
  const f=await fixture(t);assert.equal((await f.call('/')).status,200);assert.equal((await f.call('/app')).status,302);assert.equal((await f.call('/login')).status,200);
  assert.equal((await f.call('/api/workspace',{headers:{'oai-authenticated-user-id':'hetzner-owner','X-Forwarded-User':'hetzner-owner',Authorization:'Basic '+Buffer.from(email+':'+initialPassword).toString('base64')}})).status,401);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email,password:'wrong'}})).status,401);
  const login=await f.call('/api/auth/login',{method:'POST',body:{email:email.toUpperCase(),password:initialPassword}});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);assert.ok(!login.headers.get('set-cookie').includes(initialPassword));
  const owner=await f.login();assert.equal(owner.profile.company.name,'Ethernal');assert.equal(owner.profile.company.role,'owner');assert.equal(owner.profile.user.isPlatformAdmin,true);
  const users=await f.server.db.prepare('SELECT * FROM users').all();assert.equal(users.results.length,1);assert.match(users.results[0].password_hash,/^scrypt\$/);assert.notEqual(users.results[0].password_hash,initialPassword);
  const session=await f.server.db.prepare('SELECT token_hash FROM user_sessions LIMIT 1').first();assert.notEqual(session.token_hash,owner.cookie.split('=')[1]);
  await createSaasAuth({db:f.server.db});assert.equal((await f.server.db.prepare('SELECT count(*) AS n FROM users').first()).n,1);
  const config=await f.call('/runtime-config.js',owner);assert.match(config.text,/BUSINESS_ENGINE_TENANT/);assert.doesNotMatch(config.text,/scrypt\$|password_hash|token_hash/);
  for(const path of ['/company','/company.js','/tenant-client.js','/saas.css'])assert.equal((await f.call(path,owner)).status,200,path);
});

test('company scope isolates identical project IDs, logs, documents, members and credentials; stale tabs cannot write after a switch',async t=>{
  const f=await fixture(t);let owner=await f.login();
  assert.equal((await f.call('/api/businesses',{...owner,method:'POST',body:{record:record('same-id')}})).status,201);
  assert.equal((await f.call('/api/company/users',{...owner,method:'POST',body:{email:'member@example.test',name:'Member',password:'member-password',role:'member'}})).status,201);
  const knowledgeInput={requestId:randomUUID(),expectedRevision:0,data:{problem:'Controlled private problem.',customer:'Private buyer segment.',offer:'Private scoped service.',market:'Europe.',pricing:'Unknown.',assumptions:'Unverified.'},changeReason:'Private Ethernal context.'};
  const thesis=await f.call('/api/businesses/same-id/knowledge/theses',{...owner,method:'POST',body:knowledgeInput});assert.equal(thesis.status,201);assert.equal((await f.call('/api/businesses/same-id/knowledge',owner)).data.currentThesis.actorId,owner.profile.user.id);
  const sourceRecord=await f.call('/api/businesses/same-id/knowledge/evidence',{...owner,method:'POST',body:{requestId:randomUUID(),expectedRevision:1,kind:'public_source',title:'Controlled unreachable local reference',url:'https://127.0.0.1/',excerpt:'Controlled record; no actual public market evidence.',observedOn:'2026-12-15',limitations:'Synthetic source for company isolation checks.'}});assert.equal(sourceRecord.status,201);
  const sourceClaim=await f.call('/api/businesses/same-id/knowledge/claims',{...owner,method:'POST',body:{requestId:randomUUID(),expectedRevision:2,thesisId:thesis.data.id,kind:'founder_input',statement:'Controlled claim for source isolation.',rationale:'Requires independent validation.',risks:'Unknown.',decisionNotes:'',evidence:[{id:sourceRecord.data.id,relation:'context',reason:'Controlled scope reference.'}],outputRefs:[],changeReason:'Controlled company claim.'}});assert.equal(sourceClaim.status,201);
  const assessmentBody={requestId:randomUUID(),expectedRevision:3,claimId:sourceClaim.data.id,claimVersion:1,status:'unavailable',reason:'The local reference is not a public source.',quotation:'',quotationOrigin:'manual_reference',fetchId:null,metadata:{}};
  const assessment=await f.call('/api/businesses/same-id/knowledge/evidence/'+sourceRecord.data.id+'/reviews',{...owner,method:'POST',body:assessmentBody});assert.equal(assessment.status,201);
  const sourceFetch=await f.call('/api/businesses/same-id/knowledge/evidence/'+sourceRecord.data.id+'/fetch',{...owner,method:'POST',body:{requestId:randomUUID(),expectedRevision:4}});assert.equal(sourceFetch.status,201);assert.equal(sourceFetch.data.status,'unavailable');
  const comparison=await f.call('/api/businesses/same-id/pilots',{...owner,method:'POST',body:{requestId:randomUUID(),name:'Private Ethernal comparison'}});assert.equal(comparison.status,201);const comparisonId=comparison.data.pilot.id;
  const observation={id:'saas-pilot-observation',kind:'decision',stage:1,usage:'internal_pilot',note:'Private team decision'};
  assert.equal((await f.call('/api/businesses/same-id/pilot/events',{...owner,method:'POST',body:observation})).status,201);
  const pilot=await f.call('/api/businesses/same-id/pilot/export',owner);assert.equal(pilot.data.pilot.events[0].actorId,owner.profile.user.id);
  assert.equal((await f.call('/api/businesses/same-id/insights')).status,401);
  const member=await f.login('member@example.test','member-password');assert.equal((await f.call('/api/workspace',member)).data.businesses.length,1);
  assert.equal((await f.call('/api/company/users',member)).status,403);assert.equal((await f.call('/api/companies',{...member,method:'POST',body:{name:'Forbidden'}})).status,403);
  const company=await f.call('/api/companies',{...owner,method:'POST',body:{name:'Second tenant'}});assert.equal(company.status,201);
  assert.equal((await f.call('/api/auth/company',{...member,method:'POST',body:{companyId:company.data.company.id}})).status,403);
  const switched=await f.call('/api/auth/company',{...owner,method:'POST',body:{companyId:company.data.company.id}});assert.equal(switched.status,200);
  const old=owner;owner={cookie:switched.headers.get('set-cookie').split(';')[0],scope:company.data.company.id+'/'+old.profile.user.id};
  assert.equal((await f.call('/api/workspace',old)).status,401);assert.deepEqual((await f.call('/api/workspace',owner)).data.businesses,[]);
  assert.equal((await f.call('/api/businesses/same-id/plans/1/pdf',owner)).status,404);assert.equal((await f.call('/api/ai-logs',owner)).data.logs.length,0);
  assert.equal((await f.call('/api/businesses/same-id',{...owner,method:'DELETE',body:{}})).status,404);
  assert.equal((await f.call('/api/businesses',{...owner,scope:old.scope,method:'POST',body:{record:record('wrong-company')}})).status,409);
  assert.equal((await f.call('/api/businesses',{...owner,scope:null,method:'POST',body:{record:record('missing-scope')}})).status,409);
  const second=record('same-id');second.params.name='Second company only';assert.equal((await f.call('/api/businesses',{...owner,method:'POST',body:{record:second,ownerId:'hetzner-owner',companyId:'hetzner-owner'}})).status,201);
  assert.equal((await f.call('/api/workspace',owner)).data.businesses[0].params.name,'Second company only');assert.equal((await f.call('/api/workspace',member)).data.businesses[0].params.name,'Private robot project');
  assert.equal((await f.call('/api/businesses/same-id/pilot/export',owner)).data.pilot.events.length,0);
  assert.equal((await f.call('/api/businesses/same-id/operations/export',owner)).data.usage.totals.requests,0);
  assert.equal((await f.call('/api/businesses/same-id/pilots',owner)).data.pilots.length,0);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/export',owner)).data.theses.length,0);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/fetches/'+sourceFetch.data.id,owner)).status,404);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/fetches/'+sourceFetch.data.id)).status,401);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/evidence/'+sourceRecord.data.id+'/reviews',{...owner,method:'POST',body:{...assessmentBody,requestId:randomUUID(),expectedRevision:0}})).status,404);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/evidence/'+sourceRecord.data.id+'/fetch',{...owner,scope:old.scope,method:'POST',body:{requestId:randomUUID(),expectedRevision:0}})).status,409);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/export',member)).data.reviews[0].actorId,old.profile.user.id);
  assert.equal((await f.call('/api/businesses/same-id/knowledge',member)).data.theses.length,1);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/export')).status,401);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/theses',{...owner,scope:old.scope,method:'POST',body:knowledgeInput})).status,409);
  assert.equal((await f.call('/api/businesses/same-id/knowledge/claims',{...owner,method:'POST',body:{requestId:randomUUID(),expectedRevision:0,thesisId:thesis.data.id,kind:'founder_input',statement:'Foreign private claim.',rationale:'Must be rejected by company scope.',risks:'',decisionNotes:'',evidence:[],outputRefs:[],changeReason:'Foreign thesis.'}})).status,404);
  for(const suffix of ['', '/export?mode=operator','/reports/'+randomUUID()+'/markdown?mode=operator'])assert.equal((await f.call('/api/businesses/same-id/pilots/'+comparisonId+suffix,owner)).status,404);
  assert.equal((await f.call('/api/businesses/same-id/pilots/'+comparisonId,member)).status,200);
  assert.equal((await f.call('/api/businesses/same-id/pilots')).status,401);
  assert.equal((await f.call('/api/businesses/same-id/pilots/'+comparisonId+'/tools',{...owner,scope:old.scope,method:'POST',body:{requestId:randomUUID(),expectedRevision:1,name:'Wrong context',version:'v1'}})).status,409);

  assert.equal((await f.call('/api/businesses/same-id/operations/limits',{...owner,scope:old.scope,method:'PUT',body:{expectedRevision:0,requestLimit:2,tokenLimit:null,mediaLimit:null}})).status,409);
  assert.equal((await f.call('/api/businesses/same-id/operations/export')).status,401);

  assert.equal((await f.call('/api/businesses/same-id/pilot/export',member)).data.pilot.events[0].note,'Private team decision');
  assert.equal((await f.call('/api/businesses/same-id/pilot/events',{...owner,scope:old.scope,method:'POST',body:observation})).status,409);
  assert.equal((await f.call('/api/company/users',owner)).data.users.length,1);
  await f.call('/api/company/users',{...owner,method:'POST',body:{email:'member@example.test',name:'Overwritten?',password:'hijacked-password',role:'member'}});
  await f.login('member@example.test','member-password');assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:'member@example.test',password:'hijacked-password'}})).status,401);
  assert.deepEqual((await f.server.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('session revocation, password changes, inactive users, membership removal and same-origin account writes are enforced',async t=>{
  const f=await fixture(t),owner=await f.login(),other=await f.login();
  assert.equal((await f.call('/api/auth/password',{...owner,method:'POST',body:{currentPassword:'wrong',newPassword:'changed-password'}})).status,400);
  assert.equal((await f.call('/api/auth/password',{...owner,method:'POST',body:{currentPassword:initialPassword,newPassword:'changed-password'}})).status,200);
  assert.equal((await f.call('/api/auth/me',other)).status,401);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email,password:initialPassword}})).status,401);await f.login(email,'changed-password');
  await createSaasAuth({db:f.server.db});assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email,password:initialPassword}})).status,401,'startup never resets a password');
  assert.equal((await f.call('/api/auth/logout',{...owner,method:'POST',headers:{Origin:'https://attacker.example'},body:{}})).status,403);
  assert.equal((await f.call('/api/auth/logout',{...owner,method:'POST',body:{}})).status,200);assert.equal((await f.call('/api/auth/me',owner)).status,401);
  const active=await f.login(email,'changed-password');assert.equal((await f.call('/api/admin/users',{...active,method:'POST',body:{name:'Backup admin',email:'backup-admin@example.test',password:'synthetic-backup-password',isPlatformAdmin:true,memberships:[{companyId:active.profile.company.id,role:'owner'}]}})).status,201);await f.server.db.prepare('UPDATE users SET active=0 WHERE id=?').bind(active.profile.user.id).run();assert.equal((await f.call('/api/workspace',active)).status,401);
  await f.server.db.prepare('UPDATE users SET active=1').run();await f.server.db.prepare('DELETE FROM company_memberships WHERE user_id=?').bind(active.profile.user.id).run();assert.equal((await f.call('/api/auth/me',active)).status,401);
});

test('login rate limits survive recreation, expired sessions fail and HTTPS cookies are secure',async()=>{
  const db=openSqliteDatabase(':memory:');let time=1800000000000;try{
    let auth=await createSaasAuth({db,initialPassword,now:()=>time});const origin='https://business.example',req=body=>new Request(origin+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const good=await auth.handle(req({email,password:initialPassword}),null,{address:'192.0.2.1'});assert.equal(good.status,200);assert.match(good.headers.get('set-cookie'),/; Secure/);
    const cookie=good.headers.get('set-cookie').split(';')[0];assert.ok(await auth.current(new Request(origin,{headers:{Cookie:cookie}})));time+=8*86400000;assert.equal(await auth.current(new Request(origin,{headers:{Cookie:cookie}})),null);
    for(let i=0;i<10;i++)assert.equal((await auth.handle(req({email:'absent@example.test',password:'wrong'}),null,{address:'192.0.2.2'})).status,401);
    auth=await createSaasAuth({db,initialPassword,now:()=>time});assert.equal((await auth.handle(req({email:'absent@example.test',password:'wrong'}),null,{address:'192.0.2.2'})).status,429);
    time+=16*60000;assert.equal((await auth.handle(req({email:'absent@example.test',password:'wrong'}),null,{address:'192.0.2.2'})).status,401);
  }finally{db.close();}
});

test('upgrade adopts the legacy Hetzner workspace without changing its saved project or ownership',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-saas-')),database=join(folder,'workspace.sqlite');
  const password='legacy-account-password',legacy=await startHetznerServer({env:{BUSINESS_ENGINE_AUTH_MODE:'legacy-basic',BUSINESS_ENGINE_USERNAME:'owner',BUSINESS_ENGINE_PASSWORD_HASH:hashPassword(password)},port:0,database,stageEngine:simulation});
  const response=await fetch(legacy.url+'/api/businesses',{method:'POST',headers:{Origin:legacy.url,Authorization:'Basic '+Buffer.from('owner:'+password).toString('base64'),'Content-Type':'application/json'},body:JSON.stringify({record:record('retained-project')})});assert.equal(response.status,201);await legacy.close();
  const upgraded=await fixture(t,{database});t.after(()=>rm(folder,{recursive:true,force:true}));const owner=await upgraded.login(),projects=await upgraded.call('/api/workspace',owner);assert.equal(projects.data.businesses.length,1);assert.equal(projects.data.businesses[0].id,'retained-project');assert.equal(owner.profile.company.id,'hetzner-owner');
});

test('first SaaS startup requires a private initial password and can read it from an operator-owned file',async t=>{
  await assert.rejects(startHetznerServer({env:{},port:0,database:':memory:',stageEngine:simulation}),/Configure BUSINESS_ENGINE_INITIAL_PASSWORD/);
  const folder=await mkdtemp(join(tmpdir(),'businessengine-bootstrap-')),secret=join(folder,'initial-password');await writeFile(secret,initialPassword,{mode:0o600});
  const f=await fixture(t,{env:{BUSINESS_ENGINE_INITIAL_PASSWORD_FILE:secret}});t.after(()=>rm(folder,{recursive:true,force:true}));
  const owner=await f.login();assert.equal(owner.profile.company.name,'Ethernal');assert.equal((await f.server.db.prepare('SELECT count(*) AS n FROM users').first()).n,1);
});
