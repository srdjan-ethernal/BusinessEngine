import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renewalFixture,renewalProposal} from './fixtures/renewals.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createSalesEmail} from '../server/sales-email.mjs';
import {emailMock} from './fixtures/sales-email.mjs';

test('a renewal draft uses a separate scoped Sales quote with frozen annual tier and proposed dates',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const original=(await f.snapshot()).pilots[0],changes=(await f.db.prepare('SELECT total_changes() n').first()).n;let s=await f.renewalsRead();assert.equal(s.canCreate,true);assert.equal(s.offers.length,0);assert.equal(s.tiers.length,3);assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,changes);
 const created=await f.renewalsSave();assert.notEqual(created.quoteId,f.quoteId);s=await f.renewalsRead();assert.equal(s.canCreate,false);const offer=s.offers[0];assert.equal(offer.annualOffer.state,'draft');assert.equal(offer.sourceTermVersion,1);assert.equal(offer.annualOffer.totalCents,360000);assert.equal(offer.startsOn,'2027-12-06');assert.equal(offer.actorId,'trusted-user');
 const q=await f.db.prepare('SELECT * FROM sales_quotes WHERE id=?').bind(created.quoteId).first();assert.match(q.notes,/RENEWAL PROPOSAL/);assert.match(q.notes,/2027-12-06 to 2028-12-05/);assert.notEqual(q.opportunity_id,original.data.annualOpportunityId);const p=(await f.snapshot()).pilots[0];for(const key of ['annualQuoteId','annualOpportunityId','annualTier','payment','annualTerm','annualOnboarding'])assert.deepEqual(p.data[key],original.data[key]);assert.equal(p.annualOffer.receivedCents,360000);
 const w=await f.renewalWork();assert.equal(w.total,1);assert.equal(w.items[0].href,'#sales/sales-project/quotations/'+created.workspaceId+'/'+created.quoteId);
 const r=await f.request('/businesses/sales-project/sales?workspace='+created.workspaceId);const sales=(await r.json()).workspace;assert.ok(sales.forgeContracts.some(p=>p.annualQuoteId===created.quoteId));
});

test('buyer decisions, partial/full receipts and void corrections follow the exact renewal quote, separate from original receipts',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave();await f.renewalCommercial('quotes/'+o.quoteId+'/status',{status:'accepted'});let s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.state,'accepted_unpaid');assert.equal(s.totals.acceptedCents,360000);assert.equal((await f.renewalWork()).items[0].href,'#sales/sales-project/receipts/'+o.workspaceId+'/'+o.quoteId);
 await f.renewalCommercial('receipts',{quoteId:o.quoteId,amountCents:100000,receivedOn:'2026-12-06',reference:'Synthetic renewal partial receipt',notes:'No real transfer.'});s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.state,'accepted_partial');assert.equal(s.totals.balanceCents,260000);
 await f.renewalCommercial('receipts',{quoteId:o.quoteId,amountCents:260000,receivedOn:'2026-12-06',reference:'Synthetic renewal remaining receipt',notes:'No actual transfer.'});s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.state,'accepted_paid');assert.equal(s.totals.receivedCents,360000);assert.equal((await f.renewalWork()).total,0);assert.equal((await f.snapshot()).annualTotals.receivedCents,360000);
 const receipt=await f.db.prepare('SELECT id FROM sales_receipts WHERE quote_id=? AND amount_cents=260000').bind(o.quoteId).first();await f.renewalCommercial('receipts/'+receipt.id+'/void',{reason:'Synthetic correction of a renewal receipt.'});s=await f.renewalsRead();assert.equal(s.totals.balanceCents,260000);assert.equal(s.offers[0].annualOffer.voidedReceiptCount,1);assert.equal((await f.renewalWork()).total,1);assert.equal((await f.renewalsWrite()).status,409);
});

test('an existing open/accepted offer blocks duplicates; rejected/cancelled unpaid drafts allow a newly reviewed version',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());let o=await f.renewalsSave();assert.equal((await f.renewalsWrite()).status,409);await f.renewalCommercial('quotes/'+o.quoteId+'/status',{status:'rejected'});assert.equal((await f.renewalWork()).total,0);assert.equal((await f.renewalsRead()).canCreate,true);
 o=await f.renewalsSave(renewalProposal({tierId:'starter'}));assert.equal((await f.renewalsRead()).offers[1].annualOffer.totalCents,120000);await f.renewalCommercial('quotes/'+o.quoteId+'/status',{status:'cancelled'});o=await f.renewalsSave(renewalProposal({tierId:'enterprise'}));await f.renewalCommercial('quotes/'+o.quoteId+'/status',{status:'accepted'});assert.equal((await f.renewalsWrite()).status,409);assert.equal((await f.renewalsRead()).offers.length,3);
});

