import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createApi} from '../server/api.mjs';
import {createProjectFinance} from '../server/project-finance.mjs';
import * as simulation from '../server/engine.mjs';
import {financialModel} from './fixtures/finance.mjs';

function fixture(path=':memory:'){
 const db=openSqliteDatabase(path),finance=createProjectFinance({db}),api=createApi({db,engine:simulation,finance});
 const call=async(suffix='',method='GET',body,owner='company-a',id='finance-project',actor='trusted-actor')=>{const r=await api.fetch(new Request('https://forge.test/api/businesses/'+id+(suffix?'/'+suffix:''),{method,headers:{Origin:'https://forge.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,actor);return {status:r.status,data:await r.json()};};
 const seed=async(owner='company-a',id='finance-project')=>{const r=await api.fetch(new Request('https://forge.test/api/businesses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({record:{id,created:true,params:{name:'Private finance project',industry:'Robotics',region:'Europe',capital:10000,roi:18,advantages:'Pilot engineering team',planCount:1}}})}),owner);assert.equal(r.status,201);};
 const save=(data=financialModel(),expectedRevision=0,extra={})=>call('finance/versions','POST',{requestId:randomUUID(),expectedRevision,data,changeReason:'Record synthetic planning assumptions.',...extra});
 return {db,call,seed,save};
}
test('preview is read-only; saved versions keep exact results, context, actor, history and independent exports',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const initial=await f.call('finance');assert.equal(initial.data.current,null);assert.equal(initial.data.revision,0);
 const before=await f.db.prepare('SELECT record_json,mutation_token FROM businesses').first();let preview=await f.call('finance/preview','POST',{data:financialModel()});assert.equal(preview.status,200);assert.equal(preview.data.result.scenarios.base.summary.closingCashCents,70000);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_finance').first()).n,0);
 assert.equal((await f.save()).status,201);let saved=(await f.call('finance')).data;assert.equal(saved.revision,1);assert.equal(saved.current.actorId,'trusted-actor');assert.deepEqual(saved.current.result,preview.data.result);
 const next=financialModel();next.scenarios.base.priceCents.value=12000;assert.equal((await f.save(next,1)).status,201);
 const old=(await f.call('finance/versions/1')).data;assert.equal(old.data.scenarios.base.priceCents.value,10000);assert.equal(old.result.scenarios.base.summary.closingCashCents,70000);
 const exported=await f.call('finance/export?version=1');assert.equal(exported.status,200);assert.deepEqual(exported.data.result,old.result);assert.equal(exported.data.calculatorVersion,undefined);assert.equal(exported.data.result.calculatorVersion,1);
 const csv=await f.call('finance/export?version=1&format=csv');assert.match(csv.data.csv,/"closingCashCents","70000"/);assert.match(csv.data.filename,/v1\.csv$/);
 assert.deepEqual(await f.db.prepare('SELECT record_json,mutation_token FROM businesses').first(),before);
 for(const table of ['pmf_runs','ai_communication_logs','sales_receipts','sales_quotes'])assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0);
});
test('stable save identity prevents duplicate history and conflicting/stale writers cannot overwrite assumptions',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const requestId=randomUUID();let r=await f.save(financialModel(),0,{requestId});assert.equal(r.status,201);
 r=await f.save(financialModel(),0,{requestId});assert.equal(r.status,200);assert.equal(r.data.reused,true);
 assert.equal((await f.save(financialModel(),1,{requestId,changeReason:'Different content for a reused request.'})).status,409);
 assert.equal((await f.save()).status,409);
 const results=await Promise.all([f.save(financialModel(),1),f.save(financialModel(),1)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 assert.equal((await f.call('finance')).data.versions.length,2);assert.equal((await f.db.prepare('SELECT revision FROM project_finance').first()).revision,2);
});
test('company and project scope applies to versions and exports; foreign context references and forged actors are rejected',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();await f.save();
 assert.equal((await f.call('finance/export','GET',undefined,'company-b')).status,404);await f.seed('company-b');assert.equal((await f.call('finance/versions/1','GET',undefined,'company-b')).status,404);
 await f.seed('company-a','other-project');assert.equal((await f.call('finance/versions/1','GET',undefined,'company-a','other-project')).status,404);
 const model=financialModel();model.thesisId=randomUUID();assert.equal((await f.save(model,1)).status,404);model.thesisId=null;model.candidateId=1;assert.equal((await f.save(model,1)).status,404);
 assert.equal((await f.save(financialModel(),1,{actorId:'forged'})).status,400);assert.equal((await f.save(financialModel(),1,{ownerId:'company-b'})).status,400);
});
test('archive blocks saves including races at the transaction boundary, while saved history remains readable',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();await f.save();const batch=f.db.batch;
 f.db.batch=async statements=>{await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42) WHERE owner_id='company-a'").run();return batch(statements);};
 assert.equal((await f.save(financialModel(),1)).status,409);f.db.batch=batch;
 assert.equal((await f.call('finance/export')).status,200);assert.equal((await f.call('finance')).data.project.archived,true);assert.equal((await f.save(financialModel(),1)).status,409);assert.equal((await f.call('finance')).data.versions.length,1);
});
test('retained financial versions survive reopen and project deletion cascades without affecting another company',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forge-finance-'));let f=fixture(join(dir,'data.sqlite'));t.after(async()=>{f.db.close();await rm(dir,{recursive:true,force:true});});await f.seed();await f.save();const snapshot=(await f.call('finance/versions/1')).data;f.db.close();f=fixture(join(dir,'data.sqlite'));
 assert.deepEqual((await f.call('finance/versions/1')).data,snapshot);await f.seed('company-b');
 const other={requestId:randomUUID(),expectedRevision:0,data:financialModel(),changeReason:'Other company has its own financial model.'};assert.equal((await f.call('finance/versions','POST',other,'company-b')).status,201);
 await f.db.prepare("DELETE FROM businesses WHERE owner_id='company-a'").run();assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_finance_versions').first()).n,1);assert.equal((await f.call('finance/versions/1','GET',undefined,'company-b')).status,200);assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
test('malformed requests, unsupported routes and invalid versions fail without creating financial data',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();
 for(const route of ['finance/versions/0','finance/versions/9999','finance/unknown'])assert.equal((await f.call(route)).status,404);
 assert.equal((await f.call('finance/export?version=not-a-version')).status,400);assert.equal((await f.call('finance/versions','PUT',{})).status,405);assert.equal((await f.call('finance/preview','POST',{data:financialModel(),ownerId:'forged'})).status,400);
 assert.equal((await f.save(financialModel(),0,{expectedRevision:200})).status,400);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_finance_versions').first()).n,0);
});
