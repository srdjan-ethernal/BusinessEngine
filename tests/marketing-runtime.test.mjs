import {forgeBlueprint} from './fixtures/forge.mjs';
import {randomUUID} from 'node:crypto';
import {MarketingError} from '../server/postiz-client.mjs';
import {createSalesService} from '../server/sales-service.mjs';
import {createSalesAutomation} from '../server/sales-automation.mjs';
import {salesDraftMock} from './fixtures/sales-ai.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createLiveGtm} from '../server/live-gtm.mjs';
import {createMarketingService} from '../server/marketing-service.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {registrarMock} from './fixtures/domains.mjs';
import {marketingMock,postizMock} from './fixtures/marketing.mjs';
const origin='https://businessengine.test';

test('FORGE continuation keeps six GTM candidates, prepares four LinkedIn tests and finalizes two Sales finalists',async t=>{
 const f=await fixture({count:10,forge:true});t.after(()=>f.close());let p=await f.project();assert.equal(p.results[1].ideas.length,10);assert.equal(p.results[1].selectedIds.length,6);assert.equal(p.results[2].ideas.length,6);assert.equal(p.results[2].selectedIds.length,4);
 await f.prepare();let saved=await f.snapshot();assert.equal(saved.campaigns.length,4);assert.ok(saved.campaigns.every(c=>c.posts.length===3&&c.posts.every(p=>p.platform==='linkedin'&&p.content.videoScript.length>=80)));
 for(const c of saved.campaigns)await f.db.prepare("INSERT INTO marketing_traffic(campaign_id,day,source,requests) VALUES(?,'2026-12-09','linkedin',1)").bind(c.id).run();
 const finalized=await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:(await f.project()).revision});assert.equal(finalized.status,200,JSON.stringify(finalized.body));p=await f.project();assert.equal(p.results[3].ideas.length,4);assert.equal(p.results[3].selectedIds.length,2);assert.ok(p.results[3].selectedIds.every(id=>p.results[2].selectedIds.includes(id)));
});
async function fixture({count=1,fail,mutate,registrar=registrarMock(),website='',websiteResearch=null,withSales=false,forge=false}={}){
 const db=openSqliteDatabase(':memory:'),calls=[],social=postizMock();let timestamp=Date.UTC(2026,11,9,12);
 const agents=simulation.agentDefinitions.filter(agent=>brief.agentIds.includes(agent.id));
 const runtime=createRuntimeEngine({db,websiteResearch,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},simulation,client:marketingMock({calls,fail,mutate}),livePmf:{run:async()=>{const output=pmfOutput(count);if(forge){for(const idea of output.ideas)idea.plan.forgeVenture=forgeBlueprint('planned').venture;output.selectedIds=output.ideas.slice(0,Math.max(1,Math.ceil(count*.6))).map(i=>i.id);}return output;}},liveGtm:createLiveGtm({client:mockGtmClient(),agents,config:{provider:'openai',model:'test-model'}}),documentVersion:0,now:()=>timestamp});
 const salesCalls=[],automation=withSales?createSalesAutomation({db,websiteResearch,now:()=>timestamp,configuration:()=>({ready:true,provider:'openai',model:'test-model',client:salesDraftMock({calls:salesCalls})})}):null;
 const sales=withSales?createSalesService({db,automation,now:()=>timestamp}):null;
 const marketing=createMarketingService({db,key:Buffer.alloc(32,1),env:{PUBLIC_ORIGIN:origin},client:social,registrarClient:registrar,now:()=>timestamp}),api=createApi({db,engine:runtime,marketing,sales,now:()=>timestamp,durations:[1,1,1,1]});
 const raw=(path,method='GET',body,owner='owner')=>api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})}),owner);
 const call=async(...args)=>{const response=await raw(...args);return {status:response.status,body:await response.json()};};
 const project=async()=>(await call('/api/workspace')).body.businesses[0];
 const start=stage=>call('/api/businesses/marketing-project/stages/'+stage+'/start','POST',{});
 const scope='/api/businesses/marketing-project/marketing';
 const snapshot=async()=>(await call(scope)).body;
 await call('/api/businesses','POST',{record:{id:'marketing-project',created:true,activeStep:3,params:{...brief,website,planCount:count,...(forge?{forgePolicyVersion:1}:{})}}});
 for(const stage of [1,2]){assert.equal((await start(stage)).status,200);assert.equal((await api.processDue()).completed,1);}
 return {db,calls,social,registrar,automation,salesCalls,runtime,marketing,api,raw,call,project,start,snapshot,scope,now:()=>timestamp,advance:ms=>timestamp+=ms,async prepare(){await start(3);await api.processDue();},async action(c,action,body={}){return call(scope+'/campaigns/'+c.id+'/'+action,'POST',{expectedRevision:c.revision,...body});},async close(){await automation?.close();await marketing.close();await runtime.close();db.close();}};
}
test('project media cap admits one version, preserves retry identity and blocks a second credit request',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();await f.call(f.scope+'/connection','POST',{apiKey:'mock-postiz-key'});let c=(await f.snapshot()).campaigns[0];
 await f.db.prepare("INSERT INTO project_limits(owner_id,business_id,media_limit,updated_at) VALUES('owner','marketing-project',1,1)").run();
 const [first,second]=c.posts.filter(p=>p.platform==='linkedin'),requestId=randomUUID(),body={requestId,kind:'image',prompt:'A supervised robotic inspection pilot in a factory.',useCredits:true};
 const generate=(post,extra={})=>f.call(f.scope+'/campaigns/'+c.id+'/posts/'+post.id+'/media/generate','POST',{expectedRevision:c.revision,...body,...extra});
 assert.equal((await generate(first)).status,202);c=(await f.snapshot()).campaigns[0];assert.equal((await generate(first)).status,202);
 const denied=await generate(second,{requestId:randomUUID()});assert.equal(denied.status,422);assert.match(denied.body.error,/cap/);
 await f.marketing.processDue();await f.marketing.drain();assert.equal(f.social.generated.length,1);
 const readiness=await f.marketing.readiness('owner','marketing-project');assert.equal(readiness.connected,true);assert.equal(readiness.accountCount,6);assert.equal(readiness.campaigns.length,1);
});

