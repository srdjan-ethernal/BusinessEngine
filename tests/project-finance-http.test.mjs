import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startHetznerServer} from '../server/hetzner.mjs';
import * as simulation from '../server/engine.mjs';
import {financialModel} from './fixtures/finance.mjs';

test('authenticated finance journey retains exact thesis/candidate context and blocks anonymous, CSRF and stale-scope requests',async t=>{
 const password='synthetic-finance-http-password',server=await startHetznerServer({env:{BUSINESS_ENGINE_INITIAL_PASSWORD:password},port:0,database:':memory:',stageEngine:simulation});t.after(()=>server.close());let cookie='',scope='';
 const call=async(path,method='GET',body,headers={})=>{const r=await fetch(server.url+path,{method,redirect:'manual',headers:{Origin:server.url,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(scope?{'X-BusinessEngine-Scope':scope}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,headers:r.headers,data:await r.json()};};
 const base='/api/businesses/finance-http';assert.equal((await call(base+'/finance')).status,401);
 const login=await call('/api/auth/login','POST',{email:'srdjan@ethernal.tech',password});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];const me=(await call('/api/auth/me')).data;scope=me.company.id+'/'+me.user.id;
 assert.equal((await call('/api/config')).data.capabilities.finance.enabled,true);
 assert.equal((await call('/api/businesses','POST',{record:{id:'finance-http',created:true,params:{name:'Synthetic Robot finance',industry:'Robotics',region:'Europe',capital:10000,roi:18,advantages:'Engineering team',planCount:1,agentIds:['finance']}}})).status,201);
 const thesisData={problem:'Inspection projects have uncertain economics.',customer:'European manufacturing SMEs.',offer:'A supervised industrial pilot.',market:'Europe, initially founder contacts.',pricing:'Unverified per-pilot assumptions.',assumptions:'No verified demand or customer payments.'};
 const thesis=await call(base+'/knowledge/theses','POST',{requestId:randomUUID(),expectedRevision:0,data:thesisData,changeReason:'Capture initial synthetic business assumptions.'});assert.equal(thesis.status,201);
 await server.db.prepare("INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES(?, 'finance-http',1,'gemini','2026-12-20T12:00:00Z',?,'[1]')").bind(me.company.id,JSON.stringify([{id:1,name:'Original candidate',plan:{financials:{price:100,variableCostPerUnit:40,monthlyFixedCosts:200,expectedMonthlyUnits:10,initialInvestment:500}}}])).run();
 const context=(await call(base+'/finance')).data.context;assert.equal(context.candidates[0].financials.price,100);assert.equal(context.theses[0].id,thesis.data.id);
 const data=financialModel();data.thesisId=thesis.data.id;data.candidateId=1;
 const preview=await call(base+'/finance/preview','POST',{data});assert.equal(preview.status,200);assert.equal((await server.db.prepare('SELECT COUNT(*) n FROM project_finance_versions').first()).n,0);
 const save={requestId:randomUUID(),expectedRevision:0,data,changeReason:'Review the synthetic cash assumptions.'};assert.equal((await call(base+'/finance/versions','POST',save,{Origin:'https://foreign.test'})).status,403);
 assert.equal((await call(base+'/finance/versions','POST',save,{'X-BusinessEngine-Scope':'foreign/user'})).status,409);
 assert.equal((await call(base+'/finance/versions','POST',save)).status,201);
 await call(base+'/knowledge/theses','POST',{requestId:randomUUID(),expectedRevision:1,data:{...thesisData,pricing:'A later changed pricing assumption.'},changeReason:'Update synthetic context without changing old finance.'});
 await server.db.prepare("UPDATE stage_outputs SET ideas_json='[]' WHERE business_id='finance-http'").run();
 const retained=(await call(base+'/finance/export?version=1')).data;assert.equal(retained.actorId,me.user.id);assert.deepEqual(retained.result,preview.data.result);assert.equal(retained.capturedContext.thesis.data.pricing,thesisData.pricing);assert.equal(retained.capturedContext.candidate.name,'Original candidate');
 assert.match(retained.notice,/No raw provider logs/);assert.doesNotMatch(JSON.stringify(retained),/password_hash|secret_cipher|recipientEmail/);
 assert.equal((await call(base+'/finance/export','GET',undefined,{'X-BusinessEngine-Scope':'foreign/user'})).status,409);
 for(const asset of ['project-finance.js','project-finance.css']){assert.equal((await fetch(server.url+'/'+asset,{headers:{Cookie:cookie},redirect:'manual'})).status,200);assert.equal((await fetch(server.url+'/demo/'+asset)).status,200);}
 assert.equal((await fetch(server.url+'/demo/api/businesses/finance-http/finance')).status,404);
});