test('source period, frozen tiers, explicit review and no-overlap annual dates are required',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const before=(await f.renewalsRead()).revision;for(const change of [{tierId:'custom'},{reviewed:false},{startsOn:'2027-12-05'},{endsOn:'2027-12-07'},{endsOn:'2028-02-30'},{expectedTermVersion:2},{actorId:'spoofed'},{price:1}]){const r=await f.renewalsWrite(renewalProposal(change));assert.ok([400,409].includes(r.status),JSON.stringify(change));}assert.equal((await f.renewalsRead()).revision,before);assert.equal((await f.renewalsRead()).offers.length,0);
});

test('missing source period and non-renewal intent block drafting until a reviewed follow-up is recorded',async t=>{
 const f=await renewalFixture({withTerm:false});t.after(()=>f.close());assert.equal((await f.renewalsRead()).canCreate,false);
 await f.save(f.path+'/term-save',{startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-11-05',agreementReference:'Synthetic agreed annual dates.',reviewed:true,expectedSalesRevision:(await f.snapshot()).pilots[0].annualOffer.workspaceRevision});
 await f.save(f.path+'/renewal-review',{reviewedOn:'2026-12-06',decision:'not_renewing',evidence:'Synthetic customer expressed non-renewal intent.',nextReviewOn:'',reviewed:true,expectedSalesRevision:(await f.renewalsRead()).sourceAnnualOffer.workspaceRevision});assert.equal((await f.renewalsRead()).canCreate,false);assert.equal((await f.renewalsWrite()).status,409);
 await f.save(f.path+'/renewal-review',{reviewedOn:'2026-12-06',decision:'follow_up',evidence:'Synthetic customer later reopened discussion.',nextReviewOn:'2026-12-10',reviewed:true,expectedSalesRevision:(await f.renewalsRead()).sourceAnnualOffer.workspaceRevision});assert.equal((await f.renewalsRead()).canCreate,true);await f.renewalsSave();
});

test('source corrections mark existing proposals stale without changing their frozen dates or creating another open quote',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());await f.renewalsSave();const source=await f.renewalsRead();await f.save(f.path+'/term-save',{startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-10-30',agreementReference:'Synthetic corrected agreement reference.',reason:'Synthetic correction of review calendar only.',reviewed:true,expectedSalesRevision:source.sourceAnnualOffer.workspaceRevision});const s=await f.renewalsRead();assert.equal(s.offers[0].sourceChanged,true);assert.equal(s.offers[0].startsOn,'2027-12-06');assert.equal(s.canCreate,false);assert.equal((await f.renewalsWrite()).status,409);
});

test('frozen renewal quotes cannot be edited through legacy quote creation or update routes',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave(),base='/businesses/sales-project/sales/workspaces/'+o.workspaceId,revision=(await f.db.prepare('SELECT revision FROM sales_workspaces WHERE id=?').bind(o.workspaceId).first()).revision;
 const r=await f.request(base+'/quotes/'+o.quoteId,{expectedRevision:revision,items:[{description:'Altered',quantity:1,unitPriceCents:1}]});assert.equal(r.status,409);assert.equal((await f.renewalsRead()).offers[0].annualOffer.totalCents,360000);
});

test('renewal email review uses the linked quote and retains explicit recipient approval without dispatching anything',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave(),s=await f.renewalsRead(),entry=s.offers[0],job=randomUUID(),client=emailMock(),delivery=createSalesEmail({db:f.db,client,now:f.now,forgePolicy:true});t.after(()=>delivery.close());
 await f.db.prepare("INSERT INTO sales_ai_jobs(id,workspace_id,owner_id,business_id,opportunity_id,version,status,input_hash,snapshot_json,provider,model,quote_id,token_limit,created_at,updated_at) VALUES(?,?,'owner','sales-project',?,1,'ready','synthetic','{}','openai','test-model',?,1000,0,0)").bind(job,o.workspaceId,entry.opportunityId,o.quoteId).run();
 for(const [i,day] of [0,3,7,14].entries())await f.db.prepare('INSERT INTO sales_followups(id,workspace_id,opportunity_id,job_id,ordinal,day_offset,subject,body,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,0)').bind(randomUUID(),o.workspaceId,entry.opportunityId,job,i,day,'Synthetic renewal message '+i,'Synthetic reviewed text; no actual recipient contacted.').run();
 const w=await f.db.prepare('SELECT * FROM sales_workspaces WHERE id=?').bind(o.workspaceId).first(),before=(await f.db.prepare('SELECT total_changes() n').first()).n,response=await delivery.read(w,'email/opportunities/'+entry.opportunityId+'/review'),r=await response.json();assert.equal(response.status,200);assert.equal(r.review.messages.length,4);assert.match(r.review.messages[0].text,/RENEWAL PROPOSAL/);assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,before);assert.equal(client.sent.length,0);
 await assert.rejects(()=>delivery.action(w,{authorizeSending:false,approvalFingerprint:r.review.fingerprint},'email/opportunities/'+entry.opportunityId+'/queue',()=>{throw Error('Unexpected mutation');}),/approv|authoriz|review/i);assert.equal(client.sent.length,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_email_outbox').first()).n,0);
 await f.save(f.path+'/term-save',{startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-10-30',agreementReference:'Synthetic revised agreement for delivery context.',reason:'Synthetic source correction invalidates stale renewal delivery.',reviewed:true,expectedSalesRevision:(await f.renewalsRead()).sourceAnnualOffer.workspaceRevision});await assert.rejects(()=>delivery.read(w,'email/opportunities/'+entry.opportunityId+'/review'),/current|linked|quote/i);assert.equal(client.sent.length,0);
});

test('idempotency and stale FORGE/Sales contexts do not duplicate Sales opportunities or renewal ledger entries',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const s=await f.renewalsRead(),body={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.sourceAnnualOffer.workspaceRevision,expectedTermVersion:s.term.version,...renewalProposal()};let r=await f.request(f.scope+'/'+f.path+'/renewal-offer',body);assert.equal(r.status,201);r=await f.request(f.scope+'/'+f.path+'/renewal-offer',body);assert.equal(r.status,200);assert.equal((await r.json()).reused,true);assert.equal((await f.renewalsRead()).offers.length,1);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_quotes').first()).n,3);assert.equal((await f.request(f.scope+'/'+f.path+'/renewal-offer',{...body,requestId:randomUUID()})).status,409);
});

test('a Sales mutation immediately before draft transaction prevents partial quote/ledger creation',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const before=await f.renewalsRead(),batch=f.db.batch.bind(f.db);let changed=false;f.db.batch=async statements=>{if(!changed){changed=true;await f.db.prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();}return batch(statements);};assert.equal((await f.renewalsWrite()).status,409);f.db.batch=batch;const s=await f.renewalsRead();assert.equal(s.revision,before.revision);assert.equal(s.offers.length,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_quotes').first()).n,2);
});

test('historical source periods create drafts only in a current Sales workspace; archives and foreign companies remain isolated',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());await f.db.prepare("UPDATE jobs SET token='new-marketing-source' WHERE stage=3").run();assert.equal((await f.renewalsRead()).sourceAnnualOffer.current,false);assert.equal((await f.renewalsWrite()).status,409);await f.start();const created=await f.renewalsSave();assert.notEqual(created.workspaceId,f.workspaceId);assert.equal((await f.renewalWork('foreign-company')).total,0);assert.equal((await f.request(f.scope+'/'+f.path+'/renewal-offers',undefined,'foreign-company')).status,404);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.renewalsRead()).canCreate,false);assert.equal((await f.renewalWork()).total,0);assert.equal((await f.renewalsWrite()).status,409);
});