test('lowering a media cap before dispatch holds queued generations without another provider call',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();await f.call(f.scope+'/connection','POST',{apiKey:'mock-postiz-key'});let c=(await f.snapshot()).campaigns[0];
 for(const post of c.posts.filter(p=>p.platform==='linkedin').slice(0,2)){assert.equal((await f.call(f.scope+'/campaigns/'+c.id+'/posts/'+post.id+'/media/generate','POST',{expectedRevision:c.revision,requestId:randomUUID(),kind:'image',prompt:'A supervised robotic inspection pilot in a factory.',useCredits:true})).status,202);c=(await f.snapshot()).campaigns[0];}
 await f.db.prepare("INSERT INTO project_limits(owner_id,business_id,media_limit,updated_at) VALUES('owner','marketing-project',1,1)").run();await f.marketing.processDue();await f.marketing.drain();assert.equal(f.social.generated.length,0);
 assert.equal((await f.db.prepare("SELECT COUNT(*) n FROM marketing_media_jobs WHERE status='failed'").first()).n,2);
});

test('stage three prepares real website and 18 six-network drafts, saves chosen reviews and waits for measured finalization',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.start(3);await f.snapshot();assert.equal(f.calls.length,0);await f.api.processDue();
 const project=await f.project();assert.equal(project.phases[2].status,'paused');assert.equal(project.phases[2].prepared,true);assert.equal(project.phases[2].progress,100);assert.equal(project.phases[2].autoResume.enabled,false);assert.equal(project.results[3].provider,'openai');assert.deepEqual(project.results[3].selectedIds,[]);assert.equal(project.results[3].ideas[0].metricScore,null);
 const saved=await f.snapshot();assert.equal(saved.campaigns.length,1);assert.equal(saved.campaigns[0].posts.length,18);assert.ok(saved.campaigns[0].posts.every(post=>post.status==='draft'));assert.equal(saved.campaigns[0].publicUrl,null);assert.equal(f.social.sent.length,0);
 const review=await f.call('/api/businesses/marketing-project/evaluations/3/1');assert.equal(review.body.ratings.length,2);assert.ok(review.body.research.sources.every(source=>source.id.startsWith('G001')));
 assert.equal((await f.start(4)).status,409);assert.equal((await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:project.revision})).status,422);
});
test('publishing opens only the reviewed token site; private preview cannot collect leads',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 const preview=await f.raw(c.previewUrl);assert.equal(preview.status,200);assert.match(await preview.text(),/Private website preview/);assert.ok(preview.headers.get('Content-Security-Policy').includes("default-src 'none'"));
 assert.equal((await f.marketing.publicFetch(new Request(origin+'/sites/unknown/'))).status,404);
 assert.equal((await f.action(c,'publish')).status,200);c=(await f.snapshot()).campaigns[0];assert.ok(c.publicUrl);
 const site=await f.marketing.publicFetch(new Request(c.publicUrl));assert.equal(site.status,200);assert.match(await site.text(),/Robot Pilot/);
 const lead=await f.marketing.publicFetch(new Request(c.publicUrl+'lead',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:'Test customer',email:'buyer@example.org',message:'Please discuss a supervised pilot.',consent:'yes',source:'linkedin'})}));assert.equal(lead.status,200);
 const leads=await f.call(f.scope+'/campaigns/'+c.id+'/leads');assert.equal(leads.body.leads[0].email,'buyer@example.org');assert.equal((await f.call(f.scope,'GET',undefined,'other-owner')).status,404);
 const project=await f.project(),finalized=await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:project.revision});assert.equal(finalized.status,200);assert.deepEqual(finalized.body.selectedIds,[1]);assert.equal((await f.project()).phases[2].status,'complete');
});
test('credentials are encrypted; approval and connected account selections are required before scheduled publishing',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];
 const secret='postiz-private-test-key';assert.equal((await f.call(f.scope+'/connection','POST',{apiKey:secret})).status,200);
 const connection=await f.db.prepare('SELECT secret_cipher FROM marketing_connections').first();assert.ok(!connection.secret_cipher.includes(secret));assert.ok(!JSON.stringify(await f.snapshot()).includes(secret));
 assert.equal((await f.action(c,'enable',{startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}})).status,422);
 const enabled=await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin',instagram:'account-instagram',tiktok:'account-tiktok',youtube:'account-youtube'}});assert.equal(enabled.status,200,JSON.stringify(enabled.body));
 c=(await f.snapshot()).campaigns[0];assert.equal(c.posts.filter(post=>post.status==='scheduled').length,3);assert.equal(c.posts.filter(post=>post.platform==='tiktok'&&post.status==='draft').length,3);
 f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,1);assert.equal((await f.snapshot()).campaigns[0].posts.filter(post=>post.status==='submitted').length,1);
 c=(await f.snapshot()).campaigns[0];await f.action(c,'sync');assert.equal((await f.snapshot()).campaigns[0].posts.filter(post=>post.status==='published').length,1);
});
test('paused or reset campaigns stop dispatch; unknown provider outcomes never automatically repost',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.call(f.scope+'/connection','POST',{apiKey:'test-postiz-key'});
 await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}});c=(await f.snapshot()).campaigns[0];await f.action(c,'pause');f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,0);
 c=(await f.snapshot()).campaigns[0];await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}});f.social.setFail(true);f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,1);c=(await f.snapshot()).campaigns[0];assert.equal(c.posts.filter(post=>post.status==='uncertain').length,1);assert.ok(!JSON.stringify(c).includes('private token'));f.advance(60001);await f.marketing.processDue();assert.equal(f.social.sent.length,1);
 const oldUrl=c.publicUrl,project=await f.project();assert.equal((await f.call('/api/businesses/marketing-project/stages/3/restart','POST',{expectedRevision:project.revision})).status,200);assert.equal((await f.marketing.publicFetch(new Request(oldUrl))).status,404);assert.equal((await f.snapshot()).campaigns.length,0);
});
test('media and post edits are bounded and stage reset fences all public access',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0],post=c.posts.find(post=>post.platform==='youtube');
 assert.equal((await f.action(c,'posts/'+post.id,{text:post.content.text,title:post.content.title,media:[{url:'https://127.0.0.1/private.mp4',type:'video',aiGenerated:false}]})).status,422);
 assert.equal((await f.action(c,'posts/'+post.id,{text:post.content.text,title:post.content.title,media:[{url:'https://cdn.example.org/demo.mp4',type:'video',aiGenerated:false}]})).status,200);
 c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.call(f.scope+'/connection','POST',{apiKey:'test-postiz-key'});
 assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{youtube:'account-youtube'}})).status,200);assert.equal((await f.snapshot()).campaigns[0].posts.filter(post=>post.status==='scheduled').length,1);
 const project=await f.project();assert.equal((await f.call('/api/businesses/marketing-project','DELETE',{expectedRevision:project.revision})).status,200);assert.equal((await f.db.prepare('SELECT count(*) AS n FROM marketing_campaigns').first()).n,0);assert.equal((await f.marketing.publicFetch(new Request(c.publicUrl))).status,404);
});
test('failed asset generation resumes checkpoints without any publishing side effects',async t=>{
 let failure=true;const f=await fixture({fail:options=>failure&&options.kind==='marketing_agent_review'});t.after(()=>f.close());await f.prepare();assert.equal((await f.project()).phases[2].status,'paused');assert.equal((await f.snapshot()).campaigns.length,0);failure=false;await f.start(3);await f.api.processDue();assert.equal(f.calls.filter(call=>call.kind==='marketing_assets').length,1);assert.equal((await f.snapshot()).campaigns[0].posts.length,18);assert.equal(f.social.sent.length,0);
});
test('full 100-plan funnel prepares 25 websites, 450 drafts and exactly the chosen readiness reviews',async t=>{
 const f=await fixture({count:100});t.after(()=>f.close());await f.prepare();const data=await f.snapshot();assert.equal(data.campaigns.length,25);assert.equal(data.campaigns.flatMap(c=>c.posts).length,450);assert.equal(f.calls.filter(call=>call.kind==='marketing_assets').length,25);assert.equal(f.calls.filter(call=>call.kind==='marketing_agent_review').length,10);assert.equal((await f.db.prepare('SELECT count(*) AS n FROM idea_evaluations WHERE stage=3').first()).n,25);assert.ok(Buffer.byteLength(JSON.stringify((await f.project()).results[3].ideas))<1800000);
});
test('measured enquiries can change the ranking and finalization retains half the candidates',async t=>{
 const f=await fixture({count:7});t.after(()=>f.close());await f.prepare();let data=await f.snapshot();assert.equal(data.campaigns.length,2);
 for(const c of data.campaigns)await f.action(c,'publish');data=await f.snapshot();
 for(const c of data.campaigns)await f.marketing.publicFetch(new Request(c.publicUrl));
 const winner=data.campaigns[0];await f.marketing.publicFetch(new Request(winner.publicUrl+'lead',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({name:'Buyer',email:'buyer@example.org',message:'Discuss this pilot.',consent:'yes'})}));
 const enquiry=(await f.call(f.scope+'/campaigns/'+winner.id+'/leads')).body.leads[0];await f.action(winner,'leads/'+enquiry.id+'/review',{qualified:true});
 const finalized=await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:(await f.project()).revision});assert.equal(finalized.status,200);assert.deepEqual(finalized.body.selectedIds,[winner.ideaId]);const result=(await f.project()).results[3];assert.equal(result.marketingValidated,true);assert.equal(result.marketingPrepared,false);assert.equal(result.ideas[0].metricScore,100);assert.equal(result.ideas[0].marketingMetrics.enquiries,1);
});
test('two social workers cannot submit the same post twice and an expired dispatch stays uncertain',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.call(f.scope+'/connection','POST',{apiKey:'test-postiz-key'});await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}});f.advance(3600001);
 const second=createMarketingService({db:f.db,key:Buffer.alloc(32,1),env:{PUBLIC_ORIGIN:origin},client:f.social,now:f.now});t.after(()=>second.close());await Promise.all([f.marketing.processDue(),second.processDue()]);assert.equal(f.social.sent.length,1);
 const draft=await f.db.prepare("SELECT id FROM marketing_posts WHERE status='draft' LIMIT 1").first();await f.db.prepare("UPDATE marketing_posts SET status='publishing',claim_token='old-worker',lease_expires=? WHERE id=?").bind(f.now()-1,draft.id).run();f.advance(60001);await f.marketing.processDue();assert.equal((await f.db.prepare('SELECT status FROM marketing_posts WHERE id=?').bind(draft.id).first()).status,'uncertain');assert.equal(f.social.sent.length,1);
});
test('connector endpoint changes require reconnecting instead of forwarding a stored key to the new endpoint',async t=>{
 const f=await fixture();t.after(()=>f.close());assert.equal((await f.call(f.scope+'/connection','POST',{apiKey:'private-test-postiz-key'})).status,200);let forwarded=0;
 const changed=createMarketingService({db:f.db,key:Buffer.alloc(32,1),client:{...f.social,baseUrl:'https://another-postiz.example/public/v1',async accounts(){forwarded++;return [];}}});t.after(()=>changed.close());
 const response=await changed.handle(new Request(origin+f.scope+'/connection/refresh',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'}),'owner','marketing-project','marketing/connection/refresh');assert.equal(response.status,503);assert.equal(forwarded,0);assert.ok(!(await response.text()).includes('private-test-postiz-key'));
});
test('a pause that races activation cannot schedule posts from the stale activation',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.call(f.scope+'/connection','POST',{apiKey:'test-postiz-key'});
 let enter,release;const entered=new Promise(resolve=>enter=resolve),gate=new Promise(resolve=>release=resolve),accounts=f.social.accounts;
 f.social.accounts=async(...args)=>{enter();await gate;return accounts(...args);};
 const activation=f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}});await entered;
 assert.equal((await f.action(c,'pause')).status,200);release();assert.equal((await activation).status,409);c=(await f.snapshot()).campaigns[0];assert.equal(c.automationEnabled,false);assert.equal(c.posts.filter(post=>post.status==='scheduled').length,0);
});

