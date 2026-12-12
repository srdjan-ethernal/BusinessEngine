import test from 'node:test';
import assert from 'node:assert/strict';
import {startHetznerServer} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';
const bootstrap='synthetic-admin-bootstrap-password',email='srdjan@ethernal.tech';
const record={id:'retained-project',created:true,activeStep:1,params:{name:'Company robotics project',industry:'Robotics',region:'Europe',capital:150000,roi:18,advantages:'Engineering',website:'',linkedin:'',notes:''}};

async function fixture(t){
  const running=await startHetznerServer({env:{BUSINESS_ENGINE_INITIAL_PASSWORD:bootstrap},port:0,database:':memory:',stageEngine:simulation,durations:[100000,100000,100000,100000]});t.after(()=>running.close());
  async function call(path,{method='GET',body,cookie,scope,headers={}}={}){
    const response=await fetch(running.url+path,{method,redirect:'manual',headers:{Origin:running.url,...(cookie?{Cookie:cookie}:{}),...(scope?{'X-BusinessEngine-Scope':scope}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    const text=await response.text();let data;try{data=JSON.parse(text);}catch{}return {status:response.status,headers:response.headers,text,data};
  }
  async function login(user=email,password=bootstrap){const response=await call('/api/auth/login',{method:'POST',body:{email:user,password}});assert.equal(response.status,200,response.text);const cookie=response.headers.get('set-cookie').split(';')[0],me=await call('/api/auth/me',{cookie});return {cookie,scope:me.data.company.id+'/'+me.data.user.id,profile:me.data,redirectTo:response.data.redirectTo};}
  const owner=await login(),write=(path,body,method='POST',identity=owner)=>call(path,{...identity,method,body});
  const createUser=async(overrides={})=>{const response=await write('/api/admin/users',{name:'Team member',email:'member@example.test',password:'synthetic-member-password',active:true,isPlatformAdmin:false,memberships:[{companyId:owner.profile.company.id,role:'member'}],...overrides});assert.equal(response.status,201,response.text);return response.data.user;};
  return {running,call,login,owner,write,createUser};
}

test('platform administration lists every company and user without password or session material; company admins and members cannot access it',async t=>{
  const f=await fixture(t);await f.createUser({memberships:[{companyId:f.owner.profile.company.id,role:'admin'}]});const member=await f.login('member@example.test','synthetic-member-password');
  for(const path of ['/api/admin/overview','/admin','/admin.js','/admin.css']){assert.equal((await f.call(path,member)).status,403,path);assert.ok([302,401].includes((await f.call(path)).status));}
  assert.equal((await f.write('/api/admin/companies',{name:'Forged'},'POST',member)).status,403);
  const company=await f.write('/api/admin/companies',{name:'Second company'});assert.equal(company.status,201);
  const overview=await f.call('/api/admin/overview',f.owner);assert.equal(overview.status,200);assert.equal(overview.data.companies.length,2);assert.equal(overview.data.users.length,2);assert.equal(overview.data.companies.find(c=>c.name==='Ethernal').userCount,2);
  assert.doesNotMatch(overview.text,/password_hash|token_hash|scrypt\$|synthetic-/);
  for(const path of ['/admin','/admin.js','/admin.css'])assert.equal((await f.call(path,f.owner)).status,200,path);
  assert.equal((await f.write('/api/admin/companies',{name:'Cross site'},'POST',{...f.owner,headers:{Origin:'https://attacker.example'}})).status,403);
});

test('global user edits update profiles and memberships, revoke removed-company access and allow password resets, deactivation and reactivation',async t=>{
  const f=await fixture(t),user=await f.createUser(),member=await f.login('member@example.test','synthetic-member-password');
  const company=(await f.write('/api/admin/companies',{name:'Other company'})).data.company;
  const update=await f.write('/api/admin/users/'+user.id,{name:'Changed member',email:'changed@example.test',memberships:[{companyId:company.id,role:'admin'}]},'PUT');assert.equal(update.status,200,update.text);
  assert.equal((await f.call('/api/auth/me',member)).status,401);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:'member@example.test',password:'synthetic-member-password'}})).status,401);
  let next=await f.login('changed@example.test','synthetic-member-password');assert.equal(next.profile.company.id,company.id);assert.equal(next.profile.company.role,'admin');
  const reset=await f.write('/api/admin/users/'+user.id,{password:'synthetic-reset-password'},'PUT');assert.equal(reset.status,200);assert.equal((await f.call('/api/auth/me',next)).status,401);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:'changed@example.test',password:'synthetic-member-password'}})).status,401);next=await f.login('changed@example.test','synthetic-reset-password');
  assert.equal((await f.write('/api/admin/users/'+user.id,{active:false},'PUT')).status,200);assert.equal((await f.call('/api/workspace',next)).status,401);assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:'changed@example.test',password:'synthetic-reset-password'}})).status,401);
  assert.equal((await f.write('/api/admin/users/'+user.id,{active:true},'PUT')).status,200);await f.login('changed@example.test','synthetic-reset-password');
  const overview=(await f.call('/api/admin/overview',f.owner)).data,changed=overview.users.find(u=>u.id===user.id);assert.equal(changed.name,'Changed member');assert.deepEqual(changed.memberships.map(m=>[m.companyId,m.role]),[[company.id,'admin']]);
});

