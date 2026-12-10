import test from 'node:test';
import assert from 'node:assert/strict';
import {salesFixture} from './fixtures/sales.mjs';
const contact={candidateId:1,name:'Ada Buyer',company:'Example Factory',email:'ada@example.com',stage:'qualified',estimatedCents:500000,followUp:'2026-12-15',notes:'Requested an inspection pilot.'};
const items=[{description:'Inspection pilot',quantity:1,unitPriceCents:500000}];
async function quoted(f){assert.equal((await f.action('opportunities',contact)).status,200);const id=f.snapshot.workspace.opportunities[0].id;assert.equal((await f.action('quotes',{opportunityId:id,items})).status,200);return {id,quoteId:f.snapshot.workspace.quotes[0].id};}
test('Sales uses owner records, accepted quotes and partial receipts without simulated orders or AI calls',async t=>{
 const f=await salesFixture();t.after(()=>f.close());assert.equal((await f.call('/api/config')).body.capabilities.sales.enabled,true);assert.equal((await f.call(f.scope+'/stages/4/start','POST',{})).status,409);
 await f.start();assert.equal(f.snapshot.workspace.candidates[0].website,'https://robots.example.com/');const {id,quoteId}=await quoted(f);
 assert.equal((await f.action('receipts',{quoteId,reference:'BANK-001',amountCents:200000,receivedOn:'2026-12-10'})).status,422);
 assert.equal((await f.action('quotes/'+quoteId+'/status',{status:'accepted'})).status,200);assert.equal(f.snapshot.workspace.opportunities[0].stage,'won');
 assert.equal((await f.action('opportunities/'+id,{...contact,stage:'qualified'})).status,422);
 assert.equal((await f.action('receipts',{quoteId,reference:'BANK-001',amountCents:200000,receivedOn:'2026-12-10'})).status,200);
 assert.equal((await f.action('receipts',{quoteId,reference:'BANK-001',amountCents:10000,receivedOn:'2026-12-10'})).status,409);
 assert.equal((await f.action('receipts',{quoteId,reference:'BANK-002',amountCents:400000,receivedOn:'2026-12-10'})).status,422);
 assert.deepEqual([f.snapshot.workspace.summary.openPipelineCents,f.snapshot.workspace.summary.acceptedValueCents,f.snapshot.workspace.summary.receivedCents],[0,500000,200000]);
 const receipt=f.snapshot.workspace.receipts[0];assert.equal((await f.action('receipts/'+receipt.id+'/void',{reason:'Duplicate entry in owner records'})).status,200);assert.equal(f.snapshot.workspace.summary.receivedCents,0);
 assert.equal((await f.action('receipts',{quoteId,reference:'BANK-002',amountCents:500000,receivedOn:'2026-12-10'})).status,200);
 assert.equal((await f.action('finalize',{expectedProjectRevision:(await f.project()).revision})).status,200);const p=await f.project();assert.equal(p.phases[3].status,'complete');assert.equal(p.results[4].provider,'sales');assert.equal(p.results[4].agentCount,0);assert.equal(p.results[4].ideas[0].preorders,undefined);assert.equal(p.salesSummary.receivedCents,500000);assert.equal(p.salesSummary.wonDeals,1);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM ai_communication_logs').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM idea_evaluations WHERE stage=4').first()).n,0);
 assert.equal((await f.action('opportunities',{...contact,name:'Next buyer'})).status,200,'Daily CRM remains usable after validation');
 const exported=await f.raw(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/export');assert.match(exported.headers.get('content-disposition'),/attachment/);assert.equal((await exported.json()).receipts.length,2);
 const downloaded=await f.raw(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/quotes/'+quoteId+'/download');assert.equal(downloaded.status,200);assert.match(await downloaded.text(),/Inspection pilot/);
});
test('Sales validates data, revisions, owner access, cross-origin writes and concurrent receipt limits',async t=>{
 const f=await salesFixture();t.after(()=>f.close());await f.start();assert.equal((await f.action('opportunities',{...contact,candidateId:99})).status,422);assert.equal((await f.action('opportunities',{...contact,stage:'won'})).status,422);assert.equal((await f.action('opportunities',{...contact,stage:'lost'})).status,422);
 assert.equal((await f.action('finalize',{expectedProjectRevision:(await f.project()).revision})).status,422);
 const {quoteId}=await quoted(f);assert.equal((await f.action('quotes/'+quoteId+'/status',{status:'accepted'})).status,200);const w=f.snapshot.workspace,path=f.scope+'/sales/workspaces/'+w.id+'/receipts',data={expectedRevision:w.revision,quoteId,reference:'R1',amountCents:400000,receivedOn:'2026-12-10'};
 assert.equal((await f.call(path,'POST',data,'other-owner')).status,404);assert.equal((await f.call(path,'POST',data,'owner',{Origin:'https://evil.test'})).status,403);
 const results=await Promise.all([f.call(path,'POST',data),f.call(path,'POST',{...data,reference:'R2'})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await f.call(path,'POST',data)).status,409);
 assert.equal((await f.call(f.scope+'/sales?workspace=unknown')).status,404);
});
test('upstream changes preserve private read-only Sales history and project receipts',async t=>{
 const f=await salesFixture();t.after(()=>f.close());await f.start();const {quoteId}=await quoted(f);await f.action('quotes/'+quoteId+'/status',{status:'accepted'});await f.action('receipts',{quoteId,reference:'HISTORY-1',amountCents:30000,receivedOn:'2026-12-10'});const id=f.snapshot.workspace.id;
 let p=await f.project();p.params.notes='Revised business inputs';assert.equal((await f.call(f.scope,'PUT',{expectedRevision:p.revision,record:p})).status,200);
 const history=await f.call(f.scope+'/sales');assert.equal(history.body.workspace.id,id);assert.equal(history.body.workspace.readOnly,true);assert.equal((await f.action('opportunities',contact)).status,409);assert.equal((await f.project()).salesSummary.workspaces,1);assert.equal((await f.project()).salesSummary.receivedCents,30000);
 assert.equal((await f.call(f.scope+'/sales/workspaces/'+id+'/export','GET',undefined,'other-owner')).status,404);
 p=await f.project();assert.equal((await f.call(f.scope,'DELETE',{expectedRevision:p.revision})).status,200);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_quotes').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_workspaces').first()).n,0);
});
test('Sales imports only the current Marketing run and selected candidates, without duplicating enquiries',async t=>{
 const f=await salesFixture();t.after(()=>f.close());const insert=(sql,...args)=>f.db.prepare(sql).bind(...args).run();
 for(const run of ['old-run','current-run'])await insert("INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,request_limit,token_limit,created_at,updated_at,stage) VALUES(?,'owner','sales-project','test','test',?,100,10000,1,1,3)",run,run==='old-run'?'superseded':'complete');
 await insert("UPDATE stage_outputs SET provider='openai',ideas_json=?,selected_ids_json='[1]' WHERE business_id='sales-project' AND stage=3",JSON.stringify([{id:1,name:'Selected robot pilot'},{id:2,name:'Eliminated candidate'}]));
 await insert("UPDATE stage_metadata SET metadata_json=? WHERE business_id='sales-project' AND stage=3",JSON.stringify({marketingValidated:true,marketingRunId:'current-run'}));
 for(const [campaign,run,idea,name] of [['old-campaign','old-run',1,'Old lead'],['current-campaign','current-run',1,'Current lead'],['excluded-campaign','current-run',2,'Excluded lead']]){
  await insert("INSERT INTO marketing_campaigns(id,run_id,owner_id,business_id,idea_id,public_token,content_json,catalogue_json,created_at,updated_at) VALUES(?,?,'owner','sales-project',?,?,'{}','[]',1,1)",campaign,run,idea,campaign);
  await insert("INSERT INTO marketing_leads(id,campaign_id,name,email,message,source,created_at) VALUES(?,?,?,'buyer@example.com','Please contact me','website',1)",campaign+'-lead',campaign,name);
 }
 await f.start();for(let i=0;i<2;i++)assert.equal((await f.action('import-enquiries')).status,200);assert.equal(f.snapshot.workspace.opportunities.length,1);assert.equal(f.snapshot.workspace.opportunities[0].name,'Current lead');
 const old=f.snapshot.workspace.id;await insert("UPDATE jobs SET token='updated-input-token' WHERE business_id='sales-project' AND stage=3");assert.equal((await f.action('import-enquiries')).status,409);await f.start();assert.notEqual(f.snapshot.workspace.id,old);assert.equal(f.snapshot.workspace.opportunities.length,0);const history=await f.call(f.scope+'/sales?workspace='+old);assert.equal(history.body.workspace.readOnly,true);assert.equal(history.body.workspace.status,'archived');assert.equal(history.body.workspace.opportunities.length,1);
});
test('lost outcomes can complete validation without inventing revenue, and downloads escape customer text',async t=>{
 const f=await salesFixture();t.after(()=>f.close());await f.start();assert.equal((await f.action('opportunities',{...contact,name:'<script>alert(1)</script>'})).status,200);const o=f.snapshot.workspace.opportunities[0];assert.equal((await f.action('quotes',{opportunityId:o.id,items:[null]})).status,422);
 assert.equal((await f.action('quotes',{opportunityId:o.id,items:[{description:'<img src=x onerror=bad>',quantity:2,unitPriceCents:12500}]})).status,200);const q=f.snapshot.workspace.quotes[0];assert.equal(q.total_cents,25000);const html=await (await f.raw(f.scope+'/sales/workspaces/'+f.snapshot.workspace.id+'/quotes/'+q.id+'/download')).text();assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<script>|<img src/);
 assert.equal((await f.action('quotes/'+q.id+'/status',{status:'rejected'})).status,200);assert.equal((await f.action('opportunities/'+o.id,{...contact,stage:'lost',lostReason:'Buyer deferred budget'})).status,200);assert.equal((await f.action('finalize',{expectedProjectRevision:(await f.project()).revision})).status,200);assert.equal(f.snapshot.workspace.summary.receivedCents,0);assert.equal(f.snapshot.workspace.summary.wonDeals,0);assert.equal(f.snapshot.workspace.summary.lostDeals,1);assert.equal(f.snapshot.workspace.activities[0].event,'validation_finalized');
});
