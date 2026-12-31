import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createLiveGtm} from '../server/live-gtm.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {marketingMock,postizMock} from './fixtures/marketing.mjs';
test('anonymous customers can access only published sites while the workspace, previews and lead list stay authenticated',async t=>{
 let runtime;const social=postizMock();const engine={generateStage:(...args)=>runtime.generateStage(...args),capabilities:()=>runtime.capabilities(),enrichBusiness:(...args)=>runtime.enrichBusiness(...args),validateStart:(...args)=>runtime.validateStart(...args),isBackgroundStage:stage=>runtime.isBackgroundStage(stage),cancel:(...args)=>runtime.cancel(...args),close:()=>runtime.close()};
 const running=await startServer({port:0,database:':memory:',runtimeEnv:{PUBLIC_ORIGIN:'https://synthetic-forge.example',BUSINESS_ENGINE_PROXY_TOKEN:'a'.repeat(64)},backgroundInterval:100000,stageEngine:engine,marketingClient:social,authorize:request=>request.headers.get('Authorization')==='test-authorized'?'owner':new Response('Sign in',{status:401}),durations:[1,1,1,1]});t.after(()=>running.close());
 const agents=simulation.agentDefinitions.filter(a=>brief.agentIds.includes(a.id));runtime=createRuntimeEngine({db:running.db,simulation,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:marketingMock(),livePmf:{run:async()=>{const out=pmfOutput();for(const idea of out.ideas)idea.plan.forgeVenture=forgeBlueprint().venture;return out;}},liveGtm:createLiveGtm({client:mockGtmClient(),agents,config:{provider:'openai',model:'test-model'}}),documentVersion:0});
 const call=(path,method='GET',body,authorized=true)=>fetch(running.url+path,{method,headers:{Origin:running.url,'Content-Type':'application/json',...(authorized?{Authorization:'test-authorized'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await call('/api/businesses','POST',{record:{id:'http-marketing',created:true,params:brief}})).status,201);
 for(const stage of [1,2,3]){assert.equal((await call('/api/businesses/http-marketing/stages/'+stage+'/start','POST',{})).status,200);await running.api.processDue();}
 let accountReads=0;const accounts=social.accounts;social.accounts=(...args)=>{accountReads++;return accounts(...args);};
 const pending=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];assert.equal(pending.launchReadiness.model.modelReady,false);assert.equal(pending.launchReadiness.canPublishWebsite,false);assert.equal(pending.launchReadiness.canEnableLinkedIn,false);
 assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+pending.id+'/publish','POST',{expectedRevision:pending.revision})).status,422);
 assert.equal(accountReads,0,'Reading readiness and blocking publication must not call Postiz');
 const model=await call('/api/businesses/http-marketing/forge/blueprint','POST',{requestId:crypto.randomUUID(),expectedRevision:0,data:forgeBlueprint()});assert.equal(model.status,201,await model.text());
 let snapshot=await (await call('/api/businesses/http-marketing/marketing')).json(),c=snapshot.campaigns[0];assert.ok(c);
 assert.equal(c.launchReadiness.model.blueprintVersion,1);assert.equal(c.launchReadiness.model.catalogueMatches,true);assert.equal(c.launchReadiness.canPublishWebsite,true);assert.equal(c.launchReadiness.canEnableLinkedIn,false);assert.equal(accountReads,0);assert.doesNotMatch(JSON.stringify(c.launchReadiness),/artifactRef|secret_cipher|apiKey/);
 const savedModel=await running.db.prepare('SELECT data_json FROM forge_blueprints WHERE owner_id=? AND business_id=?').bind('owner','http-marketing').first();
 for(const [field,mutate] of [['modelReady',d=>d.modelEvidence.attested=false],['candidateMatches',d=>d.candidateId=9999],['catalogueMatches',d=>d.venture.paidPilot.grossPriceEur+=10]]){
  const changed=JSON.parse(savedModel.data_json);mutate(changed);await running.db.prepare('UPDATE forge_blueprints SET data_json=? WHERE owner_id=? AND business_id=?').bind(JSON.stringify(changed),'owner','http-marketing').run();
  const blocked=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];assert.equal(blocked.launchReadiness.model[field],false,field);assert.equal(blocked.launchReadiness.canPublishWebsite,false,field);assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/publish','POST',{expectedRevision:c.revision})).status,422,field);
 }
 await running.db.prepare('UPDATE forge_blueprints SET data_json=? WHERE owner_id=? AND business_id=?').bind(savedModel.data_json,'owner','http-marketing').run();assert.equal(accountReads,0);
 assert.equal((await call(c.previewUrl,'GET',undefined,false)).status,401);
 assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/publish','POST',{expectedRevision:c.revision})).status,200);snapshot=await (await call('/api/businesses/http-marketing/marketing')).json();c=snapshot.campaigns[0];
 const path=new URL(c.publicUrl).pathname,site=await call(path,'GET',undefined,false);assert.equal(site.status,200);assert.match(await site.text(),/Robot Pilot/);assert.match(site.headers.get('Content-Security-Policy'),/script|default-src 'none'/);
 for(const privatePath of ['/','/api/config','/api/workspace',c.previewUrl,'/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/leads'])assert.equal((await call(privatePath,'GET',undefined,false)).status,401,privatePath);
 const lead=await fetch(running.url+path+'lead',{method:'POST',headers:{Origin:running.url,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({company:'Synthetic manufacturing company',name:'HTTP buyer',email:'buyer@example.org',message:'Please discuss this pilot.',consent:'yes'})});assert.equal(lead.status,200);
 assert.equal((await (await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/leads')).json()).leads.length,1);
 const post=extra=>fetch(running.url+path+'lead',{method:'POST',headers:{Origin:running.url,'Content-Type':'application/x-www-form-urlencoded',...extra},body:new URLSearchParams({company:'Synthetic manufacturing company',name:'Rate test',email:'rate-test@example.org',message:'Local test only',consent:'yes'})});
 for(let n=0;n<4;n++)assert.equal((await post({'X-Forwarded-For':'198.51.100.'+n,'X-BusinessEngine-Client-IP':'198.51.100.'+n})).status,200);
 assert.equal((await post({'X-Forwarded-For':'198.51.100.100'})).status,429,'Untrusted forwarding cannot bypass the socket-address limit');
 assert.equal((await post({'X-BusinessEngine-Client-IP':'198.51.100.101','X-BusinessEngine-Proxy-Token':'a'.repeat(64)})).status,200,'An authenticated proxy preserves an independent visitor limit');
 await call('/api/businesses/http-marketing/marketing/connection','POST',{apiKey:'synthetic-postiz-key'});
 snapshot=await (await call('/api/businesses/http-marketing/marketing')).json();c=snapshot.campaigns[0];assert.deepEqual(snapshot.platforms,['linkedin']);assert.equal(c.posts.length,3);
 assert.equal(c.launchReadiness.checks.find(check=>check.id==='linkedin').ready,true);assert.equal(c.launchReadiness.canEnableLinkedIn,false);assert.equal(accountReads,1,'Workspace reads use saved account metadata');
 const route='/api/businesses/http-marketing/marketing/campaigns/'+c.id,videoPost=c.posts[0];
 let edited=await call(route+'/posts/'+videoPost.id,'POST',{expectedRevision:c.revision,title:videoPost.content.title,text:videoPost.content.text,videoScript:videoPost.content.videoScript,media:[{url:'https://cdn.example.org/approved-explainer.mp4',type:'video',aiGenerated:true}]});assert.equal(edited.status,200);
 c=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];
 const enable=accounts=>call(route+'/enable','POST',{expectedRevision:c.revision,approved:true,startAt:new Date(Date.now()+60000).toISOString(),accounts});
 assert.equal((await enable({facebook:'account-facebook'})).status,422);assert.equal((await enable({linkedin:'account-linkedin'})).status,422);assert.equal(social.sent.length,0);
 assert.equal((await call(route+'/posts/'+videoPost.id+'/video-approve','POST',{expectedRevision:c.revision,reviewed:true})).status,200);
 c=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];assert.equal(c.posts[0].videoApproved,true);assert.equal((await call(route+'/posts/'+videoPost.id,'POST',{expectedRevision:c.revision,title:videoPost.content.title,text:videoPost.content.text+' Reviewed revision.',videoScript:videoPost.content.videoScript,media:[{url:'https://cdn.example.org/approved-explainer.mp4',type:'video',aiGenerated:true}]})).status,200);c=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];assert.equal(c.posts[0].videoApproved,false);assert.equal((await enable({linkedin:'account-linkedin'})).status,422);assert.equal((await call(route+'/posts/'+videoPost.id+'/video-approve','POST',{expectedRevision:c.revision,reviewed:true})).status,200);c=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];assert.equal((await enable({linkedin:'account-linkedin'})).status,200);
 await running.db.prepare("UPDATE marketing_posts SET scheduled_at=0 WHERE id=?").bind(videoPost.id).run();
 await running.marketing.processDue();assert.equal(social.sent.length,1);assert.equal(social.sent[0].account.platform,'linkedin');assert.equal(social.sent[0].media.length,1);
 assert.equal((await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0].posts[0].platform,'linkedin');
 c=(await (await call('/api/businesses/http-marketing/marketing')).json()).campaigns[0];
 assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/unpublish','POST',{expectedRevision:c.revision})).status,200);assert.equal((await call(path,'GET',undefined,false)).status,404);

});
