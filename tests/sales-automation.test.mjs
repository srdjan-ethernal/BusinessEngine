import test from 'node:test';
import assert from 'node:assert/strict';
import {salesFixture} from './fixtures/sales.mjs';
import {salesDraftMock,marketingSalesInput} from './fixtures/sales-ai.mjs';

test('Sales drafting respects project-wide research usage and requires a new reviewed attempt after raising the cap',async t=>{
 const {f}=await fixture(t);await marketingSalesInput(f);
 await f.db.prepare("UPDATE pmf_runs SET requests=1,tokens=500 WHERE id='sales-marketing'").run();
 await f.db.prepare("INSERT INTO project_limits(owner_id,business_id,request_limit,updated_at) VALUES('owner','sales-project',1,1)").run();
 await f.start();await f.automation.processDue();await f.automation.drain();await refresh(f);
 assert.equal(f.snapshot.workspace.quotes.length,0);const job=f.snapshot.workspace.draftJobs[0];assert.equal(job.status,'failed');assert.equal(job.requests,0);assert.match(job.error,/project-wide/);
 assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM ai_communication_logs WHERE event='request_started'").first()).n,0);
 await f.db.prepare('UPDATE project_limits SET request_limit=2').run();const opportunity=f.snapshot.workspace.opportunities[0];await f.action('opportunities/'+opportunity.id+'/prepare');await f.automation.processDue();await f.automation.drain();await refresh(f);
 assert.equal(f.snapshot.workspace.quotes.length,1);assert.equal((await f.db.prepare('SELECT SUM(requests) n FROM sales_ai_jobs').first()).n,1);
});
import {createSalesAutomation} from '../server/sales-automation.mjs';
const contact={candidateId:1,name:'Ada Buyer',email:'ada@example.com',stage:'qualified',notes:'We need a supervised inspection pilot.',estimatedCents:0};
async function fixture(t,options={}){const calls=[],client=salesDraftMock({calls,...options}),settings={ready:true,client,provider:'openai',model:'test-model',tokenLimit:100000},clock={time:Date.UTC(2026,11,11,8)},f=await salesFixture({configuration:()=>settings,now:()=>clock.time});t.after(async()=>{await f.automation.close();f.close();});return {f,calls,settings,clock};}
const refresh=f=>f.start();
test('enabled Sales automatically imports selected Marketing enquiries and saves one priced draft plus four editable messages',async t=>{
 const {f,calls}=await fixture(t);await marketingSalesInput(f);await f.start();assert.equal(f.snapshot.workspace.automation.enabled,true);await f.automation.processDue();await f.automation.drain();await refresh(f);
 const w=f.snapshot.workspace;assert.equal(w.opportunities.length,1);assert.equal(w.opportunities[0].name,'Buyer 1');assert.equal(w.quotes.length,1,JSON.stringify(w.draftJobs));assert.equal(w.quotes[0].status,'draft');assert.equal(w.quotes[0].total_cents,500000);assert.equal(w.summary.wonDeals,0);assert.equal(w.summary.receivedCents,0);assert.equal(w.followups.length,4);assert.deepEqual(w.followups.map(m=>m.day_offset),[0,3,7,14]);assert.equal(w.draftJobs[0].status,'ready');assert.equal(w.draftJobs[0].inputTokens,600);assert.equal(calls.length,1);assert.equal(calls[0].options.webSearch,false);assert.equal(calls[0].input.recipient,undefined);assert.equal(calls[0].input.contact.enquiry,'We need an inspection pilot for our factory.');
 await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.quotes.length,1);assert.equal(calls.length,1,'Repeated scheduler ticks do not repeat paid work');
 const msg=f.snapshot.workspace.followups[0];assert.equal((await f.action('followups/'+msg.id,{subject:'Revised subject',body:'Owner-edited response',status:'draft'})).status,200);const download=await f.raw(f.scope+'/sales/workspaces/'+w.id+'/followups/'+msg.id+'/download');assert.equal(download.status,200);assert.match(await download.text(),/Owner-edited response/);assert.equal((await f.call(f.scope+'/sales/workspaces/'+w.id+'/followups/'+msg.id+'/download','GET',undefined,'other-owner')).status,404);
 const job=w.draftJobs[0];assert.equal((await f.call('/api/ai-logs?runId='+job.id)).status,200);const exported=await f.raw('/api/ai-logs/export?runId='+job.id);assert.equal(exported.status,200);assert.match(await exported.text(),/sales_draft/);
});
test('missing priced offers produce discovery messages and questions without inventing a quote',async t=>{
 const {f}=await fixture(t);await f.start();await f.action('opportunities',contact);const id=f.snapshot.workspace.opportunities[0].id;assert.equal((await f.action('opportunities/'+id+'/prepare')).status,200);await f.automation.processDue();await f.automation.drain();await refresh(f);const w=f.snapshot.workspace;assert.equal(w.draftJobs[0].status,'ready',JSON.stringify(w.draftJobs));assert.equal(w.quotes.length,0);assert.equal(w.followups.length,4);assert.equal(w.draftJobs[0].content.questions.length,1);
});
test('AI cannot introduce unknown offer IDs or prose prices, and manual quote prices remain authoritative',async t=>{
 for(const mutate of [(d)=>d.items=[{offerId:'invented',quantity:1}],d=>d.messages[0].body='Only EUR 999 today']){
  const {f}=await fixture(t,{mutate});await marketingSalesInput(f);await f.start();await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.draftJobs[0].status,'failed');assert.equal(f.snapshot.workspace.quotes.length,0);assert.equal(f.snapshot.workspace.followups.length,0);
 }
 const {f}=await fixture(t);await f.start();await f.action('opportunities',contact);const id=f.snapshot.workspace.opportunities[0].id;await f.action('quotes',{opportunityId:id,items:[{description:'Owner-approved pilot',quantity:1,unitPriceCents:432100}]});const q=f.snapshot.workspace.quotes[0];await f.action('opportunities/'+id+'/prepare');await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.quotes.length,1);assert.equal(f.snapshot.workspace.quotes[0].total_cents,432100);assert.equal(f.snapshot.workspace.draftJobs[0].quoteId,q.id);
});
test('quota retries wait twenty minutes and preserve accounting without duplicate quotations',async t=>{
 const {f,calls,clock}=await fixture(t,{fail:n=>n===1});await marketingSalesInput(f);await f.start();await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.draftJobs[0].retryAt,clock.time+1200000);clock.time+=1199999;await f.automation.processDue();await f.automation.drain();assert.equal(calls.length,1);clock.time++;await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(calls.length,2);assert.equal(f.snapshot.workspace.quotes.length,1);assert.equal(f.snapshot.workspace.draftJobs[0].requests,2);assert.equal(f.snapshot.workspace.draftJobs[0].inputTokens,1200);
});
test('editing an enquiry during generation fences late model output and preserves manual records',async t=>{
 let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r),{f}=await fixture(t,{beforeResponse:async()=>{entered();await gate;}});await marketingSalesInput(f);await f.start();await f.automation.processDue();await ready;await refresh(f);const o=f.snapshot.workspace.opportunities[0];await f.action('opportunities/'+o.id,{...contact,name:'Changed contact',candidateId:o.candidate_id});release();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.quotes.length,0);assert.equal(f.snapshot.workspace.followups.length,0);assert.equal(f.snapshot.workspace.draftJobs[0].status,'failed');assert.match(f.snapshot.workspace.draftJobs[0].error,/changed/);
});
test('two schedulers cannot claim a job twice; disabling automation and deleting a project fence pending work',async t=>{
 const {f,calls,settings}=await fixture(t);await marketingSalesInput(f);await f.start();const second=createSalesAutomation({db:f.db,configuration:()=>settings});t.after(()=>second.close());await Promise.all([f.automation.processDue(),second.processDue()]);await Promise.all([f.automation.drain(),second.drain()]);await refresh(f);assert.equal(calls.length,1);assert.equal(f.snapshot.workspace.quotes.length,1);
 assert.equal((await f.action('automation',{enabled:false})).status,200);await f.db.prepare("INSERT INTO marketing_leads(id,campaign_id,name,email,message,source,created_at) VALUES('later-lead','campaign-1','Later buyer','later@example.com','Interested','website',3)").run();await f.db.prepare("INSERT INTO marketing_lead_reviews(campaign_id,email,qualified,reviewed_at) VALUES('campaign-1','later@example.com',1,3)").run();await f.automation.processDue();await refresh(f);assert.equal(f.snapshot.workspace.opportunities.length,1);
 const p=await f.project();assert.equal((await f.call(f.scope,'DELETE',{expectedRevision:p.revision})).status,200);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_ai_jobs').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_followups').first()).n,0);assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM ai_communication_logs WHERE task_key LIKE 'sales:%'").first()).n,0);
});
test('owner can edit an AI quotation and regenerate messages without replacing the edited quotation',async t=>{
 const {f}=await fixture(t);await marketingSalesInput(f);await f.start();await f.automation.processDue();await f.automation.drain();await refresh(f);const q=f.snapshot.workspace.quotes[0],o=f.snapshot.workspace.opportunities[0];
 assert.equal((await f.action('quotes/'+q.id,{items:[{description:'Owner revised pilot',quantity:1,unitPriceCents:325000}],notes:'Owner revised scope',validUntil:'2026-12-31'})).status,200);await f.action('opportunities/'+o.id+'/prepare');await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.quotes.length,1);assert.equal(f.snapshot.workspace.quotes[0].total_cents,325000);assert.equal(f.snapshot.workspace.followups.length,8);assert.equal(f.snapshot.workspace.draftJobs[0].version,2);assert.equal(f.snapshot.workspace.draftJobs[0].quoteId,q.id);
 await f.action('quotes/'+q.id+'/status',{status:'accepted'});assert.equal((await f.action('quotes/'+q.id,{items:[{description:'Changed',quantity:1,unitPriceCents:1}]})).status,422);assert.equal((await f.action('opportunities/'+o.id+'/prepare')).status,422);
});
test('pausing pending automation prevents provider calls and resuming uses the same queued version',async t=>{
 const {f,calls,settings}=await fixture(t);await marketingSalesInput(f);await f.start();settings.ready=false;await f.automation.processDue();await refresh(f);assert.equal(f.snapshot.workspace.opportunities.length,1);settings.ready=true;
 const o=f.snapshot.workspace.opportunities[0];await f.action('opportunities/'+o.id+'/prepare');const jobId=f.snapshot.workspace.draftJobs[0].id;await f.db.prepare('UPDATE sales_ai_jobs SET automatic=1 WHERE id=?').bind(jobId).run();
 await f.action('automation',{enabled:false});await f.automation.processDue();assert.equal(calls.length,0);await f.action('automation',{enabled:true});await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(calls.length,1);assert.equal(f.snapshot.workspace.draftJobs[0].status,'ready');assert.equal(f.snapshot.workspace.draftJobs[0].id,jobId);
});
test('an enquiry changed before provider reservation cannot initiate a paid request',async t=>{
 const {f,calls,settings}=await fixture(t);let enter,release;const ready=new Promise(r=>enter=r),gate=new Promise(r=>release=r),original=settings.client;
 settings.client={ready:true,async request(options){enter();await gate;return original.request(options);}};await marketingSalesInput(f);await f.start();await f.automation.processDue();await ready;await refresh(f);const o=f.snapshot.workspace.opportunities[0];await f.action('opportunities/'+o.id,{...contact,name:'Changed before request',candidateId:o.candidate_id});release();await f.automation.drain();await refresh(f);assert.equal(f.snapshot.workspace.draftJobs[0].requests,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_ai_requests').first()).n,0);assert.equal(f.snapshot.workspace.quotes.length,0);assert.equal(calls.length,1,'Only the mock wrapper was entered; beforeRequest rejected the provider reservation');
});
test('deleting a project while a response is pending removes jobs and rejects late output and log events',async t=>{
 let enter,release;const ready=new Promise(r=>enter=r),gate=new Promise(r=>release=r),{f}=await fixture(t,{beforeResponse:async()=>{enter();await gate;}});await marketingSalesInput(f);await f.start();await f.automation.processDue();await ready;const p=await f.project();assert.equal((await f.call(f.scope,'DELETE',{expectedRevision:p.revision})).status,200);release();await f.automation.drain();for(const table of ['sales_ai_jobs','sales_ai_requests','sales_quotes','sales_followups'])assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0,table);assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM ai_communication_logs WHERE task_key LIKE 'sales:%'").first()).n,0);
});


