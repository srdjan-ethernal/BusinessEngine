import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {customerSuccessFixture,successReview} from './fixtures/customer-success.mjs';

test('customer success starts only after handover and never assumes an initial outcome or health status',async t=>{
 const f=await customerSuccessFixture({handover:false});t.after(()=>f.close());const s=await f.successRead();assert.equal(s.canEdit,false);assert.equal(s.saved,null);assert.equal((await f.successWork()).total,0);
 assert.equal((await f.successWrite('success-review',successReview())).status,409);assert.equal((await f.successWrite('success-schedule',{nextReviewOn:'2026-12-10',notes:'Synthetic first review agenda.'})).status,409);
});

test('planning follows actual task dates and a saved review creates the next action without changing commercial records',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());const original=(await f.snapshot()).pilots[0],changeCount=(await f.db.prepare('SELECT total_changes() n').first()).n;
 assert.equal((await f.successRead()).saved,null);assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,changeCount);let w=await f.successWork();assert.equal(w.total,1);assert.equal(w.items[0].dueOn,'');assert.equal(w.items[0].href,'#forge/sales-project/pilots/'+f.pilotId);
 await f.successSave('success-schedule',{nextReviewOn:'2026-12-10',notes:'Synthetic discussion of measured customer outcomes.'});assert.equal((await f.successWork()).total,0);w=await f.successWork('&period=all');assert.equal(w.items[0].dueOn,'2026-12-10');assert.equal((await f.successRead()).saved.lastReview,undefined);
 await f.successSave('success-review',successReview({health:'at_risk'}));let s=await f.successRead();assert.equal(s.saved.lastReview.health,'at_risk');assert.equal(s.saved.lastReview.actorId,'trusted-user');assert.equal(s.saved.reviewCount,1);f.advance(5);w=await f.successWork();assert.equal(w.total,1);assert.equal(w.items[0].overdue,true);assert.match(w.items[0].title,/Review customer risk/);assert.equal(w.items[0].detail,successReview().nextAction);
 const current=(await f.snapshot()).pilots[0];assert.deepEqual(current.annualOffer,original.annualOffer);for(const key of ['payment','assessment','assessmentDeadline','annualOnboarding'])assert.deepEqual(current.data[key],original.data[key]);assert.equal(current.status,'closed');
});

test('review validation rejects invented statuses, unsupported fields, missing evidence and inconsistent dates',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());const before=(await f.successRead()).revision;
 for(const changes of [{health:'renewed'},{reviewed:false},{outcome:'short'},{evidence:''},{nextAction:'short'},{reviewedOn:'2026-12-07'},{reviewedOn:'2026-12-05'},{reviewedOn:'2026-02-30'},{nextReviewOn:'2026-12-06'},{nextReviewOn:'not-a-date'},{evidence:'x'.repeat(1501)},{actorId:'spoofed'}])assert.equal((await f.successWrite('success-review',successReview(changes))).status,400,JSON.stringify(changes).slice(0,90));
 assert.equal((await f.successWrite('success-schedule',{nextReviewOn:'2026-12-05',notes:'A sufficiently long review agenda.'})).status,400);assert.equal((await f.successWrite('success-pause',{reason:'short'})).status,400);assert.equal((await f.successRead()).revision,before);
});

test('pausing hides reminders without deleting outcomes, and a new plan resumes without inventing a healthy status',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());await f.successSave('success-review',successReview({health:'blocked'}));await f.successSave('success-pause',{reason:'Synthetic buyer requested a temporary check-in pause.'});let s=await f.successRead();assert.equal(s.saved.paused,true);assert.equal(s.saved.lastReview.health,'blocked');assert.equal((await f.successWork('&period=all')).total,0);assert.equal((await f.successWrite('success-pause',{reason:'A repeated pause must not duplicate history.'})).status,409);
 await f.successSave('success-schedule',{nextReviewOn:'2026-12-11',notes:'Synthetic buyer agreed a new follow-up discussion.'});s=await f.successRead();assert.equal(s.saved.paused,false);assert.equal(s.saved.lastReview.health,'blocked');assert.equal(s.saved.reviewCount,1);assert.equal((await f.successWork('&period=all')).total,1);
});

test('later reviews retain previous events and cannot move the latest observation backwards',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());await f.successSave('success-review',successReview({health:'at_risk'}));f.advance(2);await f.successSave('success-review',successReview({reviewedOn:'2026-12-08',health:'healthy'}));assert.equal((await f.successRead()).saved.reviewCount,2);assert.equal((await f.successWrite('success-review',successReview({reviewedOn:'2026-12-07'}))).status,400);assert.equal((await f.successWrite('success-schedule',{nextReviewOn:'2026-12-08',notes:'An invalid plan before the last completed review.'})).status,400);
 const events=(await f.dossier()).timeline.items.filter(e=>e.kind==='success-review');assert.equal(events.length,2);assert.equal(events[0].snapshot.data.customerSuccess.lastReview.health,'healthy');assert.equal(events[1].snapshot.data.customerSuccess.lastReview.health,'at_risk');
});