test('unavailable renewal links expose no foreign details and block another draft',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave();await f.db.prepare("UPDATE forge_pilots SET data_json=json_set(data_json,'$.renewalOffers[0].opportunityId',?) WHERE id=?").bind(randomUUID(),f.pilotId).run();const s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.available,false);assert.equal(s.offers[0].annualOffer.reference,undefined);assert.equal(s.canCreate,false);assert.equal((await f.renewalWork()).total,0);assert.equal((await f.renewalsWrite()).status,409);assert.equal((await f.db.prepare('SELECT status FROM sales_quotes WHERE id=?').bind(o.quoteId).first()).status,'draft');
});

test('a historical unaccepted renewal draft can be withdrawn with a reason and replaced in current Sales without deleting history',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave();await f.db.prepare("UPDATE jobs SET token='changed-after-renewal-draft' WHERE stage=3").run();let s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.current,false);assert.equal(s.offers[0].canWithdraw,true);
 const body={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.offers[0].annualOffer.workspaceRevision,quoteId:o.quoteId,reviewed:true,reason:'Synthetic withdrawal of an outdated unaccepted renewal draft.'};let r=await f.request(f.scope+'/'+f.path+'/renewal-offer-withdraw',body);assert.equal(r.status,201,await r.clone().text());r=await f.request(f.scope+'/'+f.path+'/renewal-offer-withdraw',body);assert.equal(r.status,200);assert.equal((await r.json()).reused,true);
 s=await f.renewalsRead();assert.equal(s.offers[0].annualOffer.quoteStatus,'cancelled');assert.equal(s.offers[0].withdrawal.actorId,'trusted-user');assert.equal((await f.renewalWork()).total,0);assert.equal((await f.db.prepare('SELECT stage FROM sales_opportunities WHERE id=?').bind(s.offers[0].opportunityId).first()).stage,'lost');assert.equal(s.canCreate,false);
 await f.start();assert.equal((await f.renewalsRead()).canCreate,true);const replacement=await f.renewalsSave();assert.notEqual(replacement.quoteId,o.quoteId);assert.notEqual(replacement.workspaceId,o.workspaceId);assert.equal((await f.renewalsRead()).offers.length,2);assert.equal((await f.dossier()).timeline.items.filter(e=>e.kind==='renewal-offer-withdraw').length,1);assert.equal((await f.snapshot()).pilots[0].annualOffer.receivedCents,360000);
});

