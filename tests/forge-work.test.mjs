import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {salesFixture} from './fixtures/sales.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {createForgeService,pilotCommission} from '../server/forge-service.mjs';
import {createMyWork} from '../server/my-work.mjs';
import {createApi} from '../server/api.mjs';
import * as engine from '../server/engine.mjs';

async function fixture(){
 let time=Date.UTC(2026,11,1,12);const now=()=>time,f=await salesFixture({now});await f.start();
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();
 const forge=createForgeService({db:f.db,now}),myWork=createMyWork({db:f.db,now}),api=createApi({db:f.db,engine,forge,myWork,sales:f.sales,now});
 const request=async(path,body,owner='owner')=>{const r=await api.fetch(new Request('https://work.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://work.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,'trusted-user');return {status:r.status,data:await r.json()};};
 const scope='/businesses/sales-project/forge',snapshot=async()=>(await request(scope)).data;
 const save=async(path,body={})=>{const r=await request(scope+'/'+path,{requestId:randomUUID(),expectedRevision:(await snapshot()).revision,...body});assert.equal(r.status,201,JSON.stringify(r.data));return r.data;};
 await save('blueprint',{data:forgeBlueprint()});const partner=await save('partners',{name:'Synthetic partner',company:'Synthetic referral company',email:'partner@example.test'});
 const create=async(company='Synthetic buyer')=>(await save('pilots',{buyerCompany:company,buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:partner.id,startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic written criteria agreement; no actual customer.'})).pilotId;
 const act=(id,action,body={})=>save('pilots/'+id+'/'+action,body);
 const work=async(query='',owner='owner')=>{const r=await request('/my-work'+query,undefined,owner);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const results=met=>forgeBlueprint().venture.paidPilot.criteria.map(()=>({met,evidence:'Synthetic measured evidence, not an actual customer result.'}));
 return {...f,request,snapshot,create,act,work,results,advance:days=>time+=days*86400000,setTime:value=>time=Date.parse(value)};
}

test('daily pilot work follows actual delivery, assessment and guarantee dates, then removes completed referral and annual actions',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create();
 let s=await f.work('?kind=pilot_delivery');assert.equal(s.total,1);assert.equal(s.items[0].href,'#forge/sales-project/pilots/'+id);assert.match(s.items[0].title,/Prepare paid-pilot/);assert.equal(s.items[0].responsibleId,'');
 await f.act(id,'offer');assert.match((await f.work('?kind=pilot_delivery')).items[0].title,/unpaid/);
 await f.act(id,'payment',{reference:'Synthetic full payment receipt'});s=await f.work('?kind=pilot_delivery');assert.equal(s.items[0].dueOn,'2026-12-01');
 await f.act(id,'start',{startedOn:'2026-12-01'});assert.equal((await f.work('?kind=pilot_delivery')).total,0);assert.equal((await f.work('?kind=pilot_delivery&period=all')).items[0].dueOn,'2026-12-03');
 f.advance(2);assert.equal((await f.work('?kind=pilot_delivery')).total,1);await f.act(id,'assess',{results:f.results(true)});
 assert.equal((await f.work('?kind=pilot_delivery')).total,0);assert.equal((await f.work('?kind=pilot_guarantee')).total,0);assert.equal((await f.work('?kind=pilot_guarantee&period=all')).items[0].dueOn,'2026-12-06');
 f.advance(2);assert.equal((await f.work('?kind=pilot_guarantee')).total,0,'Guarantee cannot close on its final claim day');
 f.setTime('2026-12-05T22:30Z');assert.equal((await f.work('?kind=pilot_guarantee')).total,0);f.setTime('2026-12-05T23:30Z');assert.equal((await f.work('?kind=pilot_guarantee')).total,1,'Belgrade is already on the day after the deadline');await f.act(id,'close');
 assert.equal((await f.work('?kind=pilot_guarantee')).total,0);assert.equal((await f.work('?kind=referral_payout')).total,1);assert.equal((await f.work('?kind=annual_offer')).total,1);
 await f.act(id,'commission',{reference:'Synthetic external partner transfer'});assert.equal((await f.work('?kind=referral_payout')).total,0);
 await f.act(id,'annual',{tierId:'growth'});assert.equal((await f.work('?kind=annual_offer')).total,0);
});

test('open claims and refund obligations are urgent, distinct from proven failure, and disappear only after ledger resolution',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create();await f.act(id,'offer');await f.act(id,'payment',{reference:'Synthetic received pilot payment'});await f.act(id,'start',{startedOn:'2026-12-01'});
 await f.act(id,'claim',{reference:'Synthetic open claim reference',notes:'Synthetic buyer asks for review of the agreed test cases.'});
 let s=await f.work();assert.equal(s.urgent,1);assert.equal(s.items[0].recordId,id);assert.equal(s.items[0].priority,0);assert.match(s.items[0].detail,/not proof of failed criteria/);assert.equal(s.items[0].dueOn,'','Do not invent a contractual refund date');
 const before=(await f.db.prepare('SELECT total_changes() AS n').first()).n;await f.work();assert.equal((await f.db.prepare('SELECT total_changes() AS n').first()).n,before,'Reading work does not write or send');
 await f.db.prepare("UPDATE jobs SET token='superseded-marketing-input' WHERE stage=3").run();assert.equal((await f.work('?kind=pilot_guarantee')).urgent,1,'Existing contractual obligations survive replacement of Marketing inputs');
 assert.equal((await f.work('?kind=referral_payout')).total,0);f.advance(2);await f.act(id,'assess',{results:f.results(false)});
 s=await f.work('?kind=pilot_guarantee');assert.equal(s.urgent,1);assert.match(s.items[0].title,/full-refund obligation/);assert.match(s.items[0].detail,/externally/);
 await f.act(id,'refund',{reference:'Synthetic completed full external refund'});assert.equal((await f.work('?kind=pilot_guarantee')).total,0);assert.equal((await f.work('?kind=referral_payout')).total,0);assert.equal((await f.work('?kind=annual_offer')).total,0);
});

test('pilot work remains company scoped, unassigned team work and is hidden for archived projects',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create();assert.equal((await f.work('?kind=pilot_delivery','other-company')).total,0);
 assert.equal((await f.request('/my-work?kind=pilot_delivery&projectId=sales-project',undefined,'other-company')).status,404);
 assert.equal((await f.work('?kind=pilot_delivery&view=team')).total,1);assert.equal((await f.work('?kind=pilot_delivery&view=mine')).total,1);
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.work()).total,0);assert.equal((await f.request('/my-work?projectId=sales-project')).status,404);
 await f.db.prepare("UPDATE businesses SET record_json=json_remove(record_json,'$.archivedAt')").run();assert.equal((await f.work('?kind=pilot_delivery')).items[0].recordId,id);
 await f.db.prepare("INSERT INTO companies(id,name,created_at,active) VALUES('owner','Synthetic company',0,0)").run();assert.equal((await f.work()).total,0);assert.equal((await f.work()).projects.length,0);await f.db.prepare("UPDATE companies SET active=1 WHERE id='owner'").run();assert.equal((await f.work('?kind=pilot_delivery')).total,1);
 await f.act(id,'cancel',{notes:'Synthetic buyer declined before any payment.'});assert.equal((await f.work('?kind=pilot_delivery')).total,0);
});

test('urgent pilot work sorts ahead of scheduled work and pagination counts each action exactly once',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),source=await f.db.prepare('SELECT * FROM forge_pilots WHERE id=?').bind(id).first();
 for(let i=0;i<54;i++){const data=JSON.parse(source.data_json);data.buyerCompany='Synthetic batch '+i;await f.db.prepare('INSERT INTO forge_pilots(id,owner_id,business_id,blueprint_id,status,data_json,actor_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(randomUUID(),source.owner_id,source.business_id,source.blueprint_id,i===53?'refund_due':'draft',JSON.stringify(data),source.actor_id,source.created_at,source.updated_at).run();}
 const a=await f.work(),b=await f.work('?offset='+a.nextOffset);assert.equal(a.total,55);assert.equal(a.urgent,1);assert.equal(a.items.length,50);assert.equal(b.items.length,5);assert.equal(b.nextOffset,null);assert.equal(a.items[0].kind,'pilot_guarantee');assert.equal(new Set([...a.items,...b.items].map(i=>i.id)).size,55);
});

test('referral inbox matches the operating-model eligibility predicate and does not infer a payment or payout',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),row=await f.db.prepare('SELECT data_json FROM forge_pilots WHERE id=?').bind(id).first(),base=JSON.parse(row.data_json);base.payment={amountCents:base.grossCents};
 for(const variant of [d=>{},d=>d.partner=null,d=>d.payment.amountCents--,d=>d.refund={amountCents:d.grossCents},d=>d.claim={reference:'Synthetic disputed claim'},d=>d.commissionPayment={reference:'Synthetic transfer already recorded'}]){
  const data=structuredClone(base);variant(data);await f.db.prepare("UPDATE forge_pilots SET status='closed',data_json=? WHERE id=?").bind(JSON.stringify(data),id).run();const expected=pilotCommission({status:'closed',data});assert.equal((await f.work('?kind=referral_payout')).total,expected.eligible&&!expected.paid?1:0);
 }
});