test('unqualified public enquiries cannot start automatic paid draft preparation',async t=>{
 const {f,calls}=await fixture(t);await marketingSalesInput(f);await f.db.prepare('DELETE FROM marketing_lead_reviews').run();await f.start();
 await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(calls.length,0);assert.equal(f.snapshot.workspace.opportunities.length,0);
 await f.db.prepare("INSERT INTO marketing_lead_reviews(campaign_id,email,qualified,reviewed_at) VALUES('campaign-1','buyer@example.com',1,1)").run();
 await f.automation.processDue();await f.automation.drain();await refresh(f);assert.equal(calls.length,1);assert.equal(f.snapshot.workspace.opportunities.length,1);
});


test('legacy automatic jobs are held before reservation until their source contact is qualified',async t=>{
 const {f,calls}=await fixture(t);await marketingSalesInput(f);await f.start();await f.action('import-enquiries');
 const o=f.snapshot.workspace.opportunities[0];await f.action('opportunities/'+o.id+'/prepare');
 await f.db.prepare('UPDATE sales_ai_jobs SET automatic=1').run();await f.db.prepare('DELETE FROM marketing_lead_reviews').run();
 await f.automation.processDue();await f.automation.drain();assert.equal(calls.length,0);assert.equal((await f.db.prepare('SELECT requests FROM sales_ai_jobs').first()).requests,0);
 await f.db.prepare("INSERT INTO marketing_lead_reviews(campaign_id,email,qualified,reviewed_at) VALUES('campaign-1','buyer@example.com',1,1)").run();
 await f.automation.processDue();await f.automation.drain();assert.equal(calls.length,1);
});
