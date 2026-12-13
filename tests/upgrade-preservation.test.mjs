import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {hashUserPassword} from '../server/saas-auth.mjs';
import {startHetznerServer} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';

test('adding comparative pilots preserves an earlier database, active job fence, PDF bytes, scores, settings and session',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'businessengine-upgrade-')),path=join(folder,'legacy.sqlite'),legacy=new DatabaseSync(path);
 let server,closed=false;try{
  const schema=await readFile(new URL('../server/schema.sql',import.meta.url),'utf8');legacy.exec(schema.split('CREATE TABLE IF NOT EXISTS comparative_pilots')[0]);
  const at=Date.now(),token=randomBytes(32).toString('hex'),user='legacy-user',owner='legacy-company',passwordHash=await hashUserPassword('synthetic-upgrade-password');
  legacy.prepare('INSERT INTO companies(id,name,created_at) VALUES(?,?,?)').run(owner,'Retained company',at);
  legacy.prepare("INSERT INTO companies(id,name,created_at) VALUES('hetzner-owner','Ethernal',?)").run(at);
  legacy.prepare('INSERT INTO users(id,email,name,password_hash,is_platform_admin,created_at) VALUES(?,?,?,?,1,?)').run(user,'legacy@example.test','Retained owner',passwordHash,at);
  legacy.prepare("INSERT INTO company_memberships(company_id,user_id,role,created_at) VALUES(?,?,'owner',?)").run(owner,user,at);
  legacy.prepare('INSERT INTO user_sessions(token_hash,user_id,company_id,created_at,expires_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update(token).digest('hex'),user,owner,at,at+86400000);
  const record={id:'retained-project',created:true,activeStep:1,params:{name:'Private retained project',industry:'Industrial services',region:'Europe',capital:100000,roi:18,advantages:'Delivery team',planCount:1},meta:{status:'planning'}};
  legacy.prepare('INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(owner,record.id,JSON.stringify(record),'retained-business-fence',at,at);
  legacy.prepare("INSERT INTO jobs(owner_id,business_id,stage,status,started_at,duration_ms,token,created_at,updated_at) VALUES(?,?,1,'running',?,18000,'retained-job-fence',?,?)").run(owner,record.id,at+3600000,at,at);
  legacy.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,lease_token,lease_expires,requests,tokens,reserved_tokens,request_limit,token_limit,created_at,updated_at) VALUES('retained-run',?,?,'brief','retained-job-fence','running','retained-lease',?,2,256,1000,1000,12000000,?,?)").run(owner,record.id,at+3600000,at,at);
  legacy.prepare("INSERT INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) VALUES('retained-run','research:0',?,?)").run(JSON.stringify({version:1,data:{findings:['Accepted work is preserved.']}}),at);
  const pdf=Buffer.from('%PDF-1.4 retained artifact bytes\n%%EOF');
  legacy.prepare("INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) VALUES('retained-run',?,?,1,'{}',?,24,?,'gemini','test-model')").run(owner,record.id,pdf,new Date(at).toISOString());
  legacy.prepare("INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?,?,1,'gemini',?,?,'[1]')").run(owner,record.id,new Date(at).toISOString(),JSON.stringify([{id:1,name:'Saved idea',score:73}]));
  legacy.prepare("INSERT INTO idea_evaluations(owner_id,business_id,stage,idea_id,ratings_json,provider,generated_at) VALUES(?,?,1,1,?,'gemini',?)").run(owner,record.id,JSON.stringify([{id:'finance',score:73,reasoning:'Original retained assessment.'}]),new Date(at).toISOString());
  legacy.prepare('INSERT INTO project_limits(owner_id,business_id,request_limit,token_limit,revision,updated_at,actor_id) VALUES(?,?,100,1000000,2,?,?)').run(owner,record.id,at,user);
  const tables=['companies','users','company_memberships','user_sessions','businesses','jobs','pmf_runs','pmf_checkpoints','plan_dossiers','stage_outputs','idea_evaluations','project_limits'];
  const before=Object.fromEntries(tables.map(table=>[table,legacy.prepare('SELECT * FROM '+table).all().map(r=>({...r}))]));legacy.close();closed=true;let generated=0;
  server=await startHetznerServer({env:{},database:path,port:0,backgroundInterval:100000,stageEngine:{...simulation,generateStage(){generated++;throw Error('Upgrade must not dispatch');}}});
  const headers={Cookie:'businessengine_session='+token};assert.equal((await fetch(server.url+'/api/auth/me',{headers})).status,200);
  const workspace=await (await fetch(server.url+'/api/workspace',{headers})).json();assert.equal(workspace.businesses[0].params.name,record.params.name);
  const pilots=await fetch(server.url+'/api/businesses/'+record.id+'/pilots',{headers});assert.equal(pilots.status,200);assert.equal((await pilots.json()).pilots.length,0);
  for(const table of tables)assert.deepEqual((await server.db.prepare('SELECT * FROM '+table).all()).results.map(r=>({...r})),before[table],table+' must survive the additive upgrade');
  assert.equal((await server.db.prepare('SELECT COUNT(*) n FROM comparative_pilots').first()).n,0);assert.equal(generated,0);assert.deepEqual((await server.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 }finally{if(!closed)legacy.close();await server?.close();await rm(folder,{recursive:true,force:true});}
});
