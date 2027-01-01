import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {getDocumentProxy,extractText} from 'unpdf';
import {salesFixture} from './fixtures/sales.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {createForgeService} from '../server/forge-service.mjs';
import {createMyWork} from '../server/my-work.mjs';
import {annualOfferTotals} from '../server/annual-offer.mjs';
import {createApi} from '../server/api.mjs';
import * as engine from '../server/engine.mjs';

async function fixture(){
 let time=Date.UTC(2026,11,1,12);const now=()=>time,f=await salesFixture({now});await f.start();await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();
 const api=createApi({db:f.db,engine,forge:createForgeService({db:f.db,now}),sales:f.sales,myWork:createMyWork({db:f.db,now}),now});
 const request=(path,body,owner='owner')=>api.fetch(new Request('https://annual.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://annual.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,'trusted-user');
 const scope='/businesses/sales-project/forge',snapshot=async()=>{const r=await request(scope);assert.equal(r.status,200);return r.json();};
 const save=async(path,body={})=>{const r=await request(scope+'/'+path,{requestId:randomUUID(),expectedRevision:(await snapshot()).revision,...body});assert.equal(r.status,201,await r.clone().text());return r.json();};
 await save('blueprint',{data:forgeBlueprint()});const p=await save('pilots',{buyerCompany:'Synthetic annual buyer',buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:'',startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic pre-agreed scope and criteria, no actual contract.'}),pilotId=p.pilotId,path='pilots/'+pilotId;
 await save(path+'/offer');await save(path+'/payment',{reference:'Synthetic pilot receipt, excluded from annual totals'});await save(path+'/start',{startedOn:'2026-12-01'});time+=3*86400000;await save(path+'/assess',{results:forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic measured evidence against the pre-agreed test set.'}))});time+=2*86400000;await save(path+'/close');await save(path+'/annual',{tierId:'growth'});
 const s=await snapshot(),quoteId=s.pilots[0].data.annualQuoteId,workspaceId=s.pilots[0].annualOffer.workspaceId;
 const commercial=async(path,body)=>{const w=await f.db.prepare('SELECT revision FROM sales_workspaces WHERE id=?').bind(workspaceId).first(),r=await request('/businesses/sales-project/sales/workspaces/'+workspaceId+'/'+path,{expectedRevision:w.revision,...body});assert.equal(r.status,200,await r.clone().text());return r.json();};
 const work=async(owner='owner')=>{const r=await request('/my-work?kind=annual_payment',undefined,owner);assert.equal(r.status,200);return r.json();};
 const dossier=async()=>{const r=await request(scope+'/'+path+'/dossier');assert.equal(r.status,200);return r.json();};
 return {...f,api,request,scope,snapshot,save,pilotId,path,quoteId,workspaceId,commercial,work,dossier};
}

test('annual tracking separates draft acceptance, partial/full receipts and void corrections from pilot money',async t=>{
 const f=await fixture();t.after(()=>f.close());let s=await f.snapshot(),a=s.pilots[0].annualOffer;assert.equal(a.state,'draft');assert.equal(a.totalCents,360000);assert.equal(a.receivedCents,0);assert.equal(a.priceMatchesFrozenTier,true);assert.equal(s.annualTotals.acceptedCents,0);assert.equal((await f.work()).total,0);
 const changes=(await f.db.prepare('SELECT total_changes() n').first()).n;await f.snapshot();assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,changes);
 await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});s=await f.snapshot();a=s.pilots[0].annualOffer;assert.equal(a.state,'accepted_unpaid');assert.equal(a.balanceCents,360000);assert.equal(s.annualTotals.acceptedCents,360000);let w=await f.work();assert.equal(w.total,1);assert.equal(w.items[0].dueOn,'');assert.equal(w.items[0].href,'#sales/sales-project/receipts/'+f.workspaceId+'/'+f.quoteId);
 await f.commercial('receipts',{quoteId:f.quoteId,amountCents:100000,receivedOn:'2026-12-06',reference:'Synthetic partial annual receipt',notes:'Owner-recorded synthetic amount.'});a=(await f.snapshot()).pilots[0].annualOffer;assert.equal(a.state,'accepted_partial');assert.equal(a.balanceCents,260000);assert.equal(a.receivedCents,100000);
 await f.commercial('receipts',{quoteId:f.quoteId,amountCents:260000,receivedOn:'2026-12-06',reference:'Synthetic remaining annual receipt',notes:'No actual transfer.'});s=await f.snapshot();a=s.pilots[0].annualOffer;assert.equal(a.state,'accepted_paid');assert.equal(s.annualTotals.receivedCents,360000);assert.equal(s.annualTotals.balanceCents,0);assert.equal((await f.work()).total,0);
 const receipt=await f.db.prepare('SELECT id FROM sales_receipts WHERE quote_id=? AND amount_cents=260000').bind(f.quoteId).first();await f.commercial('receipts/'+receipt.id+'/void',{reason:'Synthetic correction of an incorrectly entered receipt.'});a=(await f.snapshot()).pilots[0].annualOffer;assert.equal(a.state,'accepted_partial');assert.equal(a.voidedReceiptCount,1);assert.equal(a.receivedCents,100000);assert.equal((await f.work()).total,1);assert.equal((await f.work('other-company')).total,0);
});

test('annual balances survive superseded Sales inputs and duplicates count only once; archived projects leave My work',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});await f.db.prepare("UPDATE jobs SET token='superseded-marketing' WHERE stage=3").run();let s=await f.snapshot();assert.equal(s.pilots[0].annualOffer.current,false);assert.equal((await f.work()).total,1);
 const p=await f.db.prepare('SELECT * FROM forge_pilots WHERE id=?').bind(f.pilotId).first();await f.db.prepare('INSERT INTO forge_pilots(id,owner_id,business_id,blueprint_id,status,data_json,actor_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(randomUUID(),p.owner_id,p.business_id,p.blueprint_id,p.status,p.data_json,p.actor_id,p.created_at,p.updated_at).run();s=await f.snapshot();assert.equal(s.annualTotals.offers,1);assert.equal(s.annualTotals.acceptedCents,360000);assert.equal((await f.work()).total,1);assert.equal(annualOfferTotals([s.pilots[0],s.pilots[0]]).acceptedCents,360000);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.work()).total,0);assert.equal((await f.snapshot()).pilots[0].annualOffer.totalCents,360000);
});

test('changed or inconsistent links and amounts are flagged without inventing an annual conversion',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.db.prepare('UPDATE sales_quotes SET total_cents=total_cents+100 WHERE id=?').bind(f.quoteId).run();let a=(await f.snapshot()).pilots[0].annualOffer;assert.equal(a.priceMatchesFrozenTier,false);assert.equal(a.totalCents,360100);
 const p=(await f.snapshot()).pilots[0];p.data.annualOpportunityId=randomUUID();await f.db.prepare('UPDATE forge_pilots SET data_json=? WHERE id=?').bind(JSON.stringify(p.data),f.pilotId).run();a=(await f.snapshot()).pilots[0].annualOffer;assert.equal(a.available,false);assert.equal(a.reference,undefined);assert.equal((await f.work()).total,0);
});

