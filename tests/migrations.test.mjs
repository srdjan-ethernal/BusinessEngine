import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const historicalMigrations=['0000_business_engine','0001_live_pmf','0002_plan_dossiers'].map(tag=>({
  tag,
  sql:readFileSync(new URL(`../drizzle/${tag}.sql`,import.meta.url),'utf8')
}));
const nodeSchema=readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8');
const quoteIdentifier=name=>'"'+name.replaceAll('"','""')+'"';

function applyPreparedMigrations(db){
  // Drizzle prepares each breakpoint segment separately. Using exec() here
  // would hide missing separators because it executes every SQL statement.
  for(const migration of historicalMigrations){
    for(const sql of migration.sql.split('--> statement-breakpoint')){
      if(sql.trim())db.prepare(sql).run();
    }
  }
}

function schemaSnapshot(db){
  const objects=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  return {
    // Include original constraints and partial-index predicates alongside
    // PRAGMA structure; table_info alone would miss CHECK/UNIQUE differences.
    objects:objects.map(object=>({...object,sql:object.sql?.replace(/\s+/g,'').toLowerCase()})),
    tables:objects.filter(object=>object.type==='table').map(({name})=>({
      name,
      columns:db.prepare(`PRAGMA table_info(${quoteIdentifier(name)})`).all(),
      foreignKeys:db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(name)})`).all(),
      indexes:db.prepare(`PRAGMA index_list(${quoteIdentifier(name)})`).all()
        .sort((a,b)=>a.name.localeCompare(b.name))
        .map(({seq,...index})=>({...index,columns:db.prepare(`PRAGMA index_xinfo(${quoteIdentifier(index.name)})`).all()}))
    }))
  };
}

test('historical prepared migrations create the complete Node schema and preserve data when repeated',()=>{
  const migrated=new DatabaseSync(':memory:');
  const canonical=new DatabaseSync(':memory:');
  try{
    migrated.exec('PRAGMA foreign_keys=ON');
    canonical.exec(nodeSchema);
    applyPreparedMigrations(migrated);
    const expected=schemaSnapshot(canonical);
    assert.deepEqual(schemaSnapshot(migrated),expected,'Every migration statement must execute through a prepared breakpoint segment');
    for(const name of ['pmf_runs','pmf_checkpoints','pmf_requests','stage_metadata','plan_dossiers']){
      assert.ok(expected.tables.some(table=>table.name===name),`Missing live-PMF table: ${name}`);
    }
    assert.ok(expected.objects.some(object=>object.name==='pmf_active_business'&&object.type==='index'),'The active-business partial unique index must exist');

    migrated.prepare('INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('owner','robot-business','{}','mutation',1,1);
    migrated.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES (?,?,?,?,?,'paused',?,?,?,?)").run('run','owner','robot-business','brief','job',300,8000000,1,1);
    migrated.prepare('INSERT INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) VALUES (?,?,?,?)').run('run','research:0','{"saved":true}',1);

    applyPreparedMigrations(migrated);
    assert.deepEqual(schemaSnapshot(migrated),expected,'Repeating migrations must preserve all schema objects and constraints');
    assert.equal(migrated.prepare('SELECT value_json FROM pmf_checkpoints WHERE run_id=? AND task_key=?').get('run','research:0').value_json,'{"saved":true}','Repeating migrations must preserve saved research');
    migrated.exec(nodeSchema);
    assert.deepEqual(schemaSnapshot(migrated),expected,'Node schema must apply cleanly after migrations');
    applyPreparedMigrations(canonical);
    assert.deepEqual(schemaSnapshot(canonical),expected,'Prepared migrations must also apply idempotently after Node initialization');
    assert.deepEqual(migrated.prepare('PRAGMA foreign_key_check').all(),[]);
    assert.throws(()=>migrated.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at) VALUES (?,?,?,?,?,'paused',?,?,?,?)").run('duplicate','owner','robot-business','second-brief','second-job',300,8000000,2,2),/UNIQUE constraint failed/,'The partial unique index must prevent duplicate active research runs');
  }finally{
    migrated.close();
    canonical.close();
  }
});
