import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';
test('existing research database upgrades per-stage uniqueness while retaining PDFs, requests, checkpoints and AI logs',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'businessengine-gtm-')),filename=join(directory,'legacy.sqlite');t.after(()=>rm(directory,{recursive:true,force:true}));
  const legacy=new DatabaseSync(filename);
  for(const name of ['0000_business_engine','0001_live_pmf','0002_plan_dossiers','0003_munito_dossiers','0004_ai_communication_logs'])legacy.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));
  legacy.prepare('INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('owner','project','{}','mutation',1,1);
  legacy.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES ('pmf','owner','project','brief','job','complete',1000,12000000,1,1)").run();
  legacy.prepare("INSERT INTO pmf_checkpoints VALUES ('pmf','research:0','{\"retained\":true}',1)").run();
  legacy.prepare("INSERT INTO pmf_requests(id,run_id,reserved_tokens,status,created_at) VALUES ('paid','pmf',120,'reserved',1)").run();
  const pdf=new Uint8Array([37,80,68,70,45,255,0]);
  legacy.prepare("INSERT INTO plan_dossiers VALUES ('pmf','owner','project',1,'{}',?,24,'2026-12-09T10:00:00Z','gemini','test-model')").run(pdf);
  legacy.prepare("INSERT INTO ai_communication_logs(id,owner_id,business_id,run_id,provider,event,created_at) VALUES ('log','owner','project','pmf','gemini','request_started',1)").run();legacy.close();
  for(let attempt=0;attempt<2;attempt++){
    const db=openSqliteDatabase(filename);
    try{
      assert.equal((await db.prepare("SELECT stage FROM pmf_runs WHERE id='pmf'").first()).stage,1);
      assert.deepEqual((await db.prepare('SELECT pdf_bytes FROM plan_dossiers').first()).pdf_bytes,pdf);
      assert.equal((await db.prepare('SELECT value_json FROM pmf_checkpoints').first()).value_json,'{"retained":true}');
      assert.equal((await db.prepare('SELECT id FROM pmf_requests').first()).id,'paid');assert.equal((await db.prepare('SELECT id FROM ai_communication_logs').first()).id,'log');
      if(attempt===0)await db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,stage,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES ('gtm','owner','project',2,'brief','job2','paused',1000,12000000,2,2)").run();
      assert.equal((await db.prepare('SELECT count(*) AS n FROM pmf_runs').first()).n,2);
      await assert.rejects(db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,stage,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES ('duplicate','owner','project',2,'other','job3','paused',1000,12000000,2,2)").run(),/UNIQUE/);
      assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
    }finally{db.close();}
  }
});
