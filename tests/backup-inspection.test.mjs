import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {inspectBackup} from '../scripts/verify-backup.mjs';

test('backup inspection is read-only, summarizes retained state and never copies project or credential contents into its output',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'backup-inspection-')),filename=join(folder,'copy.sqlite');t.after(()=>rm(folder,{recursive:true,force:true}));const db=openSqliteDatabase(filename);
 await db.prepare("INSERT INTO businesses(owner_id,id,record_json,mutation_token,created_at,updated_at) VALUES('owner','private-id',?,'fence',1,1)").bind(JSON.stringify({params:{name:'PRIVATE_TITLE'},archivedAt:123})).run();
 await db.prepare("INSERT INTO jobs(owner_id,business_id,stage,status,duration_ms,token,created_at,updated_at) VALUES('owner','private-id',1,'paused',1000,'PRIVATE_TOKEN',1,1)").run();db.close();
 const before=await readFile(filename),report=await inspectBackup(filename);assert.equal(report.ok,true);assert.equal(report.archivedProjects,1);assert.equal(report.counts.businesses,1);assert.deepEqual(report.jobStatuses,[{status:'paused',count:1}]);assert.match(report.sha256,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(report),/PRIVATE_TITLE|PRIVATE_TOKEN|private-id/);assert.deepEqual(await readFile(filename),before);
});
test('a corrupt backup is rejected and inspection does not create a missing database',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'bad-backup-'));t.after(()=>rm(folder,{recursive:true,force:true}));const filename=join(folder,'corrupt.sqlite');await writeFile(filename,'This is not SQLite');await assert.rejects(inspectBackup(filename));const missing=join(folder,'missing.sqlite');await assert.rejects(inspectBackup(missing),{code:'ENOENT'});await assert.rejects(readFile(missing),{code:'ENOENT'});
});
