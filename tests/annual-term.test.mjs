import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {customerSuccessFixture} from './fixtures/customer-success.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const term=(changes={})=>({startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-11-05',agreementReference:'Synthetic agreed annual dates, not an actual contract.',reason:'',reviewed:true,...changes});
const review=(changes={})=>({reviewedOn:'2026-12-06',decision:'follow_up',evidence:'Synthetic buyer discussion with a documented next action.',nextReviewOn:'2026-12-10',reviewed:true,...changes});
async function fixture(options){
 const f=await customerSuccessFixture(options),read=async()=>{const r=await f.request(f.scope+'/'+f.path+'/annual-term');assert.equal(r.status,200,await r.clone().text());return r.json();};
 const write=async(kind,body,extra={})=>{const s=await read();return f.request(f.scope+'/'+f.path+'/'+kind,{requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer?.workspaceRevision,...body,...extra});};
 const save=async(...args)=>{const r=await write(...args);assert.equal(r.status,201,await r.clone().text());return r.json();};
 const work=async(query='',owner)=>{const r=await f.request('/my-work?kind=annual_renewal'+query,undefined,owner);assert.equal(r.status,200);return r.json();};
 return {...f,readTerm:read,writeTerm:write,saveTerm:save,termWork:work};
}

test('annual dates require recorded handover and are not inferred from full payment',async t=>{
 const f=await fixture({handover:false});t.after(()=>f.close());let s=await f.readTerm();assert.equal(s.term,null);assert.equal(s.periodState,'dates_not_recorded');assert.equal(s.canEdit,false);assert.equal((await f.termWork()).total,0);assert.equal((await f.writeTerm('term-save',term())).status,409);
});

test('annual calendar drives reminders without changing quotes, money, service evidence or customer health',async t=>{
 const f=await fixture();t.after(()=>f.close());const original=(await f.snapshot()).pilots[0],n=(await f.db.prepare('SELECT total_changes() n').first()).n;assert.equal((await f.readTerm()).term,null);assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,n);let w=await f.termWork();assert.equal(w.total,1);assert.equal(w.items[0].dueOn,'');assert.match(w.items[0].title,/Record annual agreement dates/);
 await f.saveTerm('term-save',term());const s=await f.readTerm();assert.equal(s.term.version,1);assert.equal(s.term.actorId,'trusted-user');assert.equal(s.term.quoteId,f.quoteId);assert.equal(s.periodState,'within_recorded_period');assert.equal((await f.termWork()).total,0);w=await f.termWork('&period=all');assert.equal(w.items[0].dueOn,'2027-11-05');assert.equal(w.items[0].href,'#forge/sales-project/pilots/'+f.pilotId);
 const current=(await f.snapshot()).pilots[0];assert.deepEqual(current.annualOffer,original.annualOffer);for(const key of ['payment','assessment','assessmentDeadline','annualOnboarding','customerSuccess'])assert.deepEqual(current.data[key],original.data[key]);f.advance(366);assert.equal((await f.readTerm()).periodState,'recorded_period_ended');assert.equal((await f.termWork()).items[0].overdue,true);assert.equal((await f.snapshot()).pilots[0].status,'closed');
});

test('invalid annual date ranges, unsupported fields and unreviewed writes create no record',async t=>{
 const f=await fixture();t.after(()=>f.close());const before=(await f.readTerm()).revision;
 for(const change of [{endsOn:'2027-12-04'},{endsOn:'2027-12-07'},{endsOn:'2026-12-05'},{endsOn:'2027-02-30'},{startsOn:'not-a-date'},{reviewOn:'2026-12-05'},{reviewOn:'2027-12-06'},{agreementReference:'short'},{reviewed:false},{actorId:'spoofed'}])assert.equal((await f.writeTerm('term-save',term(change))).status,400,JSON.stringify(change));
 assert.equal((await f.readTerm()).revision,before);assert.equal((await f.writeTerm('renewal-review',review())).status,409);
});

test('leap-year annual dates and future agreed periods remain explicitly recorded, not activated',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term({startsOn:'2028-02-29',endsOn:'2029-02-28',reviewOn:'2029-02-01'}));const s=await f.readTerm();assert.equal(s.periodState,'before_recorded_period');assert.equal(s.term.endsOn,'2029-02-28');assert.equal((await f.writeTerm('renewal-review',review())).status,400);assert.equal(s.annualOffer.receivedCents,360000);
});

