import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createSaasAuth} from '../server/saas-auth.mjs';

const oldEmail='srdjan@ethernat.tech',correctEmail='srdjan@ethernal.tech',password='synthetic-migration-only-password';
async function legacyDatabase(filename){
  const db=openSqliteDatabase(filename);await createSaasAuth({db,initialPassword:password});
  const user=await db.prepare('SELECT * FROM users').first();
  await db.prepare('UPDATE users SET email=? WHERE id=?').bind(oldEmail,user.id).run();
  await db.exec('DROP TABLE app_data_migrations');
  return {db,user:{...user,email:oldEmail}};
}
const request=(email,password)=>new Request('https://business.example/api/auth/login',{method:'POST',headers:{Origin:'https://business.example','Content-Type':'application/json'},body:JSON.stringify({email,password})});

test('installed owner email is corrected once while the account, password, memberships and projects remain intact',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-email-'));let db;
  try{
    const filename=join(folder,'workspace.sqlite'),legacy=await legacyDatabase(filename);db=legacy.db;
    const record=JSON.stringify({id:'saved-business',params:{name:'Saved project'},created:true});await db.prepare('INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES (?,?,?,?,?,?)').bind('hetzner-owner','saved-business',record,'saved-token',1,1).run();
    const memberships=(await db.prepare('SELECT * FROM company_memberships').all()).results;
    await db.prepare('INSERT INTO user_sessions(token_hash,user_id,company_id,created_at,expires_at) VALUES (?,?,?,?,?)').bind('a'.repeat(64),legacy.user.id,'hetzner-owner',1,Date.now()+86400000).run();
    db.close();db=openSqliteDatabase(filename);const migrated=await db.prepare('SELECT * FROM users').first();
    assert.deepEqual({...migrated},{...legacy.user,email:correctEmail});assert.deepEqual((await db.prepare('SELECT * FROM company_memberships').all()).results,memberships);assert.equal((await db.prepare('SELECT record_json FROM businesses WHERE id=?').bind('saved-business').first()).record_json,record);assert.equal((await db.prepare('SELECT count(*) AS n FROM user_sessions').first()).n,0);
    const auth=await createSaasAuth({db});assert.equal((await auth.handle(request(correctEmail,password),null,{address:'192.0.2.1'})).status,200);assert.equal((await auth.handle(request(oldEmail,password),null,{address:'192.0.2.1'})).status,401);
    // A later deliberate admin edit must not be silently undone at startup.
    await db.prepare('UPDATE users SET email=? WHERE id=?').bind(oldEmail,migrated.id).run();db.close();db=openSqliteDatabase(filename);assert.equal((await db.prepare('SELECT email FROM users WHERE id=?').bind(migrated.id).first()).email,oldEmail);
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  }finally{db?.close();await rm(folder,{recursive:true,force:true});}
});

test('correction never merges accounts or overwrites an already registered corrected email',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-email-conflict-'));let db;
  try{
    const filename=join(folder,'workspace.sqlite'),legacy=await legacyDatabase(filename);db=legacy.db;
    await db.prepare('INSERT INTO users(id,email,name,password_hash,is_platform_admin,active,created_at) VALUES (?,?,?,?,0,1,1)').bind('other-user',correctEmail,'Different account',legacy.user.password_hash).run();
    await db.prepare('INSERT INTO user_sessions(token_hash,user_id,company_id,created_at,expires_at) VALUES (?,?,?,?,?)').bind('b'.repeat(64),legacy.user.id,'hetzner-owner',1,Date.now()+86400000).run();
    const before=(await db.prepare('SELECT * FROM users ORDER BY id').all()).results;db.close();db=openSqliteDatabase(filename);assert.deepEqual((await db.prepare('SELECT * FROM users ORDER BY id').all()).results,before);assert.equal((await db.prepare('SELECT count(*) AS n FROM user_sessions').first()).n,1);
  }finally{db?.close();await rm(folder,{recursive:true,force:true});}
});

test('an account that does not match the original owner membership is not renamed',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-email-custom-'));let db;
  try{
    const filename=join(folder,'workspace.sqlite'),legacy=await legacyDatabase(filename);db=legacy.db;
    await db.prepare("UPDATE company_memberships SET role='member' WHERE user_id=?").bind(legacy.user.id).run();db.close();db=openSqliteDatabase(filename);assert.equal((await db.prepare('SELECT email FROM users WHERE id=?').bind(legacy.user.id).first()).email,oldEmail);
  }finally{db?.close();await rm(folder,{recursive:true,force:true});}
});