test('company deactivation archives saved projects and pauses jobs, blocks company access and keeps administrator recovery available',async t=>{
  const f=await fixture(t);await f.createUser();const member=await f.login('member@example.test','synthetic-member-password'),companyId=f.owner.profile.company.id;
  assert.equal((await f.write('/api/businesses',{record})).status,201);assert.equal((await f.write('/api/businesses/'+record.id+'/stages/1/start',{})).status,200);
  assert.equal((await f.write('/api/admin/companies/'+companyId,{name:'Ethernal renamed',active:false},'PUT')).status,200);
  const saved=await f.running.db.prepare('SELECT record_json FROM businesses WHERE owner_id=?').bind(companyId).first();assert.ok(JSON.parse(saved.record_json).archivedAt);assert.equal((await f.running.db.prepare('SELECT status FROM jobs WHERE owner_id=? AND stage=1').bind(companyId).first()).status,'paused');
  assert.equal((await f.call('/api/workspace',member)).status,401);assert.equal((await f.call('/api/workspace',f.owner)).status,403);
  assert.equal((await f.call('/app',f.owner)).headers.get('location'),'/admin');assert.equal((await f.call('/',f.owner)).status,200);assert.equal((await f.call('/admin',f.owner)).status,200);assert.equal((await f.call('/admin.css',f.owner)).status,200);
  const admin=await f.login();assert.equal(admin.redirectTo,'/admin');assert.equal((await f.call('/api/admin/overview',admin)).status,200);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:'member@example.test',password:'synthetic-member-password'}})).status,403);
  const row=await f.running.db.prepare('SELECT * FROM businesses WHERE owner_id=?').bind(companyId).first();await assert.rejects(f.running.db.prepare('UPDATE businesses SET record_json=? WHERE owner_id=? AND id=?').bind(JSON.stringify({...JSON.parse(row.record_json),archivedAt:null}),companyId,record.id).run(),/company_inactive/);
  assert.equal((await f.write('/api/admin/companies/'+companyId,{active:true},'PUT',admin)).status,200);
  const workspace=(await f.call('/api/workspace',admin)).data;assert.ok(workspace.businesses[0].archivedAt);assert.equal(workspace.businesses[0].params.name,record.params.name);assert.equal(workspace.businesses[0].phases[0].status,'paused');await f.login('member@example.test','synthetic-member-password');
});

