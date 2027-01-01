import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {annualFixture} from './fixtures/annual.mjs';
import {ONBOARDING_STEPS,onboardingItems} from '../server/annual-onboarding.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';

const items=(status='todo',dueOn='')=>ONBOARDING_STEPS.map(s=>({id:s.id,status,dueOn,evidence:status==='todo'?'':'Synthetic reviewed evidence, no real customer action.'}));
async function helpers(f){
 const read=async(owner)=>{const r=await f.request(f.scope+'/'+f.path+'/onboarding',undefined,owner);assert.equal(r.status,200);return r.json();};
 const write=async(kind,body={},options={})=>{const s=await read();return f.request(f.scope+'/'+f.path+'/'+kind,{requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer?.workspaceRevision,...body,...options});};
 const save=async(...args)=>{const r=await write(...args);assert.equal(r.status,201,await r.clone().text());return r.json();};
 const paid=async()=>{await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});await f.commercial('receipts',{quoteId:f.quoteId,amountCents:360000,receivedOn:'2026-12-06',reference:'Synthetic annual receipt',notes:'No real transfer.'});};
 const work=async(owner)=>{const r=await f.request('/my-work?kind=annual_onboarding&period=all',undefined,owner);assert.equal(r.status,200);return r.json();};
 return {read,write,save,paid,work};
}

test('onboarding validates the exact checklist, evidence, dates and unsupported fields',()=>{
 assert.deepEqual(onboardingItems(items().reverse()).map(r=>r.id),ONBOARDING_STEPS.map(s=>s.id));
 for(const list of [items().slice(1),[items()[0],...items().slice(0,4)],items().map((r,i)=>i? r:{...r,id:'unknown'}),items().map((r,i)=>i?r:{...r,status:'done',evidence:'short'}),items().map((r,i)=>i?r:{...r,status:'blocked',evidence:''}),items().map((r,i)=>i?r:{...r,dueOn:'2026-02-30'}),items().map((r,i)=>i?r:{...r,actorId:'spoofed'}),items().map((r,i)=>i?r:{...r,evidence:'x'.repeat(1501)})])assert.throws(()=>onboardingItems(list));
});

test('prepare onboarding before payment, keep deadlines and blockers, then explicitly review fully paid handover',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f),before=await f.snapshot();let s=await h.read();assert.equal(s.canEdit,true);assert.equal(s.canHandover,false);assert.equal((await h.work()).total,0);
 const partial=items('todo','2026-12-09');partial[0]={...partial[0],status:'blocked',evidence:'Synthetic buyer has not confirmed scope.'};partial[1]={...partial[1],dueOn:'2026-12-07'};
 await h.save('onboarding-save',{items:partial});s=await h.read();assert.equal(s.blockedCount,1);assert.equal(s.actorId,'trusted-user');let w=await h.work();assert.equal(w.total,1);assert.equal(w.items[0].dueOn,'2026-12-07');assert.equal(w.items[0].href,'#forge/sales-project/pilots/'+f.pilotId);
 await h.save('onboarding-save',{items:items('done')});assert.equal((await h.write('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'})).status,409);
 await h.paid();s=await h.read();assert.equal(s.canHandover,true);assert.equal((await h.write('onboarding-handover',{reviewed:false,handedOverOn:'2026-12-06'})).status,409);assert.equal((await h.write('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-07'})).status,400);
 await h.save('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'});s=await h.read();assert.equal(s.handover.handedOverOn,'2026-12-06');assert.equal(s.handover.actorId,'trusted-user');assert.equal(s.canEdit,false);assert.equal(s.canReopen,true);assert.equal((await h.work()).total,0);assert.equal((await f.snapshot()).pilots[0].status,before.pilots[0].status);
 const d=await f.dossier();assert.ok(d.timeline.items.some(e=>e.kind==='onboarding-handover'));assert.equal(d.pilot.data.annualOnboarding.items.length,5);
});

test('reopening requires a reason, preserves history, and receipt corrections flag a recorded handover for review',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f);await h.paid();await h.save('onboarding-save',{items:items('done')});await h.save('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'});
 assert.equal((await h.write('onboarding-save',{items:items()})).status,409);assert.equal((await h.write('onboarding-reopen',{reason:'short'})).status,400);
 const receipt=await f.db.prepare('SELECT id FROM sales_receipts WHERE quote_id=?').bind(f.quoteId).first();await f.commercial('receipts/'+receipt.id+'/void',{reason:'Synthetic receipt correction for testing.'});assert.equal((await h.read()).handoverNeedsReview,true);let w=await h.work();assert.equal(w.total,1);assert.match(w.items[0].title,/Review recorded customer handover/);
 await h.save('onboarding-reopen',{reason:'Synthetic correction of previous customer handover review.'});const s=await h.read();assert.equal(s.handover,null);assert.equal(s.canEdit,true);assert.equal(s.canHandover,false);assert.ok((await f.dossier()).timeline.items.some(e=>e.kind==='onboarding-handover'));
});

