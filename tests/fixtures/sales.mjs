import assert from 'node:assert/strict';
import {createProjectKnowledge} from '../../server/project-knowledge.mjs';
import {createApi} from '../../server/api.mjs';
import {createStartingInputs} from '../../server/starting-inputs.mjs';
import {createSalesEmail} from '../../server/sales-email.mjs';
import {createSalesAutomation} from '../../server/sales-automation.mjs';
import {createSalesService} from '../../server/sales-service.mjs';
import {openSqliteDatabase} from '../../server/sqlite.mjs';
import * as engine from '../../server/engine.mjs';
import {brief} from './gtm.mjs';
export async function salesFixture({database=':memory:',owner='owner',configuration,emailClient,knowledge:enableKnowledge=false,now=Date.now}={}){
 const db=openSqliteDatabase(database),knowledge=enableKnowledge?createProjectKnowledge({db,now}):null,automation=configuration?createSalesAutomation({db,knowledge,configuration,now}):null,delivery=emailClient?createSalesEmail({db,client:emailClient,now}):null,sales=createSalesService({db,now,automation,delivery}),startingInputs=createStartingInputs({db});
 const api=createApi({db,knowledge,engine,sales,startingInputs,durations:[1,1,1,1]}),origin='https://sales.test',scope='/api/businesses/sales-project';
 const raw=(path,method='GET',body,ownerId=owner,headers={})=>api.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:body instanceof Uint8Array?body:JSON.stringify(body)})}),ownerId);
 const call=async(...args)=>{const r=await raw(...args);return {status:r.status,body:await r.json()};};
 const project=async()=>(await call('/api/workspace')).body.businesses[0];
 const created=await call('/api/businesses','POST',{record:{id:'sales-project',created:false,params:{...brief,startStep:5,planCount:1,website:'https://robots.example.com/'}}});assert.equal(created.status,201);
 const docs={};for(const kind of ['business-plan','gtm']){const p=await project();const r=await call(scope+'/starting-documents?'+new URLSearchParams({kind,filename:kind+'.txt',revision:p.revision}),'POST',new TextEncoder().encode('Owner supplied '+kind+' for a robotic inspection business.'));assert.equal(r.status,201,JSON.stringify(r.body));docs[kind]=r.body.document.id;}
 const p=await project();p.params.businessPlanId=docs['business-plan'];p.params.gtmDocumentId=docs.gtm;assert.equal((await call(scope,'PUT',{record:p,expectedRevision:p.revision})).status,200);assert.equal((await call(scope+'/starting-point','POST',{expectedRevision:(await project()).revision})).status,200);
 let snapshot;
 async function start(){const r=await call(scope+'/sales/start','POST',{expectedProjectRevision:(await project()).revision});assert.ok(r.status===200||r.status===201,JSON.stringify(r.body));snapshot=r.body;return snapshot;}
 async function action(path,body={}){const r=await call(scope+'/sales/workspaces/'+snapshot.workspace.id+'/'+path,'POST',{expectedRevision:snapshot.workspace.revision,...body});if(r.status===200)snapshot=r.body;return r;}
 return {db,api,sales,automation,delivery,scope,raw,call,project,start,action,get snapshot(){return snapshot;},close(){db.close();}};
}