test('validation is atomic, protects the current and last administrator, and rejects duplicate emails or invalid memberships',async t=>{
  const f=await fixture(t),path='/api/admin/users/'+f.owner.profile.user.id;
  assert.equal((await f.write(path,{active:false},'PUT')).status,409);assert.equal((await f.write(path,{isPlatformAdmin:false},'PUT')).status,409);assert.equal((await f.write(path,{memberships:[]},'PUT')).status,400);
  await assert.rejects(f.running.db.prepare('UPDATE users SET active=0 WHERE id=?').bind(f.owner.profile.user.id).run(),/last_platform_admin/);
  assert.equal((await f.write('/api/admin/users',{name:'Duplicate',email:email.toUpperCase(),password:'synthetic-password',memberships:[{companyId:f.owner.profile.company.id,role:'member'}]})).status,409);
  for(const memberships of [[{companyId:'missing',role:'member'}],[{companyId:f.owner.profile.company.id,role:'root'}],[{companyId:f.owner.profile.company.id,role:'member'},{companyId:f.owner.profile.company.id,role:'admin'}]])assert.equal((await f.write('/api/admin/users',{name:'Invalid',email:'invalid@example.test',password:'synthetic-password',memberships})).status,400);
  assert.equal((await f.write('/api/admin/companies/missing',{name:'Missing'},'PUT')).status,404);assert.equal((await f.write('/api/admin/users/missing',{name:'Missing'},'PUT')).status,404);
  assert.equal((await f.write('/api/admin/companies',{name:'Bad',active:'false'})).status,400);
  assert.equal((await f.running.db.prepare('SELECT count(*) AS n FROM users').first()).n,1);assert.deepEqual((await f.running.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('platform administrator promotion and demotion are enforced against live session roles',async t=>{
  const f=await fixture(t),user=await f.createUser(),first=await f.login('member@example.test','synthetic-member-password');
  assert.equal((await f.write('/api/admin/users/'+user.id,{isPlatformAdmin:true},'PUT')).status,200);assert.equal((await f.call('/api/auth/me',first)).status,401);
  const admin=await f.login('member@example.test','synthetic-member-password');assert.equal((await f.call('/api/admin/overview',admin)).status,200);
  assert.equal((await f.write('/api/admin/users/'+user.id,{isPlatformAdmin:false},'PUT')).status,200);assert.equal((await f.call('/api/admin/overview',admin)).status,401);
  const demoted=await f.login('member@example.test','synthetic-member-password');assert.equal((await f.call('/api/admin/overview',demoted)).status,403);
});

test('a password-only reset signs out every administrator session without changing memberships or account permissions',async t=>{
  const f=await fixture(t),other=await f.login(),before=(await f.call('/api/admin/overview',f.owner)).data.users.find(u=>u.id===f.owner.profile.user.id),path='/api/admin/users/'+before.id;
  const reset=await f.write(path,{password:'synthetic-own-reset-password'},'PUT');assert.equal(reset.status,200);
  for(const identity of [f.owner,other])assert.equal((await f.call('/api/auth/me',identity)).status,401);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email,password:bootstrap}})).status,401);
  const current=await f.login(email,'synthetic-own-reset-password'),after=(await f.call('/api/admin/overview',current)).data.users.find(u=>u.id===before.id);assert.deepEqual(after,before);
});

test('password resets reject invalid new passwords and cannot reactivate an inactive account',async t=>{
  const f=await fixture(t),user=await f.createUser({active:false}),path='/api/admin/users/'+user.id;
  for(const password of ['tiny','a'.repeat(257),'line\nbreak'])assert.equal((await f.write(path,{password},'PUT')).status,400);
  assert.equal((await f.write(path,{password:'synthetic-inactive-reset-password'},'PUT')).status,200);
  const saved=await f.running.db.prepare('SELECT active,is_platform_admin FROM users WHERE id=?').bind(user.id).first();assert.equal(saved.active,0);assert.equal(saved.is_platform_admin,0);
  assert.equal((await f.call('/api/auth/login',{method:'POST',body:{email:user.email,password:'synthetic-inactive-reset-password'}})).status,401);
});