async function domainSetup(f){
 await f.prepare();let c=(await f.snapshot()).campaigns[0];
 assert.equal((await f.call(f.scope+'/domain-connection','POST',{apiKey:'pk1_sandbox_mock',secretKey:'sk1_sandbox_mock'})).status,200);
 assert.equal((await f.action(c,'domain-search',{budgetCents:2000})).status,200);
 c=(await f.snapshot()).campaigns[0];const quote=c.domain.quotes.find(q=>q.eligible);
 return {c,quote,body:{quoteId:quote.id,expectedAccount:'test-owner',expectedSandbox:true,confirmed:true,agreeToTerms:true,confirmDomain:quote.domain}};
}
test('domain search saves ten genuine check results, budget eligibility and encrypted registrar connection',async t=>{
 const f=await fixture();t.after(()=>f.close());const {c}=await domainSetup(f);
 assert.equal(c.domain.quotes.length,10);assert.equal(c.domain.quotes.filter(q=>q.eligible).length,7);assert.equal(c.domain.quotes[2].status,'unknown');
 const row=await f.db.prepare('SELECT * FROM domain_connections').first();assert.ok(!row.secret_cipher.includes('sk1_sandbox_mock'));assert.ok(!JSON.stringify(await f.snapshot()).includes('sk1_'));assert.equal((await f.call(f.scope,'GET',undefined,'other-owner')).status,404);
 assert.equal((await f.action(c,'domain-search',{budgetCents:999})).status,200);assert.ok((await f.snapshot()).campaigns[0].domain.quotes.every(q=>!q.eligible));assert.equal(f.registrar.purchases.length,0);
});
test('domain registration requires an exact reviewed quote, terms, budget and current preflight',async t=>{
 const f=await fixture();t.after(()=>f.close());const {c,body}=await domainSetup(f);
 for(const change of [{confirmed:false},{agreeToTerms:false},{confirmDomain:'other.com'},{quoteId:'invented'}])assert.equal((await f.action(c,'domain-purchase',{...body,...change})).status,422);
 assert.equal((await f.action(c,'domain-purchase',{...body,expectedAccount:'other'})).status,409);
 f.registrar.setChanged(true);assert.equal((await f.action(c,'domain-purchase',body)).status,422);assert.equal(f.registrar.purchases.length,0);
 f.registrar.setChanged(false);f.advance(600001);assert.equal((await f.action(c,'domain-purchase',body)).status,422);assert.equal(f.registrar.purchases.length,0);
});
test('concurrent domain orders purchase once, survive a campaign reset and identify sandbox registrations',async t=>{
 const f=await fixture();t.after(()=>f.close());const {c,body}=await domainSetup(f),results=await Promise.all([f.action(c,'domain-purchase',body),f.action(c,'domain-purchase',body)]);
 assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(f.registrar.purchases.length,1);
 let saved=await f.snapshot();assert.equal(saved.registrar.orders[0].status,'sandbox');assert.equal(saved.registrar.orders[0].renewalOff,1);assert.equal(saved.registrar.orders[0].costCents,1000);
 const fresh=saved.campaigns[0];assert.equal((await f.action(fresh,'domain-purchase',body)).status,409);
 const project=await f.project();await f.call('/api/businesses/marketing-project/stages/3/restart','POST',{expectedRevision:project.revision});saved=await f.snapshot();assert.equal(saved.campaigns.length,0);assert.equal(saved.registrar.orders.length,1);assert.equal(f.registrar.purchases.length,1);
});
test('unconfirmed domain outcomes stay saved and can be reconciled without a second purchase',async t=>{
 const f=await fixture();t.after(()=>f.close());const {c,body}=await domainSetup(f);f.registrar.setUnknown(true);
 const failed=await f.action(c,'domain-purchase',body);assert.equal(failed.status,503);assert.ok(!JSON.stringify(failed).includes('Private registrar'));
 let saved=await f.snapshot(),order=saved.registrar.orders[0];assert.equal(order.status,'uncertain');
 await f.action(saved.campaigns[0],'domain-purchase',body);assert.equal(f.registrar.purchases.length,1);
 assert.equal((await f.action(saved.campaigns[0],'domain-reconcile',{orderId:order.id})).status,200);saved=await f.snapshot();assert.equal(saved.registrar.orders[0].status,'sandbox');assert.equal(f.registrar.purchases.length,1);
});
test('existing websites become social destinations without altering hosting or requiring generated publication',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 assert.equal((await f.action(c,'domain-existing',{website:'https://myrobots.com/shop'})).status,200);c=(await f.snapshot()).campaigns[0];assert.equal(c.domain.websiteUrl,'https://myrobots.com/shop');assert.equal(c.publishedAt,null);
 await f.call(f.scope+'/connection','POST',{apiKey:'mock-postiz-key'});
 assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}})).status,200);
 f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent[0].link,'https://myrobots.com/shop');
 c=(await f.snapshot()).campaigns[0];assert.equal((await f.action(c,'domain-existing',{website:'https://other.com'})).status,422);
});


