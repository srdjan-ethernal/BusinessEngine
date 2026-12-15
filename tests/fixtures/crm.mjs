import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApi} from '../../server/api.mjs';
import {createCrmService} from '../../server/crm-service.mjs';
import {openSqliteDatabase} from '../../server/sqlite.mjs';
import * as engine from '../../server/engine.mjs';
export function fixture(options={}){
 const {database=':memory:',...serviceOptions}=options;const db=openSqliteDatabase(database),crm=createCrmService({db,key:Buffer.alloc(32,3),...serviceOptions}),api=createApi({db,engine,crm});
 const call=async(path='',method='GET',body,actor='alice',owner='owner')=>{const res=await api.fetch(new Request('https://crm.test/api'+path,{method,headers:{Origin:'https://crm.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,actor);return {status:res.status,body:await res.json()};};
 const scope='/businesses/crm-project/crm',read=async(actor='alice',owner='owner')=>(await call(scope,'GET',undefined,actor,owner)).body;
 const save=async(path,body,actor='alice')=>call(scope+'/'+path,'POST',{requestId:randomUUID(),expectedRevision:(await read(actor)).revision,...body},actor);
 const seed=async(owner='owner')=>{const res=await call('/businesses','POST',{record:{id:'crm-project',created:true,params:{name:'CRM robot pilot',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Test team',planCount:1,agentIds:['finance']}}},'alice',owner);assert.equal(res.status,201,JSON.stringify(res.body));};
 const add=async(kind,data,extra={},actor='alice')=>{const res=await save('records',{kind,data,...extra},actor);assert.equal(res.status,201,JSON.stringify(res.body));return res.body.result.id;};
 return {db,crm,api,call,scope,read,save,seed,add};
}
