import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const legacySchema=['0000_business_engine','0001_live_pmf','0002_plan_dossiers'].map(tag=>read(`../drizzle/${tag}.sql`)).join('\n');
const pdf=new Uint8Array([37,80,68,70,45,0,255,128,13,10]);
function seed(db,provider='gemini'){
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(legacySchema);
  db.prepare('INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('owner','business','{}','mutation',1,1);
  db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES (?,?,?,?,?,'paused',?,?,?,?)").run('run','owner','business','brief','job',1000,12000000,1,1);
  db.prepare('INSERT INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) VALUES (?,?,?,?)').run('run','research:0','{"saved":true}',1);
  const insert=db.prepare('INSERT INTO plan_dossiers(run_id,owner_id,business_id,idea_id,document_json,pdf_bytes,page_count,generated_at,provider,model) VALUES (?,?,?,?,?,?,?,?,?,?)');
  for(let id=1;id<=100;id++)insert.run('run','owner','business',id,JSON.stringify({ideaId:id,provider}),pdf,24,'2026-12-09T10:00:00Z',provider,'legacy-model');
}

test('Node and prepared D1 upgrades use exactly the same data-preserving SQL',()=>{
  assert.equal(read('../server/migrate-munito.sql'),read('../drizzle/0003_munito_dossiers.sql'));
});

test('opening an installed SQLite database upgrades the provider CHECK and preserves all 100 PDFs',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-munito-upgrade-')),filename=join(folder,'workspace.sqlite');
  t.after(()=>rm(folder,{recursive:true,force:true}));
  let legacy=new DatabaseSync(filename);seed(legacy);legacy.close();
  for(let attempt=0;attempt<2;attempt++){
    const db=openSqliteDatabase(filename);
    try{
      const rows=(await db.prepare('SELECT * FROM plan_dossiers ORDER BY idea_id').all()).results;
      assert.equal(rows.length,100);
      for(const [index,row] of rows.entries()){
        assert.equal(row.idea_id,index+1);assert.equal(row.provider,'gemini');assert.equal(row.model,'legacy-model');
        assert.deepEqual(row.pdf_bytes,pdf);assert.equal(row.document_json,JSON.stringify({ideaId:index+1,provider:'gemini'}));
      }
      assert.equal((await db.prepare('SELECT value_json FROM pmf_checkpoints').first()).value_json,'{"saved":true}');
      assert.match((await db.prepare("SELECT sql FROM sqlite_schema WHERE name='plan_dossiers'").first()).sql,/'munito'/);
      assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name='plan_dossiers_before_munito'").first()).count,0);
      await db.prepare("UPDATE plan_dossiers SET provider='munito' WHERE idea_id=100").run();
      assert.equal((await db.prepare('SELECT provider FROM plan_dossiers WHERE idea_id=100').first()).provider,'munito');
      await db.prepare("UPDATE plan_dossiers SET provider='gemini' WHERE idea_id=100").run();
      assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
      if(attempt===1){await db.prepare("DELETE FROM businesses WHERE owner_id='owner' AND id='business'").run();assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').first()).count,0);}
    }finally{db.close();}
  }
});

test('a failed installed-database upgrade rolls back every table change and leaves saved PDFs intact',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'businessengine-munito-rollback-')),filename=join(folder,'workspace.sqlite');
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const legacy=new DatabaseSync(filename);seed(legacy);
  // Corrupt historical provenance using SQLite's explicit repair mode. A new
  // CHECK must fail the upgrade instead of dropping or partially copying rows.
  legacy.exec("PRAGMA ignore_check_constraints=ON; UPDATE plan_dossiers SET provider='unknown' WHERE idea_id=50; PRAGMA ignore_check_constraints=OFF;");
  legacy.close();
  assert.throws(()=>openSqliteDatabase(filename),/CHECK constraint failed/);
  const reopened=new DatabaseSync(filename);
  try{
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM plan_dossiers').get().count,100);
    assert.deepEqual(reopened.prepare('SELECT pdf_bytes FROM plan_dossiers WHERE idea_id=50').get().pdf_bytes,pdf);
    assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name='plan_dossiers_before_munito'").get().count,0);
    assert.doesNotMatch(reopened.prepare("SELECT sql FROM sqlite_schema WHERE name='plan_dossiers'").get().sql,/'munito'/);
  }finally{reopened.close();}
});
