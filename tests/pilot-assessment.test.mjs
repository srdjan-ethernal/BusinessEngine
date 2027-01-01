import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {salesFixture} from './fixtures/sales.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {createForgeService} from '../server/forge-service.mjs';
import {createMyWork} from '../server/my-work.mjs';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as engine from '../server/engine.mjs';

async function fixture(database=':memory:'){
 let time=Date.UTC(2026,11,1,12);const now=()=>time,f=await salesFixture({now,database});await f.start();await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();
 const forge=createForgeService({db:f.db,now}),api=createApi({db:f.db,engine,forge,sales:f.sales,myWork:createMyWork({db:f.db,now}),now});
 const raw=(path='',body,owner='owner',actor='trusted-user')=>api.fetch(new Request('https://assessment.test/api/businesses/sales-project/forge'+(path?'/'+path:''),{method:body?'POST':'GET',headers:{Origin:'https://assessment.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,actor);
 const read=async(path='')=>{const r=await raw(path);assert.equal(r.status,200,await r.clone().text());return r.json();};
 const attempt=async(path,body={})=>raw(path,{requestId:randomUUID(),expectedRevision:(await read()).revision,...body});
 const save=async(path,body={})=>{const r=await attempt(path,body);assert.equal(r.status,201,await r.clone().text());return r.json();};
 await save('blueprint',{data:forgeBlueprint()});const p=await save('pilots',{buyerCompany:'Synthetic buyer',buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:'',startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic pre-agreed scope and success criteria.'}),path='pilots/'+p.pilotId;
 await save(path+'/offer');await save(path+'/payment',{reference:'Synthetic full receipt reference'});await save(path+'/start',{startedOn:'2026-12-01'});
 const work=async()=>{const r=await api.fetch(new Request('https://assessment.test/api/my-work?period=all'),'owner','trusted-user');return r.json();};
 return {...f,now,path,api,raw,read,attempt,save,work,advance:days=>time+=days*86400000};
}
const complete=()=>forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic measured evidence against the pre-agreed test case set.'}));

test('partial assessment drafts persist before delivery ends without changing outcomes, guarantees, receipts or reports',async t=>{
 const f=await fixture();t.after(()=>f.close());const before=await f.read(f.path+'/assessment'),body={requestId:randomUUID(),expectedRevision:before.revision,results:[{met:null,evidence:'PRIVATE unfinished measurement note'},{met:false,evidence:''}]};
 assert.equal((await f.raw(f.path+'/assessment-draft',body)).status,201);assert.equal((await f.raw(f.path+'/assessment-draft',body)).status,200);
 const s=await f.read(f.path+'/assessment'),dossier=await f.read(f.path+'/dossier');assert.equal(s.draft.version,1);assert.equal(s.draft.actorId,'trusted-user');assert.equal(s.draft.results[0].met,null);assert.equal(s.canSave,true);assert.equal(s.canFinalize,false);assert.equal(s.pilot.status,'active');assert.equal(dossier.pilot.data.assessment,undefined);assert.equal(dossier.pilot.commission.eligible,false);assert.equal(dossier.pilot.data.refund,undefined);assert.equal(dossier.timeline.items.filter(e=>e.kind==='assessment-draft').length,1);
 assert.match(JSON.stringify(dossier.report),/No completed assessment/);assert.doesNotMatch(JSON.stringify(dossier.report),/PRIVATE unfinished/);assert.match((await f.work()).items.find(i=>i.kind==='pilot_delivery').detail,/draft saved; not finalized/);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM sales_receipts').first()).n,1);assert.equal((await f.attempt(f.path+'/assess',{results:complete(),draftVersion:1,reviewed:true})).status,409);
 const changes=(await f.db.prepare('SELECT total_changes() n').first()).n;await f.read(f.path+'/assessment');assert.equal((await f.db.prepare('SELECT total_changes() n').first()).n,changes);
});

test('finalization requires complete evidence, the displayed draft version, review and the agreed delivery end',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.save(f.path+'/assessment-draft',{results:complete()});f.advance(2);
 for(const body of [{results:complete(),draftVersion:1,reviewed:false},{results:complete(),draftVersion:0,reviewed:true},{results:[{met:null,evidence:'Synthetic evidence'},{met:true,evidence:'Synthetic evidence'}],draftVersion:1,reviewed:true}])assert.ok((await f.attempt(f.path+'/assess',body)).status>=400);
 await f.save(f.path+'/assess',{results:complete(),draftVersion:1,reviewed:true});const s=await f.read(f.path+'/assessment');assert.equal(s.draft,null);assert.equal(s.pilot.status,'passed');assert.equal(s.previousAssessment.results.length,2);assert.equal(s.canSave,false);assert.equal((await f.attempt(f.path+'/assessment-draft',{results:complete()})).status,409);
 const d=await f.read(f.path+'/dossier');assert.equal(d.pilot.data.assessmentDraftVersion,1);assert.equal(d.pilot.data.assessmentDraft,undefined);assert.equal(d.timeline.items[0].kind,'assess');assert.equal(d.timeline.items[1].kind,'assessment-draft');
});

test('stale and concurrent draft writers cannot overwrite saved work; discard preserves history and monotonic versions',async t=>{
 const f=await fixture();t.after(()=>f.close());const revision=(await f.read()).revision,bodies=[1,2].map(i=>({requestId:randomUUID(),expectedRevision:revision,results:complete().map(r=>({...r,evidence:r.evidence+' Writer '+i}))})),responses=await Promise.all(bodies.map(b=>f.raw(f.path+'/assessment-draft',b)));assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
 const winner=bodies[responses.findIndex(r=>r.status===201)];assert.equal((await f.raw(f.path+'/assessment-draft',{...winner,results:complete()})).status,409);assert.equal((await f.raw(f.path+'/assessment-draft',winner,'owner','forged-other-actor')).status,409);
 await f.save(f.path+'/assessment-draft-discard');assert.equal((await f.read(f.path+'/assessment')).draft,null);await f.save(f.path+'/assessment-draft',{results:complete()});assert.equal((await f.read(f.path+'/assessment')).draft.version,2);
 const events=(await f.read(f.path+'/dossier')).timeline.items;assert.equal(events.filter(e=>e.kind==='assessment-draft').length,2);assert.equal(events.filter(e=>e.kind==='assessment-draft-discard').length,1);assert.equal(events.at(-1).kind,'pilot_created');
});

test('a new guarantee claim requires explicit context review before finalizing an earlier saved draft',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.save(f.path+'/assessment-draft',{results:complete()});f.advance(2);await f.save(f.path+'/claim',{reference:'Synthetic new guarantee claim',notes:'The buyer disputes whether the held-out test set matched the agreed scope.'});
 let s=await f.read(f.path+'/assessment');assert.equal(s.draftContextChanged,true);assert.equal(s.pilot.status,'claim_open');assert.ok(s.claim);assert.equal((await f.attempt(f.path+'/assess',{results:complete(),draftVersion:1,reviewed:true})).status,409);
 await f.save(f.path+'/assessment-draft',{results:complete()});s=await f.read(f.path+'/assessment');assert.equal(s.draft.version,2);assert.equal(s.draftContextChanged,true,'Saving entries alone must not dismiss the changed-claim warning');assert.equal((await f.attempt(f.path+'/assess',{results:complete(),draftVersion:2,reviewed:true})).status,409);
 await f.save(f.path+'/assess',{results:complete(),draftVersion:2,reviewed:true,contextReviewed:true});s=await f.read(f.path+'/assessment');assert.equal(s.pilot.status,'passed');assert.equal(s.claim,null);assert.equal(s.draft,null);assert.equal((await f.read(f.path+'/dossier')).pilot.data.resolvedClaims.length,1);
});

test('draft validation, company boundaries and archive fencing protect the ledger while allowing read-only review',async t=>{
 const f=await fixture();t.after(()=>f.close());for(const results of [[],[{met:'yes',evidence:''},{met:null,evidence:''}],[{met:null,evidence:'x'.repeat(1501)},{met:null,evidence:''}],[{met:true,evidence:'Synthetic note',actorId:'forged'},{met:null,evidence:''}]])assert.equal((await f.attempt(f.path+'/assessment-draft',{results})).status,400);
 assert.equal((await f.attempt(f.path+'/assessment-draft',{results:complete(),actorId:'forged'})).status,400);assert.equal((await f.raw(f.path+'/assessment',undefined,'other-company')).status,404);assert.equal((await f.raw('pilots/'+randomUUID()+'/assessment')).status,404);
 await f.save(f.path+'/assessment-draft',{results:complete()});await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();const s=await f.read(f.path+'/assessment');assert.equal(s.canSave,false);assert.equal(s.canFinalize,false);assert.equal(s.draft.version,1);assert.equal((await f.attempt(f.path+'/assessment-draft-discard')).status,409);assert.equal((await f.attempt(f.path+'/assessment-draft',{results:complete()})).status,409);
});

test('saved partial drafts survive closing and reopening SQLite',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'forge-assessment-')),filename=join(folder,'ledger.sqlite'),f=await fixture(filename);let db;
 t.after(async()=>{db?.close();await rm(filename,{force:true});await rmdir(folder);});await f.save(f.path+'/assessment-draft',{results:[{met:null,evidence:'A persisted unfinished measurement.'},{met:null,evidence:''}]});const before=await f.read(f.path+'/assessment');f.close();db=openSqliteDatabase(filename);
 const api=createApi({db,engine,forge:createForgeService({db,now:f.now}),now:f.now}),response=await api.fetch(new Request('https://assessment.test/api/businesses/sales-project/forge/'+f.path+'/assessment'),'owner','trusted-user');assert.equal(response.status,200);assert.deepEqual(await response.json(),before);
});
