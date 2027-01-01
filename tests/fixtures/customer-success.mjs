import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {annualFixture} from './annual.mjs';
import {ONBOARDING_STEPS} from '../../server/annual-onboarding.mjs';
export async function customerSuccessFixture({database=':memory:',handover=true}={}){
 const f=await annualFixture({database});
 await f.commercial('quotes/'+f.quoteId+'/status',{status:'accepted'});
 await f.commercial('receipts',{quoteId:f.quoteId,amountCents:360000,receivedOn:'2026-12-06',reference:'Synthetic annual receipt',notes:'No actual transfer or customer.'});
 const onboarding=async(kind,body)=>{const r=await f.request(f.scope+'/'+f.path+'/onboarding'),s=await r.json();return f.save(f.path+'/'+kind,{...body,expectedSalesRevision:s.annualOffer.workspaceRevision});};
 if(handover){await onboarding('onboarding-save',{items:ONBOARDING_STEPS.map(s=>({id:s.id,status:'done',dueOn:'',evidence:'Synthetic reviewed checklist evidence, no actual delivery.'}))});await onboarding('onboarding-handover',{reviewed:true,handedOverOn:'2026-12-06'});}
 const read=async(owner)=>{const r=await f.request(f.scope+'/'+f.path+'/customer-success',undefined,owner);assert.equal(r.status,200,await r.clone().text());return r.json();};
 const write=async(kind,body={},extra={})=>{const s=await read();return f.request(f.scope+'/'+f.path+'/'+kind,{requestId:randomUUID(),expectedRevision:s.revision,expectedSalesRevision:s.annualOffer?.workspaceRevision,...body,...extra});};
 const save=async(...args)=>{const r=await write(...args);assert.equal(r.status,201,await r.clone().text());return r.json();};
 const work=async(query='',owner)=>{const r=await f.request('/my-work?kind=customer_success'+query,undefined,owner);assert.equal(r.status,200,await r.clone().text());return r.json();};
 return {...f,successRead:read,successWrite:write,successSave:save,successWork:work,onboarding};
}
export const successReview=(changes={})=>({reviewedOn:'2026-12-06',health:'healthy',outcome:'Synthetic observed reduction in review time on customer test cases.',evidence:'Synthetic owner-reviewed customer feedback and measurements.',nextAction:'Review the same synthetic measurement set at the next check-in.',nextReviewOn:'2026-12-10',reviewed:true,...changes});