test('website copy can be edited privately without rerunning AI, changing GTM prices or touching social drafts',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();const c=(await f.snapshot()).campaigns[0],beforeCalls=f.calls.length,website={...c.content.website,headline:'A founder-reviewed robotic inspection pilot'};
 const response=await f.action(c,'website',{website});assert.equal(response.status,200,JSON.stringify(response.body));const saved=(await f.snapshot()).campaigns[0];assert.equal(saved.revision,c.revision+1);assert.equal(saved.content.website.headline,website.headline);assert.equal(saved.content.websiteEdit.source,'owner');assert.deepEqual(saved.catalogue,c.catalogue);assert.deepEqual(saved.posts,c.posts);assert.equal(f.calls.length,beforeCalls);
 assert.match(await (await f.raw(saved.previewUrl)).text(),/founder-reviewed robotic inspection pilot/);assert.equal((await f.action(c,'website',{website})).status,409);assert.ok(saved.events.some(event=>event.event==='website_draft_updated'));
});

test('website edits validate copy, keep prices immutable and require an unpublished paused campaign',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 for(const website of [{...c.content.website,headline:'short'},{...c.content.website,faq:[]},{...c.content.website,injected:'extra'}])assert.equal((await f.action(c,'website',{website})).status,422);
 assert.equal((await f.action(c,'website',{website:c.content.website,catalogue:[]})).status,422);
 assert.equal((await f.call(f.scope+'/campaigns/'+c.id+'/website','POST',{expectedRevision:c.revision,website:c.content.website},'other-owner')).status,404);
 await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];assert.equal((await f.action(c,'website',{website:c.content.website})).status,422);
 await f.action(c,'unpublish');c=(await f.snapshot()).campaigns[0];const malicious={...c.content.website,headline:'<script>alert(1)</script> A readable headline'};assert.equal((await f.action(c,'website',{website:malicious})).status,200);const html=await (await f.raw(c.previewUrl)).text();assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
});