test('financial corrections remain visible but do not prevent recording actual customer evidence',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());const r=await f.db.prepare('SELECT id FROM sales_receipts WHERE quote_id=?').bind(f.quoteId).first();await f.commercial('receipts/'+r.id+'/void',{reason:'Synthetic correction of a previously recorded annual receipt.'});let s=await f.successRead();assert.equal(s.financialNeedsReview,true);assert.equal(s.canEdit,true);await f.successSave('success-review',successReview({health:'blocked'}));s=await f.successRead();assert.equal(s.saved.lastReview.health,'blocked');assert.equal(s.financialNeedsReview,true);assert.equal((await f.work()).total,1);
});

test('stale revisions and duplicate requests cannot overwrite reviews or append repeated events',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());const s=await f.successRead(),body={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer.workspaceRevision,...successReview()};
 let r=await f.request(f.scope+'/'+f.path+'/success-review',body);assert.equal(r.status,201);r=await f.request(f.scope+'/'+f.path+'/success-review',body);assert.equal(r.status,200);assert.equal((await r.json()).reused,true);assert.equal((await f.request(f.scope+'/'+f.path+'/success-review',{...body,requestId:randomUUID()})).status,409);
 const fresh=await f.successRead();await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();assert.equal((await f.successWrite('success-review',successReview(),{expectedSalesRevision:fresh.annualOffer.workspaceRevision})).status,409);assert.equal((await f.successRead()).saved.reviewCount,1);
});

test('a Sales write immediately before the transaction rejects a stale customer review atomically',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());const before=await f.successRead(),batch=f.db.batch.bind(f.db);let injected=false;
 f.db.batch=async statements=>{if(!injected){injected=true;await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();}return batch(statements);};
 assert.equal((await f.successWrite('success-review',successReview())).status,409);f.db.batch=batch;const s=await f.successRead();assert.equal(s.revision,before.revision);assert.equal(s.saved,null);
});

test('company isolation, archives and reopened handover keep reviews private and read only',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());await f.successSave('success-review',successReview());assert.equal((await f.successWork('&period=all','foreign-company')).total,0);assert.equal((await f.request(f.scope+'/'+f.path+'/customer-success',undefined,'foreign-company')).status,404);
 await f.onboarding('onboarding-reopen',{reason:'Synthetic customer handover correction with retained history.'});assert.equal((await f.successRead()).canEdit,false);assert.equal((await f.successWork('&period=all')).total,0);assert.equal((await f.successWrite('success-review',successReview())).status,409);assert.equal((await f.successRead()).saved.reviewCount,1);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.successRead()).canEdit,false);assert.equal((await f.successWork('&period=all')).total,0);
});

test('historical Sales workspaces retain customer reviews; unavailable annual links expose no foreign quote detail',async t=>{
 const f=await customerSuccessFixture();t.after(()=>f.close());await f.db.prepare("UPDATE jobs SET token='superseded-customer-marketing' WHERE stage=3").run();assert.equal((await f.successRead()).annualOffer.current,false);await f.successSave('success-review',successReview());assert.equal((await f.successWork('&period=all')).total,1);
 await f.db.prepare("INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) SELECT 'foreign-company','foreign-project',record_json,revision,mutation_token,created_at,updated_at FROM businesses WHERE owner_id='owner' AND id='sales-project'").run();await f.db.prepare("UPDATE sales_quotes SET reference='FOREIGN-DETAIL' WHERE id=?").bind(f.quoteId).run();await f.db.prepare("UPDATE sales_workspaces SET owner_id='foreign-company',business_id='foreign-project' WHERE id=?").bind(f.workspaceId).run();const s=await f.successRead();assert.equal(s.canEdit,false);assert.equal(s.annualOffer.reference,undefined);assert.doesNotMatch(JSON.stringify(s),/FOREIGN-DETAIL/);assert.equal((await f.successWork('&period=all')).total,0);
});

test('saved customer review and pause survive a database restart',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'forge-success-')),database=join(folder,'test.sqlite');let f,db;
 try{f=await customerSuccessFixture({database});await f.successSave('success-review',successReview());await f.successSave('success-pause',{reason:'Synthetic pause for restart verification.'});const id=f.pilotId;f.close();f=null;db=openSqliteDatabase(database);const p=JSON.parse((await db.prepare('SELECT data_json FROM forge_pilots WHERE id=?').bind(id).first()).data_json);assert.equal(p.customerSuccess.paused,true);assert.equal(p.customerSuccess.lastReview.health,'healthy');assert.equal(p.customerSuccess.nextReviewOn,'2026-12-10');}
 finally{f?.close();db?.close();rmSync(folder,{recursive:true,force:true});}
});
