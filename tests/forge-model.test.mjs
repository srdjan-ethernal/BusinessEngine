import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {salesFixture} from './fixtures/sales.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {createForgeService,modelReadiness,pilotCommission} from '../server/forge-service.mjs';
import {FORGE_RULES,forgeVentureSchema,withForgePlanSchema,validateForgeVenture} from '../server/forge-policy.mjs';
import {plansSchemaFor} from '../server/live-schemas.mjs';
import {marketingSchemaFor,validateMarketing} from '../server/marketing-spec.mjs';
import {validateSchema} from '../server/openai-client.mjs';
import {createApi} from '../server/api.mjs';
import * as engine from '../server/engine.mjs';
import {marketingPackage} from './fixtures/marketing.mjs';

async function fixture(){let time=Date.UTC(2026,11,1,12);const f=await salesFixture({now:()=>time});await f.start();await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();const forge=createForgeService({db:f.db,now:()=>time}),api=createApi({db:f.db,engine,forge,sales:f.sales,now:()=>time});
 const call=async(path='',body,owner='owner')=>{const r=await api.fetch(new Request('https://sales.test/api/businesses/sales-project/forge'+(path?'/'+path:''),{method:body?'POST':'GET',headers:{Origin:'https://sales.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,'trusted-user');return {status:r.status,data:await r.json()};};
 const save=async(path,body)=>call(path,{requestId:randomUUID(),expectedRevision:(await call()).data.revision,...body});
 const setup=async()=>{assert.equal((await save('blueprint',{data:forgeBlueprint()})).status,201);const partner=await save('partners',{name:'Synthetic partner',company:'Synthetic partner company',email:'partner@example.test'});assert.equal(partner.status,201);const p=await save('pilots',{buyerCompany:'Synthetic buyer company',buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:partner.data.id,startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic written criteria agreement, no actual customer.'});assert.equal(p.status,201,JSON.stringify(p.data));return p.data.pilotId;};
 const commercial=async(path,body)=>{const r=await api.fetch(new Request('https://sales.test/api/businesses/sales-project/sales/workspaces/'+f.snapshot.workspace.id+'/'+path,{method:'POST',headers:{Origin:'https://sales.test','Content-Type':'application/json'},body:JSON.stringify({expectedRevision:(await f.db.prepare('SELECT revision FROM sales_workspaces WHERE id=?').bind(f.snapshot.workspace.id).first()).revision,...body})}),'owner','trusted-user');return {status:r.status,data:await r.json()};};
 return {...f,commercial,call,save,setup,advance:days=>{time+=days*86400000;}};
}
test('FORGE schemas constrain B2B, owned domain RAG, three annual tiers and LinkedIn explainer scripts',()=>{
 const b=forgeBlueprint();validateSchema(b.venture,forgeVentureSchema);validateForgeVenture(b.venture);assert.equal(FORGE_RULES.referral.pilotGrossBasisPoints,5000);assert.deepEqual(FORGE_RULES.marketing,['linkedin']);
 const schema=withForgePlanSchema(plansSchemaFor(1));assert.ok(schema.properties.plans.items.required.includes('forgeVenture'));
 const invalid=structuredClone(b.venture);invalid.customerType='B2C';assert.throws(()=>validateSchema(invalid,forgeVentureSchema));
 const tiers=structuredClone(b.venture);tiers.annualTiers[2].id='growth';assert.throws(()=>validateForgeVenture(tiers));
 const marketing=marketingPackage();marketing.posts=marketing.posts.filter(p=>p.platform==='linkedin').map(p=>({...p,videoScript:'Synthetic explainer script with shots, narration, captions, buyer problem, AI workflow and a paid-pilot invitation.'}));validateMarketing(marketing,marketingSchemaFor(false,true));marketing.posts[0].platform='facebook';assert.throws(()=>validateMarketing(marketing,marketingSchemaFor(false,true)));
});
test('a planned model cannot be sold as an evaluated proprietary model; evidence is explicit owner attestation',async t=>{
 const f=await fixture();t.after(()=>f.close());assert.equal(modelReadiness(forgeBlueprint('planned')),false);const bad=forgeBlueprint();bad.modelEvidence.attested=false;assert.equal((await f.save('blueprint',{data:bad})).status,400);
 assert.equal((await f.save('blueprint',{data:forgeBlueprint('planned')})).status,201);assert.equal((await f.save('pilots',{buyerCompany:'Synthetic buyer',buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:'',startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic pre-agreed criteria reference.'})).status,422);
 assert.equal((await f.call()).data.modelReady,false);assert.match((await f.call()).data.modelReadinessNotice,/not an independent/);
});
test('paid pilot freezes terms, records real ledger states and gates 50% gross referral and annual conversion until guarantee closure',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.setup(),act=(a,b={})=>f.save('pilots/'+id+'/'+a,b);let r=await act('offer');assert.equal(r.status,201,JSON.stringify(r.data));
 const quote=await f.db.prepare('SELECT * FROM sales_quotes').first();assert.equal(quote.total_cents,100001);assert.match(quote.notes,/Full refund/);assert.match(quote.notes,/Inspection review time/);
 assert.equal((await act('annual',{tierId:'growth'})).status,409);assert.equal((await act('commission',{reference:'Synthetic premature payout'})).status,409);
 assert.equal((await act('payment',{reference:'Synthetic bank receipt reference'})).status,201);assert.equal((await f.db.prepare('SELECT amount_cents FROM sales_receipts').first()).amount_cents,100001);
 assert.equal((await act('start',{startedOn:'2026-12-01'})).status,201);const results=forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic measured evidence, not an actual customer result.'}));assert.equal((await act('assess',{results})).status,409);
 f.advance(3);assert.equal((await act('assess',{results})).status,201);assert.equal((await act('close')).status,409);f.advance(2);assert.equal((await act('close')).status,201);
 let pilot=(await f.call()).data.pilots[0];assert.equal(pilot.status,'closed');assert.equal(pilot.commission.amountCents,50001);assert.equal(pilot.commission.eligible,true);
 assert.equal((await act('commission',{reference:'Synthetic completed partner bank payout'})).status,201);assert.equal((await act('commission',{reference:'Duplicate payout must be refused'})).status,409);
 assert.equal((await act('annual',{tierId:'growth'})).status,201);const quotes=(await f.db.prepare('SELECT * FROM sales_quotes ORDER BY total_cents').all()).results;assert.equal(quotes.length,2);assert.equal(quotes[1].total_cents,360000);assert.match(quotes[1].notes,/12-month subscription/);const acceptedAnnual=await f.commercial('quotes/'+quotes[1].id+'/status',{status:'accepted'});assert.equal(acceptedAnnual.status,200,JSON.stringify(acceptedAnnual.data));const annualReceipt=await f.commercial('receipts',{quoteId:quotes[1].id,amountCents:360000,receivedOn:'2026-12-06',reference:'Synthetic annual subscription bank payment',notes:'Owner recorded, no actual transfer.'});assert.equal(annualReceipt.status,200,JSON.stringify(annualReceipt.data));assert.equal((await act('annual',{tierId:'starter'})).status,409);
});
test('failed criteria trigger a full-refund obligation, preserve the original receipt and never make referral commission eligible',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.setup(),act=(a,b={})=>f.save('pilots/'+id+'/'+a,b);await act('offer');await act('payment',{reference:'Synthetic paid receipt reference'});await act('start',{startedOn:'2026-12-01'});f.advance(3);
 assert.equal((await act('assess',{results:[{met:false,evidence:'Synthetic unmet target evidence record.'},{met:true,evidence:'Synthetic fulfilled target evidence record.'}]})).status,201);
 assert.equal((await act('refund',{reference:'Synthetic completed full-refund transfer'})).status,201);const p=(await f.call()).data.pilots[0];assert.equal(p.status,'refunded');assert.equal(p.data.refund.amountCents,100001);assert.equal(p.commission.eligible,false);assert.equal(p.commission.amountCents,0);
 assert.equal((await f.db.prepare('SELECT amount_cents,status FROM sales_receipts').first()).status,'recorded');assert.equal((await act('annual',{tierId:'growth'})).status,409);
});
test('replays, stale writers, archives and foreign-company requests cannot alter the commercial ledger',async t=>{
 const f=await fixture();t.after(()=>f.close());const body={requestId:randomUUID(),expectedRevision:0,data:forgeBlueprint()};assert.equal((await f.call('blueprint',body)).status,201);assert.equal((await f.call('blueprint',body)).data.reused,true);assert.equal((await f.call('blueprint',{...body,data:forgeBlueprint('planned')})).status,409);
 assert.equal((await f.call('',undefined,'other-company')).status,404);
 const revision=(await f.call()).data.revision,results=await Promise.all([f.call('partners',{requestId:randomUUID(),expectedRevision:revision,name:'Partner One',company:'Partner company',email:'one@example.test'}),f.call('partners',{requestId:randomUUID(),expectedRevision:revision,name:'Partner Two',company:'Partner company',email:'two@example.test'})]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.save('blueprint',{data:forgeBlueprint()})).status,409);assert.equal((await f.call('export')).status,200);
});

test('an open guarantee claim holds commission until explicit criteria review; a claim does not invent a failed criterion',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.setup(),act=(a,b={})=>f.save('pilots/'+id+'/'+a,b);await act('offer');await act('payment',{reference:'Synthetic payment received reference'});await act('start',{startedOn:'2026-12-01'});f.advance(3);
 assert.equal((await act('claim',{reference:'Synthetic buyer guarantee request',notes:'The synthetic buyer disputes whether the agreed case set was complete.'})).status,201);
 let p=(await f.call()).data.pilots[0];assert.equal(p.status,'claim_open');assert.equal(p.data.assessment,undefined);assert.equal(p.commission.eligible,false);assert.equal((await act('close')).status,409);
 assert.equal((await act('assess',{results:forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic reviewed measurements against the pre-agreed case set.'}))})).status,201);
 p=(await f.call()).data.pilots[0];assert.equal(p.status,'passed');assert.equal(p.data.claim,undefined);assert.equal(p.data.resolvedClaims.length,1);f.advance(2);assert.equal((await act('close')).status,201);assert.equal((await f.call()).data.pilots[0].commission.eligible,true);
});

test('unpaid pilot cancellation retains the quote and audit trail and cannot cancel a paid pilot',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.setup(),act=(a,b={})=>f.save('pilots/'+id+'/'+a,b);await act('offer');assert.equal((await act('cancel',{notes:'Synthetic buyer declined the proposed pilot before payment.'})).status,201);
 const p=(await f.call()).data.pilots[0];assert.equal(p.status,'cancelled');assert.equal(p.data.payment,undefined);assert.equal((await f.db.prepare('SELECT status FROM sales_quotes').first()).status,'cancelled');assert.equal((await f.db.prepare('SELECT stage FROM sales_opportunities').first()).stage,'lost');assert.equal(p.commission.eligible,false);assert.equal((await act('payment',{reference:'Synthetic forbidden payment after cancellation'})).status,409);
});