test('website editing stays blocked while automation runs and after a measured experiment is finalized',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.call(f.scope+'/connection','POST',{apiKey:'synthetic-postiz-key'});assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}})).status,200);c=(await f.snapshot()).campaigns[0];assert.equal((await f.action(c,'website',{website:c.content.website})).status,422);
 await f.action(c,'pause');c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];await f.marketing.publicFetch(new Request(c.publicUrl));const project=await f.project();assert.equal((await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:project.revision})).status,200);c=(await f.snapshot()).campaigns[0];await f.action(c,'unpublish');c=(await f.snapshot()).campaigns[0];const rejected=await f.action(c,'website',{website:c.content.website});assert.equal(rejected.status,422);assert.match(rejected.body.error,/finalized/);
});


test('public forms normalize duplicate addresses, retain durable limits across service restarts and isolate client IPs',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];
 const submit=(service,email,address='198.51.100.1')=>service.publicFetch(new Request(c.publicUrl+'lead',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({name:'Unverified contact',email,message:'Please discuss the pilot.',consent:'yes'})}),{address});
 assert.equal((await submit(f.marketing,' Buyer@Example.org ')).status,200);assert.equal((await submit(f.marketing,'buyer@example.org')).status,200);
 let leads=(await f.call(f.scope+'/campaigns/'+c.id+'/leads')).body.leads;assert.equal(leads.length,1);assert.equal(leads[0].email,'buyer@example.org');assert.equal(leads[0].qualified,null);
 const restarted=createMarketingService({db:f.db,key:Buffer.alloc(32,1),env:{PUBLIC_ORIGIN:origin},client:f.social,now:f.now});t.after(()=>restarted.close());
 for(let i=0;i<3;i++)assert.equal((await submit(restarted,'duplicate@example.org')).status,200);
 const limited=await submit(restarted,'other@example.org');assert.equal(limited.status,429);assert.equal(limited.headers.get('Retry-After'),'60');
 assert.equal((await submit(restarted,'legitimate@example.org','198.51.100.2')).status,200);
 const stored=await f.db.prepare('SELECT bucket FROM public_form_limits').all();assert.ok(stored.results.every(row=>!row.bucket.includes('198.51.100.')));
 f.advance(60000);assert.equal((await submit(restarted,'later@example.org')).status,200);
});

test('repeat loads, source changes and known bots cannot inflate counted daily visits',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];await f.action(c,'publish');c=(await f.snapshot()).campaigns[0];
 for(const source of ['linkedin','facebook','direct'])await f.marketing.publicFetch(new Request(c.publicUrl+'?utm_source='+source,{headers:{'User-Agent':'Example browser'}}),{address:'198.51.100.1'});
 await f.marketing.publicFetch(new Request(c.publicUrl,{headers:{'User-Agent':'Googlebot'}}),{address:'198.51.100.2'});
 assert.equal((await f.snapshot()).campaigns[0].metrics.requests,1);
 await f.marketing.publicFetch(new Request(c.publicUrl,{headers:{'User-Agent':'Example browser'}}),{address:'198.51.100.2'});
 assert.equal((await f.snapshot()).campaigns[0].metrics.requests,2);
});

test('unreviewed contacts never raise the marketing score; owner qualification requires the current campaign revision',async t=>{
 const f=await fixture({count:7});t.after(()=>f.close());await f.prepare();let data=await f.snapshot();for(const c of data.campaigns)await f.action(c,'publish');data=await f.snapshot();
 const first=data.campaigns[0];for(const c of data.campaigns)await f.marketing.publicFetch(new Request(c.publicUrl));
 await f.marketing.publicFetch(new Request(first.publicUrl+'lead',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({name:'Unknown buyer',email:'unverified@example.org',message:'Interested',consent:'yes'})}));
 const lead=(await f.call(f.scope+'/campaigns/'+first.id+'/leads')).body.leads[0];
 assert.equal((await f.call(f.scope+'/campaigns/'+first.id+'/leads/'+lead.id+'/review','POST',{qualified:true,expectedRevision:first.revision},'other-owner')).status,404);
 assert.equal((await f.action({...first,revision:first.revision-1},'leads/'+lead.id+'/review',{qualified:true})).status,409);
 await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:(await f.project()).revision});
 assert.ok((await f.project()).results[3].ideas.every(idea=>idea.metricScore===0));
});


test('initial existing website informs GTM and Marketing, prevents replacement generation and becomes the social destination',async t=>{
 const context={url:'https://existing-business.com/services',status:'ready',capturedAt:'2026-12-12T10:00:00Z',gaps:[],pages:[{id:'W001',url:'https://existing-business.com/services',title:'Existing inspection brand',text:'Published service: supervised industrial inspections with an experienced delivery team.',retrievedAt:'2026-12-12T10:00:00Z'}]},captures=[];
 const f=await fixture({website:context.url,websiteResearch:{async get(owner,business,url){captures.push({owner,business,url});return context;}}});t.after(()=>f.close());
 await f.prepare();const c=(await f.snapshot()).campaigns[0],assets=f.calls.find(call=>call.kind==='marketing_assets');
 assert.equal(c.domain.websiteUrl,context.url);assert.equal(c.content.websiteMode,'existing');assert.equal(c.content.website.headline,undefined);assert.equal(c.content.websiteRecommendations.length,3);assert.equal(c.publishedAt,null);
 assert.equal(assets.options.schema.properties.website,undefined);assert.equal(assets.input.brief.existingWebsite.pages[0].text,context.pages[0].text);assert.match(assets.input.task,/Do not generate a replacement website/);
 assert.ok(f.calls.filter(call=>call.kind==='marketing_agent_review').every(call=>call.input.brief.existingWebsite.pages.length===1));
 const project=await f.project();assert.ok(project.results[2].ideas[0].gtm.research.sources.some(source=>source.id==='W001'));
 for(const action of ['publish','website','domain-search','domain-purchase','domain-existing'])assert.equal((await f.action(c,action,{website:'https://other.com',budgetCents:5000})).status,422,action);
 assert.equal((await f.raw(c.previewUrl)).status,422);assert.equal((await f.raw(c.previewUrl.replace(/preview$/,'download'))).status,422);
 await f.call(f.scope+'/connection','POST',{apiKey:'synthetic-postiz-key'});assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}})).status,200);
 f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent[0].link,context.url);assert.ok(captures.length>=3);
});

