import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {customerSuccessFixture} from './customer-success.mjs';
export const renewalProposal=(changes={})=>({tierId:'growth',startsOn:'2027-12-06',endsOn:'2028-12-05',reviewed:true,...changes});
export async function renewalFixture({database=':memory:',withTerm=true}={}){
 const f=await customerSuccessFixture({database});
 if(withTerm)await f.save(f.path+'/term-save',{startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-11-05',agreementReference:'Synthetic original annual agreement, no real customer.',reviewed:true,expectedSalesRevision:(await f.snapshot()).pilots[0].annualOffer.workspaceRevision});
 const read=async()=>{const r=await f.request(f.scope+'/'+f.path+'/renewal-offers');assert.equal(r.status,200,await r.clone().text());return r.json();};
 const write=async(body=renewalProposal(),extra={})=>{const s=await read();return f.request(f.scope+'/'+f.path+'/renewal-offer',{requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.sourceAnnualOffer.workspaceRevision,expectedTermVersion:s.term?.version,...body,...extra});};
 const save=async(...args)=>{const r=await write(...args);assert.equal(r.status,201,await r.clone().text());return r.json();};
 const commercial=async(path,body,workspaceId)=>{workspaceId||=(await read()).offers.at(-1).workspaceId;const s=await f.db.prepare('SELECT revision FROM sales_workspaces WHERE id=?').bind(workspaceId).first();const r=await f.request('/businesses/sales-project/sales/workspaces/'+workspaceId+'/'+path,{expectedRevision:s.revision,...body});assert.equal(r.status,200,await r.clone().text());return r.json();};
 const work=async(owner)=>{const r=await f.request('/my-work?kind=renewal_commercial',undefined,owner);assert.equal(r.status,200);return r.json();};
 return {...f,renewalsRead:read,renewalsWrite:write,renewalsSave:save,renewalCommercial:commercial,renewalWork:work};
}
