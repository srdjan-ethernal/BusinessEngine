import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';

test('installed databases retain existing AI log sequences, payloads and research while gaining pitch runs',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'businessengine-pitch-upgrade-'));let upgraded;const filename=join(dir,'db.sqlite'),old=new DatabaseSync(filename);t.after(()=>{upgraded?.close();try{old.close();}catch{}rmSync(dir,{recursive:true,force:true});});
 for(const tag of ['0000_business_engine','0001_live_pmf','0002_plan_dossiers','0003_munito_dossiers','0004_ai_communication_logs','0005_live_gtm','0006_marketing','0007_domains','0008_flexible_dossier_pages','0009_starting_documents'])old.exec(readFileSync(new URL('../drizzle/'+tag+'.sql',import.meta.url),'utf8'));
 old.exec("INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES('owner','old-project','{}','token',1,1); INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES('old-run','owner','old-project','hash','job','paused',10,10000,1,1); INSERT INTO ai_communication_logs(sequence,id,owner_id,business_id,run_id,provider,event,created_at,payload_json) VALUES(42,'old-event','owner','old-project','old-run','openai','request_started',1,'{\"retained\":true}');");old.close();
 upgraded=openSqliteDatabase(filename);const event=await upgraded.prepare('SELECT * FROM ai_communication_logs WHERE id=?').bind('old-event').first();assert.equal(event.sequence,42);assert.equal(event.payload_json,'{"retained":true}');assert.equal((await upgraded.prepare('SELECT status FROM pmf_runs').first()).status,'paused');assert.deepEqual((await upgraded.prepare('PRAGMA foreign_key_check').all()).results,[]);
 await upgraded.prepare("DELETE FROM pmf_runs WHERE id='old-run'").run();assert.equal(await upgraded.prepare("SELECT id FROM ai_communication_logs WHERE id='old-event'").first(),null);
});
