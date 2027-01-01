import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {getDocumentProxy,extractText} from 'unpdf';
import {salesFixture} from './fixtures/sales.mjs';
import {forgeBlueprint} from './fixtures/forge.mjs';
import {createForgeService} from '../server/forge-service.mjs';
import {createApi} from '../server/api.mjs';
import * as engine from '../server/engine.mjs';

async function fixture(){
 let time=Date.UTC(2026,11,1,12);const now=()=>time,f=await salesFixture({now});await f.start();await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.params.forgePolicyVersion',1)").run();
 const forge=createForgeService({db:f.db,now}),api=createApi({db:f.db,engine,forge,sales:f.sales,now});
 const raw=(path='',body,owner='owner')=>api.fetch(new Request('https://pilot.test/api/businesses/sales-project/forge'+(path?'/'+path:''),{method:body?'POST':'GET',headers:{Origin:'https://pilot.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),owner,'trusted-user');
 const read=async(path='',owner='owner')=>{const r=await raw(path,undefined,owner);assert.equal(r.status,200,await r.clone().text());return r.json();};
 const save=async(path,body={})=>{const r=await raw(path,{requestId:randomUUID(),expectedRevision:(await read()).revision,...body});assert.equal(r.status,201,await r.clone().text());return r.json();};
 const blueprint=forgeBlueprint();blueprint.modelEvidence.artifactRef='PRIVATE-ARTIFACT-REFERENCE';blueprint.modelEvidence.rightsEvidence='PRIVATE-MODEL-RIGHTS-RECORD';await save('blueprint',{data:blueprint});
 const partner=await save('partners',{name:'PRIVATE-PARTNER-NAME',company:'PRIVATE-PARTNER-COMPANY',email:'private-partner@example.test'});
 const create=async(company='Čačak synthetic buyer')=>(await save('pilots',{buyerCompany:company,buyerName:'Synthetic contact',buyerEmail:'buyer@example.test',candidateId:1,partnerId:partner.id,startOn:'2026-12-01',criteriaAgreed:true,agreementReference:'Synthetic pre-agreed criteria reference.'})).pilotId;
 return {...f,raw,read,save,create,act:(id,action,b={})=>save('pilots/'+id+'/'+action,b),advance:days=>time+=days*86400000};
}
async function pdfText(response){const bytes=new Uint8Array(await response.arrayBuffer()),pdf=await getDocumentProxy(bytes.slice(),{isEvalSupported:false,useWorkerFetch:false});try{return {bytes,text:(await extractText(pdf,{mergePages:true})).text.replace(/\s+/g,' '),pages:pdf.numPages};}finally{await pdf.loadingTask.destroy();}}

test('a draft dossier preserves the frozen agreement, honest missing outcomes and the original blueprint after later edits',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),path='pilots/'+id;
 const newer=forgeBlueprint();newer.venture.paidPilot.grossPriceEur=2000;newer.venture.paidPilot.criteria[0].target='A different target agreed only for future pilots.';await f.save('blueprint',{data:newer});
 const before=(await f.db.prepare('SELECT total_changes() AS n').first()).n,s=await f.read(path+'/dossier');assert.equal((await f.db.prepare('SELECT total_changes() AS n').first()).n,before);
 assert.equal(s.blueprint.version,1);assert.equal(s.pilot.data.grossCents,100001);assert.equal(s.timeline.total,1);assert.equal(s.timeline.items[0].kind,'pilot_created');assert.equal(s.timeline.items[0].actorId,'trusted-user');
 assert.match(JSON.stringify(s.report),/No completed assessment/);assert.ok(s.report.sections[1].table.rows.every(row=>row.length===4));assert.equal(s.report.sections[3].table.rows[0][1],'Not assessed');assert.doesNotMatch(JSON.stringify(s.report),/PRIVATE-ARTIFACT|PRIVATE-MODEL-RIGHTS|PRIVATE-PARTNER|private-partner@/);
 const response=await f.raw(path+'/pdf?revision='+s.revision);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/pdf');assert.match(response.headers.get('content-disposition'),/attachment; filename="FORGE-pilot-/);assert.match(response.headers.get('cache-control'),/no-store/);
 const pdf=await pdfText(response);assert.equal(Buffer.from(pdf.bytes.subarray(0,5)).toString(),'%PDF-');assert.ok(pdf.pages>=8);assert.match(pdf.text,/PAID PILOT/);assert.match(pdf.text,/Čačak synthetic buyer/);assert.match(pdf.text,/Not assessed/);assert.match(pdf.text,/OWNER-RECORDED EVIDENCE/);assert.doesNotMatch(pdf.text,/DETAILED BUSINESS ANALYSIS|PROJECT PITCH|PRIVATE-ARTIFACT|PRIVATE-PARTNER/);
});

test('recorded claim, assessment and refund history remains ordered and replay-safe; PDF excludes internal references',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),path='pilots/'+id;
 const offerBody={requestId:randomUUID(),expectedRevision:(await f.read()).revision};assert.equal((await f.raw(path+'/offer',offerBody)).status,201);assert.equal((await f.raw(path+'/offer',offerBody)).status,200);
 await f.act(id,'payment',{reference:'PRIVATE-BANK-RECEIPT'});await f.act(id,'start',{startedOn:'2026-12-01'});f.advance(3);await f.act(id,'claim',{reference:'PRIVATE-CLAIM-REFERENCE',notes:'Synthetic buyer disputes the held-out evaluation case set.'});
 await f.act(id,'assess',{results:[{met:false,evidence:'Synthetic review: measured value missed the agreed target.'},{met:true,evidence:'Synthetic review: the second criterion was met.'}]});await f.act(id,'refund',{reference:'PRIVATE-REFUND-REFERENCE'});
 const s=await f.read(path+'/dossier');assert.equal(s.timeline.total,7);assert.deepEqual(s.timeline.items.slice(0,3).map(e=>e.kind),['refund','assess','claim']);assert.equal(s.pilot.status,'refunded');assert.equal(s.report.sections[3].table.rows[0][1],'Not met (owner recorded)');
 const exported=await f.raw(path+'/export?revision='+s.revision);assert.equal(exported.status,200);const full=await exported.json();assert.equal(full.timeline.items.length,7);assert.equal(full.timeline.nextOffset,null);assert.equal(full.pilot.data.payment.reference,'PRIVATE-BANK-RECEIPT');assert.equal(full.pilot.data.modelEvidence.artifactRef,'PRIVATE-ARTIFACT-REFERENCE');
 const pdf=await pdfText(await f.raw(path+'/pdf?revision='+s.revision));assert.match(pdf.text,/Not met \(owner recorded\)/);assert.match(pdf.text,/1,000.01/);assert.doesNotMatch(pdf.text,/PRIVATE-BANK|PRIVATE-REFUND|PRIVATE-CLAIM|PRIVATE-PARTNER|PRIVATE-MODEL|An unresolved guarantee claim is recorded/);assert.match(pdf.text,/not bank-verified/);assert.match(pdf.text,/Annual conversion is unavailable/);
});