test('external enquiry integration accepts only the configured origin and keeps qualification and Sales gates',async t=>{
 const f=await fixture({website:'https://existing-business.com/services',withSales:true});t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 assert.equal(c.integration.status,'awaiting_installation');assert.match(c.integration.embedCode,/<iframe src="https:\/\/businessengine.test/);assert.equal(c.integration.allowedOrigin,'https://existing-business.com');
 const form=await f.marketing.publicFetch(new Request(c.integration.formUrl));assert.equal(form.status,200);assert.match(form.headers.get('content-security-policy'),/frame-ancestors 'self' https:\/\/existing-business.com/);assert.match(await form.text(),/name="consent"/);
 const redirect=await f.marketing.publicFetch(new Request(c.integration.submitUrl.replace(/lead$/,'')));assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'https://existing-business.com/services');
 const submit=(source,extra={})=>f.marketing.publicFetch(new Request(c.integration.submitUrl,{method:'POST',headers:{Origin:source,'Sec-Fetch-Site':'cross-site','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:'Existing website buyer',email:' Buyer@Example.org ',message:'Please propose an inspection pilot.',consent:'yes',...extra})}),{address:'external-client'});
 assert.equal((await submit('https://attacker.com')).status,403);assert.equal((await submit('https://existing-business.com',{consent:''})).status,422);assert.equal((await submit('https://existing-business.com')).status,200);assert.equal((await submit('https://existing-business.com')).status,200);
 let leads=(await f.call(f.scope+'/campaigns/'+c.id+'/leads')).body.leads;assert.equal(leads.length,1);assert.equal(leads[0].email,'buyer@example.org');assert.equal(leads[0].source,'website');assert.equal(leads[0].qualified,null);assert.equal((await f.snapshot()).campaigns[0].integration.status,'enquiries_received');
 const snapshot=await f.snapshot();c=snapshot.campaigns[0];assert.equal((await f.action(c,'leads/'+leads[0].id+'/review',{qualified:true})).status,200);
 const project=await f.project();assert.equal((await f.call(f.scope+'/finalize','POST',{expectedProjectRevision:project.revision})).status,200);
 const opened=await f.call('/api/businesses/marketing-project/sales/start','POST',{expectedProjectRevision:(await f.project()).revision});assert.equal(opened.status,201,JSON.stringify(opened.body));
 await f.automation.processDue();await f.automation.drain();const w=(await f.call('/api/businesses/marketing-project/sales')).body.workspace;assert.equal(w.opportunities.length,1);assert.equal(w.opportunities[0].source_lead_id,leads[0].id);assert.equal(w.followups.length,4);assert.equal(w.candidates[0].website,'https://existing-business.com/services');assert.equal(f.salesCalls.length,1);assert.equal(f.salesCalls[0].input.business.website,'https://existing-business.com/services');assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM sales_email_sequences').first()).n,0);
 const saved=(await f.db.prepare('SELECT * FROM marketing_leads').all()).results;assert.equal(saved.length,1);
 assert.equal((await f.raw('/api/businesses/marketing-project/website-context','GET',undefined,'other-owner')).status,404);
 const current=await f.project();assert.equal((await f.call('/api/businesses/marketing-project/archive','POST',{expectedRevision:current.revision,archived:true})).status,200);
 assert.equal((await submit('https://existing-business.com',{email:'another@example.org'})).status,410);
});

test('website snapshots are read-only and owner-scoped; PMF restart and input edits invalidate captured context',async t=>{
 const f=await fixture({website:'https://existing-business.com'});t.after(()=>f.close());
 const insert=()=>f.db.prepare('INSERT INTO website_contexts(owner_id,business_id,website_url,snapshot_json,created_at) VALUES(?,?,?,?,1)').bind('owner','marketing-project','https://existing-business.com',JSON.stringify({status:'ready',pages:[{id:'W001',text:'Owner website snapshot'}]})).run();
 await insert();const path='/api/businesses/marketing-project/website-context';assert.equal((await f.call(path)).body.context.pages[0].text,'Owner website snapshot');assert.equal((await f.call(path,'GET',undefined,'other')).status,404);assert.equal(f.calls.length,0);
 const p=await f.project();assert.equal((await f.call('/api/businesses/marketing-project/stages/1/restart','POST',{expectedRevision:p.revision})).status,200);assert.equal((await f.call(path)).body.context,null);
 await insert();const current=await f.project();current.params.website='https://another-company.com';assert.equal((await f.call('/api/businesses/marketing-project','PUT',{record:current,expectedRevision:current.revision})).status,200);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM website_contexts').first()).n,0);
});

test('historical campaigns automatically use the initial website even before a domain configuration exists',async t=>{
 const f=await fixture({website:'https://existing-business.com'});t.after(()=>f.close());await f.prepare();let c=(await f.snapshot()).campaigns[0];
 await f.db.prepare('DELETE FROM campaign_domains WHERE campaign_id=?').bind(c.id).run();c=(await f.snapshot()).campaigns[0];assert.equal(c.domain.fromProject,true);assert.equal(c.integration.website,'https://existing-business.com');assert.equal((await f.action(c,'publish')).status,422);
 await f.call(f.scope+'/connection','POST',{apiKey:'synthetic-postiz-key'});assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}})).status,200);
 f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,1);assert.equal(f.social.sent[0].link,'https://existing-business.com');
});