test('follow-up and non-renewal decisions retain history and a later observed follow-up resumes reminders',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());await f.saveTerm('renewal-review',review());assert.equal((await f.termWork()).total,0);assert.equal((await f.termWork('&period=all')).items[0].dueOn,'2026-12-10');f.advance(5);assert.equal((await f.termWork()).items[0].overdue,true);
 await f.saveTerm('renewal-review',review({reviewedOn:'2026-12-11',decision:'not_renewing',nextReviewOn:''}));assert.equal((await f.termWork('&period=all')).total,0);assert.equal((await f.readTerm()).term.renewalReview.decision,'not_renewing');assert.equal((await f.snapshot()).pilots[0].annualOffer.quoteStatus,'accepted');
 await f.saveTerm('renewal-review',review({reviewedOn:'2026-12-11',nextReviewOn:'2026-12-20',evidence:'Synthetic buyer reopened a discussion; no signed renewal is claimed.'}));assert.equal((await f.termWork('&period=all')).total,1);const events=(await f.dossier()).timeline.items.filter(e=>e.kind==='renewal-review');assert.equal(events.length,3);assert.equal(events[1].snapshot.data.annualTerm.renewalReview.decision,'not_renewing');
});

test('renewal evidence and chronological checks reject invented renewals and future or inconsistent reviews',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());
 for(const change of [{decision:'renewed'},{reviewed:false},{reviewedOn:'2026-12-07'},{reviewedOn:'2026-12-05'},{nextReviewOn:'2026-12-06'},{nextReviewOn:''},{decision:'not_renewing',nextReviewOn:'2026-12-10'},{evidence:'short'},{actorId:'untrusted'}])assert.equal((await f.writeTerm('renewal-review',review(change))).status,400,JSON.stringify(change));
 f.advance(2);await f.saveTerm('renewal-review',review({reviewedOn:'2026-12-08'}));assert.equal((await f.writeTerm('renewal-review',review({reviewedOn:'2026-12-07'}))).status,400);
});

test('term corrections require a reason, clear the current renewal decision and preserve earlier agreement snapshots',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());await f.saveTerm('renewal-review',review({decision:'not_renewing',nextReviewOn:''}));assert.equal((await f.writeTerm('term-save',term())).status,400);
 await f.saveTerm('term-save',term({reviewOn:'2027-10-30',reason:'Synthetic correction of the agreed review calendar.'}));const s=await f.readTerm();assert.equal(s.term.version,2);assert.equal(s.term.renewalReview,undefined);assert.equal((await f.termWork('&period=all')).items[0].dueOn,'2027-10-30');assert.equal((await f.dossier()).timeline.items.filter(e=>e.kind==='term-save').length,2);
});

test('annual quote corrections warn without preventing recording a real renewal discussion',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());const r=await f.db.prepare('SELECT id FROM sales_receipts WHERE quote_id=?').bind(f.quoteId).first();await f.commercial('receipts/'+r.id+'/void',{reason:'Synthetic annual receipt correction.'});let s=await f.readTerm();assert.equal(s.financialNeedsReview,true);assert.equal(s.canEdit,true);await f.saveTerm('renewal-review',review());s=await f.readTerm();assert.equal(s.financialNeedsReview,true);assert.equal((await f.work()).total,1);
});

test('a changed annual quote link requires explicit term correction and creates an unscheduled review task',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());await f.saveTerm('renewal-review',review({decision:'not_renewing',nextReviewOn:''}));
 await f.db.prepare("UPDATE forge_pilots SET data_json=json_set(data_json,'$.annualTerm.quoteId',?) WHERE id=?").bind(randomUUID(),f.pilotId).run();assert.equal((await f.readTerm()).quoteChanged,true);const w=await f.termWork();assert.equal(w.total,1);assert.equal(w.items[0].dueOn,'');assert.match(w.items[0].title,/Review changed annual quote link/);assert.equal((await f.writeTerm('renewal-review',review())).status,409);
 await f.saveTerm('term-save',term({reason:'Synthetic explicit correction of an inconsistent annual quote link.'}));assert.equal((await f.readTerm()).quoteChanged,false);assert.equal((await f.readTerm()).term.renewalReview,undefined);
});