test('onboarding saves and handovers reject stale FORGE and Sales context; identical replays keep one event',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f),s=await h.read(),body={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer.workspaceRevision,items:items()};
 let r=await f.request(f.scope+'/'+f.path+'/onboarding-save',body);assert.equal(r.status,201);r=await f.request(f.scope+'/'+f.path+'/onboarding-save',body);assert.equal(r.status,200);assert.equal((await r.json()).reused,true);
 assert.equal((await f.request(f.scope+'/'+f.path+'/onboarding-save',{...body,requestId:randomUUID()})).status,409);
 const fresh=await h.read();await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});assert.equal((await h.write('onboarding-save',{items:items()},{expectedSalesRevision:fresh.annualOffer.workspaceRevision})).status,409);
 assert.equal((await f.dossier()).timeline.items.filter(e=>e.kind==='onboarding-save').length,1);
});

test('a Sales change between onboarding read and transaction prevents the handover atomically',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f);await h.paid();await h.save('onboarding-save',{items:items('done')});const before=await h.read(),batch=f.db.batch.bind(f.db);let changed=false;
 f.db.batch=async statements=>{if(!changed){changed=true;await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();}return batch(statements);};
 const r=await h.write('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'});assert.equal(r.status,409);f.db.batch=batch;const after=await h.read();assert.equal(after.revision,before.revision);assert.equal(after.handover,null);assert.equal((await f.dossier()).timeline.items.filter(e=>e.kind==='onboarding-handover').length,0);
});

test('onboarding and daily work are company scoped, archive fenced and retain historical Sales links',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f);await h.paid();assert.equal((await h.work('foreign-company')).total,0);
 const r=await f.request(f.scope+'/'+f.path+'/onboarding',undefined,'foreign-company');assert.equal(r.status,404);
 await f.db.prepare("UPDATE jobs SET token='superseded-marketing' WHERE stage=3").run();assert.equal((await h.read()).annualOffer.current,false);await h.save('onboarding-save',{items:items('done')});await h.save('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'});
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();const s=await h.read();assert.equal(s.canReopen,false);assert.equal((await h.work()).total,0);assert.equal((await h.write('onboarding-reopen',{reason:'Synthetic archived attempt with sufficient text.'})).status,409);
});

test('a changed tier price or unavailable quote cannot authorize handover or disclose a foreign quote',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f);await h.paid();await h.save('onboarding-save',{items:items('done')});
 await f.db.prepare('UPDATE sales_quotes SET total_cents=total_cents+100 WHERE id=?').bind(f.quoteId).run();assert.equal((await h.read()).canHandover,false);
 await f.db.prepare("INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) SELECT 'foreign-company','foreign-project',record_json,revision,mutation_token,created_at,updated_at FROM businesses WHERE owner_id='owner' AND id='sales-project'").run();await f.db.prepare("UPDATE sales_workspaces SET owner_id='foreign-company',business_id='foreign-project' WHERE id=?").bind(f.workspaceId).run();const s=await h.read();assert.equal(s.annualOffer.available,false);assert.equal(s.annualOffer.reference,undefined);assert.equal(s.canEdit,false);assert.equal((await h.work()).total,0);
});

test('a rejected annual offer removes preparation work while retaining the saved checklist without handover',async t=>{
 const f=await annualFixture();t.after(()=>f.close());const h=await helpers(f);await h.save('onboarding-save',{items:items('blocked')});assert.equal((await h.work()).total,1);
 await f.commercial('quotes/'+f.quoteId+'/status',{status:'rejected'});assert.equal((await h.work()).total,0);const s=await h.read();assert.equal(s.items[0].status,'blocked');assert.equal(s.canHandover,false);assert.equal(s.handover,null);
});

test('onboarding checklist survives a database restart without changing pilot payment or guarantee terms',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'forge-onboarding-')),database=join(folder,'test.sqlite');let f,db;
 try{f=await annualFixture({database});const h=await helpers(f);await h.save('onboarding-save',{items:items('blocked','2026-12-09')});const id=f.pilotId,original=(await f.snapshot()).pilots[0].data;f.close();f=null;db=openSqliteDatabase(database);const p=JSON.parse((await db.prepare('SELECT data_json FROM forge_pilots WHERE id=?').bind(id).first()).data_json);assert.equal(p.annualOnboarding.items[0].dueOn,'2026-12-09');assert.deepEqual(p.payment,original.payment);assert.equal(p.assessmentDeadline,original.assessmentDeadline);}
 finally{f?.close();db?.close();rmSync(folder,{recursive:true,force:true});}
});