test('www redirects allow the safely captured canonical website origin, without allowing other external origins',async t=>{
 const f=await fixture({website:'https://www.existing-business.com'});t.after(()=>f.close());await f.prepare();
 await f.db.prepare('INSERT INTO website_contexts(owner_id,business_id,website_url,snapshot_json,created_at) VALUES(?,?,?,?,1)').bind('owner','marketing-project','https://www.existing-business.com',JSON.stringify({status:'ready',pages:[{url:'https://existing-business.com/home',id:'W001'}]})).run();
 const c=(await f.snapshot()).campaigns[0];assert.deepEqual(c.integration.allowedOrigins,['https://www.existing-business.com','https://existing-business.com']);
 const form=await f.marketing.publicFetch(new Request(c.integration.formUrl));assert.match(form.headers.get('content-security-policy'),/frame-ancestors 'self' https:\/\/www.existing-business.com https:\/\/existing-business.com/);
 const submit=origin=>f.marketing.publicFetch(new Request(c.integration.submitUrl,{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'cross-site'},body:new URLSearchParams({name:'Buyer',email:'canonical@example.org',message:'Discuss a pilot.',consent:'yes'})}));
 assert.equal((await submit('https://other-existing-business.com')).status,403);assert.equal((await submit('https://existing-business.com')).status,200);
});

test('a campaign change during form submission returns a retryable error rather than falsely confirming a lost enquiry',async t=>{
 const f=await fixture({website:'https://existing-business.com'});t.after(()=>f.close());await f.prepare();const c=(await f.snapshot()).campaigns[0];
 const request=new Request(c.integration.submitUrl,{method:'POST',headers:{Origin:'https://existing-business.com'},body:'unused'});request.text=async()=>{await f.db.prepare('UPDATE marketing_campaigns SET revision=revision+1 WHERE id=?').bind(c.id).run();return new URLSearchParams({name:'Buyer',email:'race@example.org',message:'Discuss a pilot.',consent:'yes'}).toString();};
 const response=await f.marketing.publicFetch(request);assert.equal(response.status,409);assert.match(await response.text(),/Reload this form/);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM marketing_leads').first()).n,0);
});


async function mediaFixture(t){const f=await fixture({website:'https://existing-business.com'});t.after(()=>f.close());await f.prepare();await f.call(f.scope+'/connection','POST',{apiKey:'postiz-media-test-key'});return f;}
const mediaPost=(f,c,p,action,body={})=>f.action(c,'posts/'+p.id+'/media/'+action,body);
const generationInput=(kind='image')=>({requestId:randomUUID(),kind,prompt:'Show a supervised robotic inspection pilot on a clearly labelled demonstration production line.',orientation:'vertical',useCredits:true});
async function completeMedia(f){await f.marketing.processDue();await f.marketing.drain();return (await f.snapshot()).campaigns[0];}
async function approveMedia(f,c,p){const job=p.generations[0],review=await f.call(f.scope+'/campaigns/'+c.id+'/posts/'+p.id+'/media/'+job.id+'/review');assert.equal(review.status,200);return mediaPost(f,c,p,job.id+'/approve',{reviewed:true,fingerprint:review.body.fingerprint});}

test('generated images are durable review-only versions until exact approval, then publish with AI disclosure',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts.find(p=>p.platform==='instagram'),input=generationInput();
 assert.equal((await mediaPost(f,c,p,'generate',input)).status,202);assert.equal(f.social.generated.length,0);assert.equal((await mediaPost(f,c,p,'generate',input)).status,202,'A lost response retry must not create another request');
 c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.equal(f.social.generated.length,1);assert.equal(p.generations[0].status,'ready');assert.equal(p.mediaApproved,false);assert.deepEqual(p.media,[]);assert.equal(c.automationEnabled,false);
 assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{instagram:'account-instagram'}})).status,422);
 assert.equal((await mediaPost(f,c,p,p.generations[0].id+'/approve',{reviewed:true,fingerprint:'wrong'})).status,409);
 assert.equal((await approveMedia(f,c,p)).status,200);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);assert.equal(p.mediaApproved,true);assert.equal(p.media[0].aiGenerated,true);assert.equal(p.media[0].generationId,input.requestId);
 assert.equal((await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{instagram:'account-instagram'}})).status,200);f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,1);assert.equal(f.social.sent[0].aiGenerated,true);
 assert.equal(JSON.stringify(await f.snapshot()).includes('postiz-media-test-key'),false);
});

test('video generation stores orientation, preview URL and versions, with no implicit publishing or generation on reads',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts.find(p=>p.platform==='youtube');
 assert.equal((await mediaPost(f,c,p,'generate',generationInput('image'))).status,422);assert.equal((await mediaPost(f,c,p,'generate',{...generationInput('video'),orientation:'horizontal'})).status,202);
 c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.equal(p.generations[0].kind,'video');assert.match(p.generations[0].url,/\.mp4$/);assert.equal(f.social.generated[0].input.orientation,'horizontal');assert.equal(f.social.generated[0].input.generator,'veo3');
 await f.snapshot();await f.call(f.scope+'/campaigns/'+c.id+'/posts/'+p.id+'/media');assert.equal(f.social.generated.length,1);assert.equal(f.social.sent.length,0);
 assert.equal((await approveMedia(f,c,p)).status,200);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);
 assert.equal((await mediaPost(f,c,p,'generate',generationInput('video'))).status,202);c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.deepEqual(p.generations.map(j=>j.version),[2,1]);assert.equal(p.mediaApproved,false,'An old attachment cannot bypass review of the requested replacement');
 assert.equal((await mediaPost(f,c,p,p.generations[0].id+'/reject')).status,200);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);assert.equal(p.mediaApproved,true,'Rejecting the replacement preserves the previously approved attachment');
});