test('dossiers, PDF and JSON are owner/project scoped and remain read-only on archives',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create();for(const format of ['dossier','pdf','export']){assert.equal((await f.raw('pilots/'+id+'/'+format,undefined,'other-company')).status,404);assert.equal((await f.raw('pilots/'+randomUUID()+'/'+format)).status,404);}
 await f.db.prepare("UPDATE businesses SET record_json=json_set(record_json,'$.archivedAt',42)").run();assert.equal((await f.read('pilots/'+id+'/dossier')).project.archived,true);assert.equal((await f.raw('pilots/'+id+'/pdf')).status,200);assert.equal((await f.raw('pilots/'+id+'/export')).status,200);
});

test('history paging and downloads bind to the displayed revision and reject a changed ledger',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),path='pilots/'+id;
 for(let i=0;i<52;i++)await f.db.prepare('INSERT INTO forge_events(owner_id,business_id,request_id,payload_hash,kind,pilot_id,result_json,snapshot_json,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind('owner','sales-project',randomUUID(),'synthetic','fixture_event',id,'{}',JSON.stringify({status:'draft',note:'Synthetic event '+i}),'trusted-user',1).run();
 const a=await f.read(path+'/dossier'),b=await f.read(path+'/dossier?offset='+a.timeline.nextOffset+'&revision='+a.revision);assert.equal(a.timeline.total,53);assert.equal(a.timeline.items.length,50);assert.equal(b.timeline.items.length,3);assert.equal(b.timeline.nextOffset,null);assert.equal(new Set([...a.timeline.items,...b.timeline.items].map(e=>e.id)).size,53);
 for(const q of ['?offset=50','?offset=-1','?offset=1&revision=bad','?offset=0&offset=1','?actorId=forged'])assert.equal((await f.raw(path+'/dossier'+q)).status,400,q);
 await f.save('blueprint',{data:forgeBlueprint()});for(const format of ['dossier?offset=50&','pdf?','export?'])assert.equal((await f.raw(path+'/'+format+'revision='+a.revision)).status,409,format);
});

test('unsupported PDF characters produce an actionable error while the original JSON stays intact',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create('Synthetic buyer 🦾');const response=await f.raw('pilots/'+id+'/pdf');assert.equal(response.status,422);assert.match(JSON.stringify(await response.json()),/internal JSON/);const exported=await f.read('pilots/'+id+'/export');assert.equal(exported.pilot.data.buyerCompany,'Synthetic buyer 🦾');
});

test('a successful closed pilot reports an annual draft without implying subscription activation or payment',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create();await f.act(id,'offer');await f.act(id,'payment',{reference:'PRIVATE-BANK-RECEIPT'});await f.act(id,'start',{startedOn:'2026-12-01'});f.advance(3);await f.act(id,'assess',{results:forgeBlueprint().venture.paidPilot.criteria.map(()=>({met:true,evidence:'Synthetic held-out measurements met the pre-agreed target.'}))});f.advance(2);await f.act(id,'close');await f.act(id,'annual',{tierId:'growth'});
 const s=await f.read('pilots/'+id+'/dossier');assert.equal(s.pilot.status,'closed');assert.match(s.report.sections[5].body,/separate annual offer draft/);assert.match(s.report.sections[5].body,/does not establish acceptance, activation or annual payment/);assert.equal(s.report.sections[5].table.rows.length,3);assert.ok(s.report.sections[3].table.rows.every(row=>row[1]==='Met (owner recorded)'));
});

test('a concurrent ledger write cannot produce a dossier mixing an old pilot with new history',async t=>{
 const f=await fixture();t.after(()=>f.close());const id=await f.create(),prepare=f.db.prepare.bind(f.db);let reads=0;
 f.db.prepare=sql=>sql==='SELECT revision FROM forge_projects WHERE owner_id=? AND business_id=?'?{bind(...args){const statement=prepare(sql).bind(...args);return {async first(){if(++reads===2)await prepare("UPDATE forge_projects SET revision=revision+1 WHERE owner_id='owner' AND business_id='sales-project'").run();return statement.first();}};}}:prepare(sql);
 const response=await f.raw('pilots/'+id+'/dossier');assert.equal(response.status,409);assert.match(JSON.stringify(await response.json()),/consistent snapshot/);f.db.prepare=prepare;
});
