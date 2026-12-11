import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createPublicFormSecurity} from '../server/public-form-security.mjs';
test('atomic persistent limits hold across concurrent workers without consuming another visitor allowance',async t=>{
 const db=openSqliteDatabase(':memory:');t.after(()=>db.close());const args={db,key:Buffer.alloc(32,1),now:()=>1796994000000},first=createPublicFormSecurity(args),second=createPublicFormSecurity(args);
 const results=await Promise.allSettled(Array.from({length:6},(_,i)=>(i%2?first:second).limit('198.51.100.1','campaign')));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,5);assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===429).length,1);
 await second.limit('198.51.100.2','campaign');
});
test('a pre-security database gains empty approval tables without approving or deleting previous data',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'businessengine-security-upgrade-')),file=join(dir,'old.sqlite');let upgraded;t.after(async()=>{upgraded?.close();await rm(dir,{recursive:true,force:true});});
 const schema=await readFile(new URL('../server/schema.sql',import.meta.url),'utf8'),old=new DatabaseSync(file);
 old.exec(schema.split('CREATE TABLE IF NOT EXISTS public_form_limits')[0]);
 old.prepare('INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('owner','retained-project','{}',1,'token',1,1);old.close();
 upgraded=openSqliteDatabase(file);
 assert.equal((await upgraded.prepare('SELECT COUNT(*) AS n FROM businesses').first()).n,1);
 for(const table of ['sales_email_approvals','marketing_lead_reviews','marketing_visitors','public_form_limits'])assert.equal((await upgraded.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n,0);
});