test('post edits invalidate generated-media approval without spending another credit; review can approve the same asset again',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts.find(p=>p.platform==='instagram');await mediaPost(f,c,p,'generate',generationInput());c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);await approveMedia(f,c,p);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);
 assert.equal((await f.action(c,'posts/'+p.id,{title:p.content.title,text:p.content.text,media:p.media})).status,200);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);assert.equal(p.mediaApproved,true,'An unchanged save keeps exact approval');
 assert.equal((await f.action(c,'posts/'+p.id,{title:p.content.title,text:p.content.text+' Updated owner copy.',media:[{...p.media[0],aiGenerated:false}]})).status,200);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);assert.equal(p.generations[0].status,'ready');assert.equal(p.mediaApproved,false);assert.equal(p.media[0].aiGenerated,true);assert.equal(f.social.generated.length,1);
 assert.equal((await approveMedia(f,c,p)).status,200);assert.equal((await f.snapshot()).campaigns[0].posts.find(item=>item.id===p.id).mediaApproved,true);
});

test('media requests require credit consent, current revision, paused campaign and owner scope',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts[0],input=generationInput();
 assert.equal((await mediaPost(f,c,p,'generate',{...input,useCredits:false})).status,422);assert.equal((await mediaPost(f,{...c,revision:c.revision-1},p,'generate',input)).status,409);
 const path=f.scope+'/campaigns/'+c.id+'/posts/'+p.id+'/media/generate';assert.equal((await f.call(path,'POST',{...input,expectedRevision:c.revision},'other-owner')).status,404);
 const cross=await f.api.fetch(new Request(origin+path,{method:'POST',headers:{Origin:'https://foreign.example'},body:JSON.stringify({...input,expectedRevision:c.revision})}),'owner');assert.equal(cross.status,403);
 await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{linkedin:'account-linkedin'}});c=(await f.snapshot()).campaigns[0];assert.equal((await mediaPost(f,c,p,'generate',input)).status,422);assert.equal(f.social.generated.length,0);assert.equal((await f.db.prepare('SELECT COUNT(*) AS n FROM marketing_media_jobs').first()).n,0);
});

test('quota errors and ambiguous generation outcomes never automatically consume another credit',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts[0],calls=0;f.social.generateImage=async()=>{calls++;throw Object.assign(new MarketingError('Postiz image credits exhausted.'),{confirmed:true,httpStatus:402});};
 await mediaPost(f,c,p,'generate',generationInput());c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.equal(p.generations[0].status,'failed');f.advance(1200001);await completeMedia(f);assert.equal(calls,1);
 f.social.generateImage=async()=>{calls++;throw Error('PRIVATE_PROVIDER_SECRET');};await mediaPost(f,c,p,'generate',generationInput());c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.equal(p.generations[0].status,'uncertain');assert.ok(!JSON.stringify(p).includes('PRIVATE_PROVIDER_SECRET'));assert.equal(p.mediaApproved,false);await completeMedia(f);assert.equal(calls,2);
});

test('two media workers claim each request once and archiving fences late results without restarting on restore',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts[0],release,startedResolve,calls=0;const started=new Promise(resolve=>startedResolve=resolve),wait=new Promise(resolve=>release=resolve);
 f.social.generateImage=async()=>{calls++;startedResolve();await wait;return {id:'late-image',url:'https://cdn.example.org/late.png'};};await mediaPost(f,c,p,'generate',generationInput());
 const other=createMarketingService({db:f.db,key:Buffer.alloc(32,1),client:f.social,env:{PUBLIC_ORIGIN:origin},now:f.now});t.after(()=>other.close());await Promise.all([f.marketing.processDue(),other.processDue()]);await started;assert.equal(calls,1);
 const project=await f.project();assert.equal((await f.call('/api/businesses/marketing-project/archive','POST',{expectedRevision:project.revision,archived:true})).status,200);release();await Promise.all([f.marketing.drain(),other.drain()]);assert.equal((await f.db.prepare('SELECT status FROM marketing_media_jobs').first()).status,'cancelled');
 const archived=await f.project();await f.call('/api/businesses/marketing-project/archive','POST',{expectedRevision:archived.revision,archived:false});f.advance(1200001);await completeMedia(f);assert.equal(calls,1);
});

test('a stale approved hash cannot reach the publishing provider, even when a post was previously scheduled',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts.find(p=>p.platform==='instagram');await mediaPost(f,c,p,'generate',generationInput());c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);await approveMedia(f,c,p);c=(await f.snapshot()).campaigns[0];await f.action(c,'enable',{approved:true,startAt:new Date(f.now()+60000).toISOString(),accounts:{instagram:'account-instagram'}});
 await f.db.prepare("UPDATE marketing_media_jobs SET approved_hash='tampered' WHERE post_id=?").bind(p.id).run();f.advance(3600001);await f.marketing.processDue();assert.equal(f.social.sent.length,0);assert.equal((await f.snapshot()).campaigns[0].posts.find(item=>item.id===p.id).status,'draft');
});

test('queued media survives a service restart, but an expired running job is held without automatic regeneration',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts[0];await mediaPost(f,c,p,'generate',generationInput());
 const restarted=createMarketingService({db:f.db,key:Buffer.alloc(32,1),client:f.social,env:{PUBLIC_ORIGIN:origin},now:f.now});t.after(()=>restarted.close());await restarted.processDue();await restarted.drain();assert.equal(f.social.generated.length,1);c=(await f.snapshot()).campaigns[0];p=c.posts.find(item=>item.id===p.id);
 await mediaPost(f,c,p,'generate',generationInput());await f.db.prepare("UPDATE marketing_media_jobs SET status='running',lease_expires=0,lease_token='dead-worker' WHERE status='queued'").run();await restarted.processDue();await restarted.drain();assert.equal(f.social.generated.length,1);assert.equal((await f.snapshot()).campaigns[0].posts.find(item=>item.id===p.id).generations[0].status,'uncertain');
});

test('changing Postiz credentials before queued generation prevents spending against either account',async t=>{
 const f=await mediaFixture(t);let c=(await f.snapshot()).campaigns[0],p=c.posts[0];await mediaPost(f,c,p,'generate',generationInput());await f.call(f.scope+'/connection','POST',{apiKey:'another-postiz-test-key'});c=await completeMedia(f);p=c.posts.find(item=>item.id===p.id);assert.equal(p.generations[0].status,'failed');assert.match(p.generations[0].error,/connection changed/);assert.equal(f.social.generated.length,0);
});
