import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/local.mjs';
import {createRuntimeEngine} from '../server/live-runtime.mjs';
import {createLiveGtm} from '../server/live-gtm.mjs';
import * as simulation from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {marketingMock,postizMock} from './fixtures/marketing.mjs';
test('anonymous customers can access only published sites while the workspace, previews and lead list stay authenticated',async t=>{
 let runtime;const engine={generateStage:(...args)=>runtime.generateStage(...args),capabilities:()=>runtime.capabilities(),enrichBusiness:(...args)=>runtime.enrichBusiness(...args),validateStart:(...args)=>runtime.validateStart(...args),isBackgroundStage:stage=>runtime.isBackgroundStage(stage),cancel:(...args)=>runtime.cancel(...args),close:()=>runtime.close()};
 const running=await startServer({port:0,database:':memory:',runtimeEnv:{BUSINESS_ENGINE_PROXY_TOKEN:'a'.repeat(64)},backgroundInterval:100000,stageEngine:engine,marketingClient:postizMock(),authorize:request=>request.headers.get('Authorization')==='test-authorized'?'owner':new Response('Sign in',{status:401}),durations:[1,1,1,1]});t.after(()=>running.close());
 const agents=simulation.agentDefinitions.filter(a=>brief.agentIds.includes(a.id));runtime=createRuntimeEngine({db:running.db,simulation,env:{BUSINESS_ENGINE_PMF_PROVIDER:'openai'},client:marketingMock(),livePmf:{run:async()=>pmfOutput()},liveGtm:createLiveGtm({client:mockGtmClient(),agents,config:{provider:'openai',model:'test-model'}}),documentVersion:0});
 const call=(path,method='GET',body,authorized=true)=>fetch(running.url+path,{method,headers:{Origin:running.url,'Content-Type':'application/json',...(authorized?{Authorization:'test-authorized'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await call('/api/businesses','POST',{record:{id:'http-marketing',created:true,params:brief}})).status,201);
 for(const stage of [1,2,3]){assert.equal((await call('/api/businesses/http-marketing/stages/'+stage+'/start','POST',{})).status,200);await running.api.processDue();}
 let snapshot=await (await call('/api/businesses/http-marketing/marketing')).json(),c=snapshot.campaigns[0];assert.ok(c);
 assert.equal((await call(c.previewUrl,'GET',undefined,false)).status,401);
 assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/publish','POST',{expectedRevision:c.revision})).status,200);snapshot=await (await call('/api/businesses/http-marketing/marketing')).json();c=snapshot.campaigns[0];
 const path=new URL(c.publicUrl).pathname,site=await call(path,'GET',undefined,false);assert.equal(site.status,200);assert.match(await site.text(),/Robot Pilot/);assert.match(site.headers.get('Content-Security-Policy'),/script|default-src 'none'/);
 for(const privatePath of ['/','/api/config','/api/workspace',c.previewUrl,'/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/leads'])assert.equal((await call(privatePath,'GET',undefined,false)).status,401,privatePath);
 const lead=await fetch(running.url+path+'lead',{method:'POST',headers:{Origin:running.url,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:'HTTP buyer',email:'buyer@example.org',message:'Please discuss this pilot.',consent:'yes'})});assert.equal(lead.status,200);
 assert.equal((await (await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/leads')).json()).leads.length,1);
 const post=extra=>fetch(running.url+path+'lead',{method:'POST',headers:{Origin:running.url,'Content-Type':'application/x-www-form-urlencoded',...extra},body:new URLSearchParams({name:'Rate test',email:'rate-test@example.org',message:'Local test only',consent:'yes'})});
 for(let n=0;n<4;n++)assert.equal((await post({'X-Forwarded-For':'198.51.100.'+n,'X-BusinessEngine-Client-IP':'198.51.100.'+n})).status,200);
 assert.equal((await post({'X-Forwarded-For':'198.51.100.100'})).status,429,'Untrusted forwarding cannot bypass the socket-address limit');
 assert.equal((await post({'X-BusinessEngine-Client-IP':'198.51.100.101','X-BusinessEngine-Proxy-Token':'a'.repeat(64)})).status,200,'An authenticated proxy preserves an independent visitor limit');
 assert.equal((await call('/api/businesses/http-marketing/marketing/campaigns/'+c.id+'/unpublish','POST',{expectedRevision:c.revision})).status,200);assert.equal((await call(path,'GET',undefined,false)).status,404);

});
