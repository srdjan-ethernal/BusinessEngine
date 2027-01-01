import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {salesFixture} from './sales.mjs';
import {forgeBlueprint} from './forge.mjs';
import {createForgeService} from '../../server/forge-service.mjs';
import {createMyWork} from '../../server/my-work.mjs';
import {createApi} from '../../server/api.mjs';
import * as engine from '../../server/engine.mjs';

export async function annualFixture({database=':memory:'}={}){
 let time=Date.UTC(2026,11,1,12);const now=()=>time,f=await salesFixture({now,database});await f.start();await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();
 const api=createApi({db:f.db,engine,forge:createForgeService({db:f.db,now}),sales:f.sales,myWork:createMyWork({db:f.db,now}),now});
 const request=(path,body,owner='owner')=>api.fetch(new Request('https://annual.test/api'+path,{method:body?'POST':'GET',headers:{Origin:'https://annual.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,'trusted-user');
 const scope='/businesses/sales-project/forge',snapshot=async()=>{const r=await request(scope);assert.equal(r.status,200);return r.json();};
 const save=async(path,body={})=>{const r=await request(scope+'/'+path,{requestId:randomUUID(),expectedRevision:(await snapshot()).revision,...body});assert.equal(r.status,201,await r.clone().text());return r.json();};
 await save('blueprint',{data:forgeBlueprint()});const p=await save('pilots',{buyerCompany:'Synthetic annual buyer',buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:'',startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic pre-agreed scope and criteria, no actual contract.'}),pilotId=p.pilotId,path='pilots/'+pilotId;
 await save(path+'/offer');await save(path+'/payment',{reference:'Synthetic pilot receipt, excluded from annual totals'});await save(path+'/start',{startedOn:'2026-12-01'});time+=3*86400000;await save(path+'/assess',{results:forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic measured evidence against the pre-agreed test set.'}))});time+=2*86400000;await save(path+'/close');await save(path+'/annual',{tierId:'growth'});
 const s=await snapshot(),quoteId=s.pilots[0].data.annualQuoteId,workspaceId=s.pilots[0].annualOffer.workspaceId;
 const commercial=async(path,body)=>{const w=await f.db.prepare('SELECT revision FROM sales_workspaces WHERE id=?').bind(workspaceId).first(),r=await request('/businesses/sales-project/sales/workspaces/'+workspaceId+'/'+path,{expectedRevision:w.revision,...body});assert.equal(r.status,200,await r.clone().text());return r.json();};
 const work=async(owner='owner')=>{const r=await request('/my-work?kind=annual_payment',undefined,owner);assert.equal(r.status,200);return r.json();};
 const dossier=async()=>{const r=await request(scope+'/'+path+'/dossier');assert.equal(r.status,200);return r.json();};
 return {...f,api,request,scope,snapshot,save,pilotId,path,quoteId,workspaceId,commercial,work,dossier,now,advance:days=>time+=days*86400000};
}
