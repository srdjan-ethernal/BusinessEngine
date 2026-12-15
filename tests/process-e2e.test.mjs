import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createProjectKnowledge} from '../server/project-knowledge.mjs';
import {createProjectOperations} from '../server/project-operations.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {createProjectInsights} from '../server/project-insights.mjs';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createLiveGtm} from '../server/live-gtm.mjs';
import {createMarketingService} from '../server/marketing-service.mjs';
import {createSalesService} from '../server/sales-service.mjs';
import {createSalesAutomation} from '../server/sales-automation.mjs';
import {createSalesEmail} from '../server/sales-email.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {marketingMock,postizMock} from './fixtures/marketing.mjs';
import {salesDraftMock} from './fixtures/sales-ai.mjs';
import {emailMock} from './fixtures/sales-email.mjs';

const origin='https://businessengine.test',scope='/api/businesses/process-project',DAY=86400000;

for(const {count,website} of [{count:1,website:''},{count:7,website:''},{count:1,website:'https://factory.example.org/'}])test(`complete ${count}-plan ${website?'existing-website':'generated-website'} workflow preserves candidates, enquiries, proposals and receipts across stage boundaries`,async t=>{
  let timestamp=Date.UTC(2026,11,11,10);
  const now=()=>timestamp,db=openSqliteDatabase(':memory:'),social=postizMock(),email=emailMock(),draftCalls=[];
  const agents=simulation.agentDefinitions.filter(agent=>brief.agentIds.includes(agent.id));
  const knowledge=createProjectKnowledge({db,now});
  const runtime=createRuntimeEngine({db,knowledge,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,client:marketingMock(),
    livePmf:{run:async()=>pmfOutput(count)},liveGtm:createLiveGtm({client:mockGtmClient(),agents,config:{provider:'openai',model:'test-model'}}),documentVersion:0,now});
  const marketing=createMarketingService({db,key:Buffer.alloc(32,1),env:{PUBLIC_ORIGIN:origin},client:social,now});
  const automation=createSalesAutomation({db,knowledge,configuration:()=>({ready:true,provider:'openai',model:'test-model',tokenLimit:100000,client:salesDraftMock({calls:draftCalls})}),now});
  const delivery=createSalesEmail({db,client:email,now}),sales=createSalesService({db,automation,delivery,now});
  const api=createApi({db,knowledge,engine:runtime,marketing,sales,insights:createProjectInsights({db,now}),operations:createProjectOperations({db,engine:runtime,marketing,email:delivery,now}),now,durations:[1,1,1,1]});
  t.after(async()=>{await delivery.close();await automation.close();await marketing.close();await runtime.close();db.close();});
  const request=(path,method='GET',body)=>api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),'owner');
  const call=async(path,method='GET',body)=>{const response=await request(path,method,body),data=await response.json();assert.ok(response.ok,`${method} ${path}: ${JSON.stringify(data)}`);return data;};
  const project=async()=>(await call('/api/workspace')).businesses[0];
  await call('/api/businesses','POST',{record:{id:'process-project',created:true,params:{...brief,website,planCount:count}}});
  const thesisData={problem:'Inspection is difficult to scope.',customer:'Manufacturing SMEs.',offer:'A scoped inspection pilot.',market:'Europe.',pricing:'Founder hypothesis, not verified.',assumptions:'Demand requires testing.'};
  let knowledgeRevision=0;
  async function saveThesis(customer){const result=await call(scope+'/knowledge/theses','POST',{requestId:randomUUID(),expectedRevision:knowledgeRevision,data:{...thesisData,customer},changeReason:'Controlled process context version.'});knowledgeRevision++;return result.id;}
  await saveThesis('Manufacturing SMEs.');
  for(const stage of [1,2,3]){
    if(stage===2)await saveThesis('Factory operations managers.');
    await call(`${scope}/stages/${stage}/start`,'POST',{});
    await api.processDue();
  }
  const contexts=(await db.prepare('SELECT stage,config_json FROM pmf_runs ORDER BY stage').all()).results;
  assert.deepEqual(contexts.map(r=>JSON.parse(r.config_json).businessContext.version),[1,2,2]);
  const knowledgeView=await call(scope+'/knowledge');assert.ok(knowledgeView.artifacts.some(a=>a.id.startsWith('campaign:')&&a.thesis.version===2));
  const preflight=await call(scope+'/operations');assert.equal(preflight.readiness.actions.find(a=>a.id==='generate-image').state,'blocked');assert.equal(preflight.usage.cost.confirmedBilledUsd,null);assert.equal(preflight.readiness.actions.find(a=>a.id==='publish-website').state,website?'blocked':'review_required');
  let p=await project();
  assert.deepEqual([p.results[1].ideas.length,p.results[2].ideas.length,p.results[3].ideas.length],[count,Math.ceil(count/2),Math.ceil(Math.ceil(count/2)/2)]);
  assert.equal(p.phases[2].prepared,true);
  let campaigns=(await call(scope+'/marketing')).campaigns;
  for(const campaign of campaigns)if(!website)await call(`${scope}/marketing/campaigns/${campaign.id}/publish`,'POST',{expectedRevision:campaign.revision});
  campaigns=(await call(scope+'/marketing')).campaigns;
  for(const campaign of campaigns){assert.equal((await marketing.publicFetch(new Request(website?campaign.integration.formUrl:campaign.publicUrl))).status,200);if(website){assert.equal(campaign.domain.websiteUrl,website);assert.equal(campaign.publicUrl,null);assert.ok(campaign.integration.embedCode.includes(campaign.integration.formUrl));assert.equal((await request(`${scope}/marketing/campaigns/${campaign.id}/publish`,'POST',{expectedRevision:campaign.revision})).status,422);}}
  const winner=campaigns[0];
  const lead=await marketing.publicFetch(new Request(website?winner.integration.submitUrl:winner.publicUrl+'lead',{method:'POST',headers:{Origin:website?new URL(website).origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:'Factory buyer',email:'buyer@example.org',message:'Please quote a supervised robotic inspection pilot.',consent:'yes',source:'linkedin'})}));
  assert.equal(lead.status,200);
  await call(scope+'/pilot/events','POST',{id:'workflow-useful-01',kind:'useful_result',stage:3,note:'Received the first test enquiry'});
  const savedEnquiries=await call(scope+'/marketing/campaigns/'+winner.id+'/leads');
  await call(scope+'/marketing/campaigns/'+winner.id+'/leads/'+savedEnquiries.leads[0].id+'/review','POST',{expectedRevision:winner.revision,qualified:true});
  await call(scope+'/marketing/finalize','POST',{expectedProjectRevision:(await project()).revision});
  p=await project();assert.deepEqual(p.results[3].selectedIds,[winner.ideaId]);
  await call(scope+'/sales/start','POST',{expectedProjectRevision:p.revision});
  await automation.processDue();await automation.drain();
  const workspace=async()=>(await call(scope+'/sales')).workspace;
  const action=async(path,body={})=>{const w=await workspace();return call(`${scope}/sales/workspaces/${w.id}/${path}`,'POST',{expectedRevision:w.revision,...body});};
  let w=await workspace();
  assert.equal(w.opportunities.length,1);assert.equal(w.opportunities[0].email,'buyer@example.org');
  assert.equal(w.opportunities[0].candidate_id,winner.ideaId);assert.equal(w.quotes.length,1);assert.equal(w.followups.length,4);
  assert.equal(w.draftJobs[0].status,'ready');assert.equal(draftCalls.length,1);
  assert.equal(w.quotes[0].total_cents,2*winner.catalogue[0].price*100);
  await automation.processDue();await automation.drain();
  assert.equal((await workspace()).opportunities.length,1);assert.equal(draftCalls.length,1);
  assert.equal(email.sent.length,0);assert.equal(social.sent.length,0);
  await action('email/settings',{enabled:true,authorizeSending:true,signature:'Robot Pilot',dailyLimit:25,firstDelayMinutes:0});
  const review=await call(`${scope}/sales/workspaces/${w.id}/email/opportunities/${w.opportunities[0].id}/review`);
  await action('email/opportunities/'+w.opportunities[0].id+'/queue',{authorizeSending:true,approvalFingerprint:review.review.fingerprint});
  await delivery.processDue();await delivery.drain();
  w=await workspace();assert.equal(email.sent.length,1);assert.equal(w.emailDelivery.messages[0].status,'accepted');
  assert.equal(w.summary.wonDeals,0);assert.equal(w.summary.receivedCents,0);assert.ok(email.sent[0].payload.attachments.length);
  timestamp+=3*DAY;await delivery.processDue();await delivery.drain();assert.equal(email.sent.length,2);
  const webhookId='msg_'+randomUUID(),webhookTime=String(Math.floor(now()/1000));
  const event=JSON.stringify({type:'email.received',data:{email_id:randomUUID(),to:[email.sent[0].payload.reply_to],from:'buyer@example.org'}});
  const signature=createHmac('sha256',Buffer.from(email.cfg.webhookSecret.slice(6),'base64')).update(webhookId+'.'+webhookTime+'.'+event).digest('base64');
  assert.equal((await delivery.publicFetch(new Request(origin+'/sales-email/webhook',{method:'POST',headers:{'svix-id':webhookId,'svix-timestamp':webhookTime,'svix-signature':'v1,'+signature},body:event}))).status,200);
  timestamp+=5*DAY;await delivery.processDue();await delivery.drain();assert.equal(email.sent.length,2);
  w=await workspace();assert.equal(w.emailDelivery.sequences[0].status,'stopped');
  const quote=w.quotes[0];
  await action('quotes/'+quote.id+'/status',{status:'accepted'});
  await action('receipts',{quoteId:quote.id,reference:'E2E-PARTIAL-001',amountCents:200000,receivedOn:'2026-12-19'});
  await action('finalize',{expectedProjectRevision:(await project()).revision});
  p=await project();assert.equal(p.phases[3].status,'complete');assert.equal(p.results[4].provider,'sales');
  assert.equal(p.salesSummary.receivedCents,200000);assert.equal(p.salesSummary.wonDeals,1);
  assert.equal(p.results[4].ideas[0].id,winner.ideaId);
  const exported=await call(`${scope}/sales/workspaces/${w.id}/export`);assert.equal(exported.receipts.length,1);assert.equal(exported.opportunities.length,1);
  const operations=await call(scope+'/operations');assert.equal(operations.readiness.actions.find(a=>a.id==='send-email').state,'review_required');assert.ok(operations.usage.runs.some(r=>r.operation==='sales'));
  if(count===1&&!website){
    const archived=await call('/api/businesses','POST',{record:{id:'archived-restore',created:true,params:{...brief,name:'Archived restoration fixture'}}});
    await call('/api/businesses/archived-restore/archive','POST',{archived:true,expectedRevision:archived.business.revision});
    const approvals=(await db.prepare('SELECT * FROM sales_email_approvals ORDER BY sequence_id').all()).results;
    const jobs=(await db.prepare('SELECT * FROM jobs ORDER BY business_id,stage').all()).results;
    const checkpoints=(await db.prepare('SELECT * FROM pmf_checkpoints ORDER BY run_id,task_key').all()).results;
    const folder=await mkdtemp(join(tmpdir(),'businessengine-restore-')),backup=join(folder,'restored.sqlite');
    await db.prepare('VACUUM INTO ?').bind(backup).run();
    const restoredDb=openSqliteDatabase(backup),restoredEmail=emailMock(),restoredDelivery=createSalesEmail({db:restoredDb,client:restoredEmail,now}),restoredSocial=postizMock(),restoredMarketing=createMarketingService({db:restoredDb,key:Buffer.alloc(32,1),env:{PUBLIC_ORIGIN:origin},client:restoredSocial,now});
    try{
      const restoredApi=createApi({db:restoredDb,engine:simulation,marketing:restoredMarketing,sales:createSalesService({db:restoredDb,delivery:restoredDelivery,now}),now});
      await restoredApi.processDue();await restoredMarketing.processDue();await restoredMarketing.drain();await restoredDelivery.processDue();await restoredDelivery.drain();
      assert.equal(restoredEmail.sent.length,0,'Restoring approved/sent records cannot resend stopped messages');assert.equal(restoredSocial.sent.length,0);
      assert.deepEqual((await restoredDb.prepare('SELECT * FROM sales_email_approvals ORDER BY sequence_id').all()).results,approvals);
      assert.deepEqual((await restoredDb.prepare('SELECT * FROM jobs ORDER BY business_id,stage').all()).results,jobs);
      assert.deepEqual((await restoredDb.prepare('SELECT * FROM pmf_checkpoints ORDER BY run_id,task_key').all()).results,checkpoints);
      assert.equal((await restoredDb.prepare("SELECT COUNT(*) n FROM sales_email_outbox WHERE status='accepted'").first()).n,2);
      assert.equal((await restoredDb.prepare("SELECT status FROM sales_email_sequences LIMIT 1").first()).status,'stopped');
      assert.ok(JSON.parse((await restoredDb.prepare("SELECT record_json FROM businesses WHERE id='archived-restore'").first()).record_json).archivedAt);
      assert.equal((await restoredDb.prepare('SELECT amount_cents FROM sales_receipts').first()).amount_cents,200000);
      assert.deepEqual((await restoredDb.prepare('PRAGMA foreign_key_check').all()).results,[]);
    }finally{await restoredDelivery.close();await restoredMarketing.close();restoredDb.close();await rm(folder,{recursive:true,force:true});}
  }
  assert.ok(draftCalls.length>0);assert.ok(draftCalls.every(c=>c.input.businessContext.version===2));
  const retainedTables=['stage_outputs','marketing_campaigns','marketing_posts','sales_quotes','sales_email_outbox','sales_email_approvals','sales_receipts'];
  const retained=await Promise.all(retainedTables.map(async table=>JSON.stringify((await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results)));
  const originalContext=(await call(scope+'/knowledge')).artifacts.find(a=>a.id.startsWith('campaign:'));
  const transmissionCounts=[social.sent.length,email.sent.length];
  await saveThesis('Different buyer segment after publication and accepted quotation.');
  const changed=await call(scope+'/knowledge');assert.ok(changed.artifacts.some(a=>a.id.startsWith('quote:')&&a.impact.status==='needs_review'));assert.ok(changed.artifacts.some(a=>a.id.startsWith('campaign:')&&a.impact.reasons.some(r=>r.field==='customer')));
  const captured=await call(scope+'/knowledge/context?artifactId='+encodeURIComponent(originalContext.id));assert.equal(captured.capturedContext.data.customer,'Factory operations managers.');assert.equal(captured.capturedContext.version,2);
  assert.deepEqual(await Promise.all(retainedTables.map(async table=>JSON.stringify((await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results))),retained);assert.deepEqual([social.sent.length,email.sent.length],transmissionCounts);

  const pilot=(await call(scope+'/pilot/export')).pilot;assert.equal(pilot.events.length,1);assert.equal(pilot.source,'owner-recorded');assert.ok(pilot.transitions.some(e=>e.stage===3&&e.kind==='prepared'));assert.ok(pilot.stages[0].startedAt);assert.equal(pilot.manualHelpMinutes,0);
});