test('withdrawal rejects wrong pilot quote, missing review, stale Sales context and any accepted renewal offer',async t=>{
 const f=await renewalFixture();t.after(()=>f.close());const o=await f.renewalsSave(),s=await f.renewalsRead(),base={requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.offers[0].annualOffer.workspaceRevision,quoteId:o.quoteId,reviewed:true,reason:'Synthetic reviewed withdrawal request with enough detail.'},path=f.scope+'/'+f.path+'/renewal-offer-withdraw';
 for(const [change,status] of [[{quoteId:f.quoteId},404],[{reviewed:false},400],[{reason:'short'},400],[{expectedSalesRevision:0},409]])assert.equal((await f.request(path,{...base,...change,requestId:randomUUID()})).status,status);
 await f.renewalCommercial('quotes/'+o.quoteId+'/status',{status:'accepted'});const latest=await f.renewalsRead();assert.equal(latest.offers[0].canWithdraw,false);assert.equal((await f.request(path,{...base,requestId:randomUUID(),expectedRevision:latest.revision,expectedSalesRevision:latest.offers[0].annualOffer.workspaceRevision})).status,409);assert.equal((await f.db.prepare('SELECT status FROM sales_quotes WHERE id=?').bind(o.quoteId).first()).status,'accepted');
});

test('renewal quote and source-term metadata survive database restart and appear in internal pilot history',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'forge-renewals-')),database=join(folder,'test.sqlite');let f,db;try{f=await renewalFixture({database});const o=await f.renewalsSave(),id=f.pilotId;assert.ok((await f.dossier()).timeline.items.some(e=>e.kind==='renewal-offer'));f.close();f=null;db=openSqliteDatabase(database);const d=JSON.parse((await db.prepare('SELECT data_json FROM forge_pilots WHERE id=?').bind(id).first()).data_json);assert.equal(d.renewalOffers[0].quoteId,o.quoteId);assert.equal(d.annualQuoteId!==o.quoteId,true);assert.equal(d.renewalOffers[0].sourceTermVersion,1);assert.equal((await db.prepare('SELECT total_cents FROM sales_quotes WHERE id=?').bind(o.quoteId).first()).total_cents,360000);}finally{f?.close();db?.close();rmSync(folder,{recursive:true,force:true});}
});