test('dossier downloads and history pages detect Sales changes even when FORGE revision is unchanged',async t=>{
 const f=await fixture();t.after(()=>f.close());const before=await f.dossier();await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});assert.equal((await f.snapshot()).revision,before.revision);
 for(const format of ['pdf?','export?','dossier?offset=50&']){const r=await f.request(f.scope+'/'+f.path+'/'+format+'revision='+before.revision+'&salesRevision='+before.annualOffer.workspaceRevision);assert.equal(r.status,409,format);}
 const fresh=await f.dossier();assert.equal(fresh.annualOffer.state,'accepted_unpaid');assert.match(fresh.report.sections[5].body,/accepted \(owner recorded\)/);assert.match(fresh.report.sections[5].body,/remaining against accepted quote EUR 3,600.00/);
 const response=await f.request(f.scope+'/'+f.path+'/pdf?revision='+fresh.revision+'&salesRevision='+fresh.annualOffer.workspaceRevision);assert.equal(response.status,200);const pdf=await getDocumentProxy(new Uint8Array(await response.arrayBuffer()));try{assert.match((await extractText(pdf,{mergePages:true})).text.replace(/\s+/g,' '),/Annual quote .*accepted \(owner recorded\)/);}finally{await pdf.loadingTask.destroy();}
});

test('a Sales write during dossier assembly is rejected instead of mixing quote and payment snapshots',async t=>{
 const f=await fixture();t.after(()=>f.close());const prepare=f.db.prepare.bind(f.db);
 f.db.prepare=sql=>sql==='SELECT revision FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=?'?{bind(...args){const statement=prepare(sql).bind(...args);return {async first(){await prepare('UPDATE sales_workspaces SET revision=revision+1 WHERE id=?').bind(f.workspaceId).run();return statement.first();}};}}:prepare(sql);
 const r=await f.request(f.scope+'/'+f.path+'/dossier');assert.equal(r.status,409);assert.match(JSON.stringify(await r.json()),/annual Sales records changed/);f.db.prepare=prepare;
});

test('an annual link into another company cannot expose quote details or create payment work',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.db.prepare("INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) SELECT 'other-company','foreign-project',record_json,revision,mutation_token,created_at,updated_at FROM businesses WHERE owner_id='owner' AND id='sales-project'").run();
 await f.db.prepare("UPDATE sales_quotes SET reference='FOREIGN-QUOTE-DETAIL' WHERE id=?").bind(f.quoteId).run();await f.db.prepare("UPDATE sales_workspaces SET owner_id='other-company',business_id='foreign-project' WHERE id=?").bind(f.workspaceId).run();const s=await f.snapshot();assert.equal(s.pilots[0].annualOffer.available,false);assert.doesNotMatch(JSON.stringify(s),/FOREIGN-QUOTE-DETAIL/);assert.equal((await f.work()).total,0);
});

for(const status of ['rejected','cancelled'])test(status+' annual offers stay visible without an accepted balance or payment task',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.commercial('quotes/'+f.quoteId+'/status',{status});const s=await f.snapshot();assert.equal(s.pilots[0].annualOffer.state,status);assert.equal(s.pilots[0].annualOffer.balanceCents,null);assert.equal(s.annualTotals.acceptedCents,0);assert.equal((await f.work()).total,0);
});

test('excess legacy receipts are flagged without a negative balance or an automatic refund',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});await f.db.prepare("INSERT INTO sales_receipts(id,workspace_id,quote_id,reference,amount_cents,received_on,notes,created_at) VALUES(?,?,?,'Synthetic legacy overpayment',360100,'2026-12-06','Synthetic imported record; not an actual transfer.',0)").bind(randomUUID(),f.workspaceId,f.quoteId).run();const s=await f.snapshot(),a=s.pilots[0].annualOffer;assert.equal(a.state,'overpaid');assert.equal(a.balanceCents,0);assert.equal(a.overpaidCents,100);assert.equal(s.annualTotals.reviewCount,1);assert.equal((await f.work()).total,0);
});