test('stale Sales and FORGE revisions and repeated requests cannot overwrite or duplicate term history',async t=>{
 const f=await fixture();t.after(()=>f.close());const s=await f.readTerm(),body={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer.workspaceRevision,...term()};let r=await f.request(f.scope+'/'+f.path+'/term-save',body);assert.equal(r.status,201);r=await f.request(f.scope+'/'+f.path+'/term-save',body);assert.equal(r.status,200);assert.equal((await r.json()).reused,true);assert.equal((await f.request(f.scope+'/'+f.path+'/term-save',{...body,requestId:randomUUID(),reason:'Synthetic correction with a stale expected revision.'})).status,409);
 const fresh=await f.readTerm();await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();assert.equal((await f.writeTerm('renewal-review',review(),{expectedSalesRevision:fresh.annualOffer.workspaceRevision})).status,409);assert.equal((await f.dossier()).timeline.items.filter(e=>e.kind==='term-save').length,1);
});

test('a Sales write immediately before term transaction rejects the save without a partial update',async t=>{
 const f=await fixture();t.after(()=>f.close());const before=await f.readTerm(),batch=f.db.batch.bind(f.db);let changed=false;f.db.batch=async statements=>{if(!changed){changed=true;await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();}return batch(statements);};assert.equal((await f.writeTerm('term-save',term())).status,409);f.db.batch=batch;const after=await f.readTerm();assert.equal(after.revision,before.revision);assert.equal(after.term,null);
});

test('company scope, archive fences and reopened handover protect annual calendar writes and daily work',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.saveTerm('term-save',term());assert.equal((await f.termWork('&period=all','other-company')).total,0);assert.equal((await f.request(f.scope+'/'+f.path+'/annual-term',undefined,'other-company')).status,404);
 await f.onboarding('onboarding-reopen',{reason:'Synthetic correction of the recorded customer handover.'});assert.equal((await f.readTerm()).canEdit,false);assert.equal((await f.termWork('&period=all')).total,0);assert.equal((await f.writeTerm('renewal-review',review())).status,409);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.readTerm()).term.startsOn,'2026-12-06');assert.equal((await f.termWork('&period=all')).total,0);
});

test('historical Sales records retain renewal planning and foreign annual links expose no quote details',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.db.prepare("UPDATE jobs SET token='replaced-marketing-inputs' WHERE stage=3").run();assert.equal((await f.readTerm()).annualOffer.current,false);await f.saveTerm('term-save',term());assert.equal((await f.termWork('&period=all')).total,1);
 await f.db.prepare("INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) SELECT 'foreign-company','foreign-project',record_json,revision,mutation_token,created_at,updated_at FROM businesses WHERE owner_id='owner' AND id='sales-project'").run();await f.db.prepare("UPDATE sales_quotes SET reference='FOREIGN-QUOTE-DETAILS' WHERE id=?").bind(f.quoteId).run();await f.db.prepare("UPDATE sales_workspaces SET owner_id='foreign-company',business_id='foreign-project' WHERE id=?").bind(f.workspaceId).run();const s=await f.readTerm();assert.equal(s.canEdit,false);assert.equal(s.annualOffer.reference,undefined);assert.doesNotMatch(JSON.stringify(s),/FOREIGN-QUOTE-DETAILS/);assert.equal((await f.termWork('&period=all')).total,0);
});

test('annual agreement and renewal decision persist after a database restart',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'forge-term-')),database=join(folder,'test.sqlite');let f,db;try{f=await fixture({database});await f.saveTerm('term-save',term());await f.saveTerm('renewal-review',review());const id=f.pilotId;f.close();f=null;db=openSqliteDatabase(database);const data=JSON.parse((await db.prepare('SELECT data_json FROM forge_pilots WHERE id=?').bind(id).first()).data_json);assert.equal(data.annualTerm.endsOn,'2027-12-05');assert.equal(data.annualTerm.renewalReview.decision,'follow_up');assert.equal(data.payment.amountCents,100001);}finally{f?.close();db?.close();rmSync(folder,{recursive:true,force:true});}
});
