import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import {createComparativePilots} from '../server/comparative-pilots.mjs';
import {PILOT_CRITERIA} from '../server/pilot-protocol.mjs';
import * as simulation from '../server/engine.mjs';
const output='A scoped customer-discovery and supervised inspection pilot. Public research is not proof of demand. Financial values require explicit assumptions and customer testing. <script>untrusted output is text</script>';
function fixture(path=':memory:'){
 const db=openSqliteDatabase(path);let generated=0;const api=createApi({db,engine:{...simulation,generateStage(){generated++;throw Error('Pilot reads cannot generate');}},pilots:createComparativePilots({db})});
 async function call(path='',method='GET',body,owner='owner',actor='reviewer-one') {const r=await api.fetch(new Request('https://pilot.test/api/businesses'+path,{method,headers:{Origin:'https://pilot.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,actor);return {response:r,status:r.status,data:r.headers.get('content-type')?.includes('application/json')?await r.json():await r.text()};}
 const project=async()=>{const r=await api.fetch(new Request('https://pilot.test/api/workspace'),'owner');return (await r.json()).businesses.find(b=>b.id==='pilot-project');};
 const scoped=(path='',...args)=>call('/pilot-project/pilots'+path,...args);
 async function seed(owner='owner'){assert.equal((await call('','POST',{record:{id:'pilot-project',created:true,params:{name:'Private project',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineering team',planCount:1}}},owner)).status,201);}
 const snapshot=async id=>(await scoped('/'+id+'?mode=operator')).data;
 const create=async()=>{const r=await scoped('','POST',{requestId:randomUUID(),name:'Controlled comparison'});assert.equal(r.status,201,JSON.stringify(r.data));return r.data.pilot.id;};
 const change=async(id,path,body,actor)=>{const s=await snapshot(id),r=await scoped('/'+id+'/'+path,'POST',{requestId:randomUUID(),expectedRevision:s.pilot.revision,...body},'owner',actor);return r;};
 async function prepare(id){let s=await snapshot(id);for(const c of s.cases)assert.equal((await change(id,'cases/'+c.id+'/versions',{brief:c.brief,sharingAllowed:true})).status,201);const tools=[];for(const name of ['Alpha private tool','Beta private tool']){const r=await change(id,'tools',{name,version:'controlled-fixture-v1'});assert.equal(r.status,201,JSON.stringify(r.data));tools.push(r.data.id);}return {tools,cases:(await snapshot(id)).cases};}
 const entry=(c,toolId)=>({caseId:c.id,caseVersion:c.currentVersion,toolId,outputText:output,sourceNotes:'Controlled local fixture, not a real provider trial.',provenance:'controlled_test',producedOn:'2026-12-13',activeMinutes:5,elapsedMinutes:20,costCents:null,costCurrency:null,costKind:'unknown',costSource:'No invoice available',briefMatched:true});
 const review=(score=3)=>({ratings:PILOT_CRITERIA.map(c=>({criterion:c.id,score,reason:'Controlled assessment: the claim and uncertainty remain explicit.'})),reviewMode:'blind',blindDeclared:true,activeMinutes:4});
 return {db,api,call,project,scoped,seed,snapshot,create,change,prepare,entry,review,get generated(){return generated;}};
}

test('pilot creation is idempotent, seeds three permission-gated briefs and does not mutate the wizard or run AI',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const before=await f.project(),body={requestId:randomUUID(),name:'Three-case pilot'};
 const results=await Promise.all([f.scoped('','POST',body),f.scoped('','POST',body)]);assert.ok(results.every(r=>[200,201].includes(r.status)),JSON.stringify(results.map(r=>r.data)));
 const id=results[0].data.pilot.id,s=await f.snapshot(id);assert.equal(s.cases.length,3);assert.ok(s.cases.every(c=>c.sharingAllowed===0));assert.equal(s.coverage.ready,false);assert.equal(s.criteria.length,6);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM comparative_briefs').first()).n,3);assert.deepEqual(await f.project(),before);assert.equal(f.generated,0);
 assert.equal((await f.scoped('','POST',{...body,name:'Changed name'})).status,409);
});
test('briefs and outputs are immutable versions; blind projection hides mapping and peer review ratings',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const id=await f.create();let s=await f.snapshot(id);const tool=(await f.change(id,'tools',{name:'Alpha private tool',version:'model-private-v1'})).data.id,c=s.cases[0];
 assert.equal((await f.change(id,'entries',f.entry(c,tool))).status,422);
 await f.change(id,'cases/'+c.id+'/versions',{brief:c.brief,sharingAllowed:true});s=await f.snapshot(id);const updated=s.cases.find(x=>x.id===c.id),saved=await f.change(id,'entries',f.entry(updated,tool));assert.equal(saved.status,201,JSON.stringify(saved.data));
 const blind=(await f.scoped('/'+id)).data;assert.equal(blind.tools[0].alias,'Tool A');assert.equal(blind.tools[0].name,undefined);assert.equal(blind.entries[0].sourceNotes,undefined);
 let detail=await f.scoped('/'+id+'/entries/'+saved.data.id);assert.equal(detail.data.entry.outputText,output);assert.equal(detail.data.entry.outputHash,createHash('sha256').update(output).digest('hex'));assert.doesNotMatch(JSON.stringify(detail.data),/Alpha private tool|model-private-v1/);
 const r=await f.change(id,'entries/'+saved.data.id+'/reviews',f.review());assert.equal(r.status,201,JSON.stringify(r.data));const peer=(await f.scoped('/'+id,'GET',undefined,'owner','reviewer-two')).data;assert.equal(peer.reviews[0].ratings,undefined);
 assert.equal((await f.change(id,'entries/'+saved.data.id+'/reviews',{...f.review(),actorId:'forged'})).status,400);
 const existing=(await f.snapshot(id)).briefs.length;await f.change(id,'cases/'+c.id+'/versions',{brief:c.brief+' New assumption to be tested.',sharingAllowed:true});s=await f.snapshot(id);assert.equal(s.briefs.length,existing+1);assert.equal(s.entries[0].currentBrief,false);assert.equal((await f.scoped('/'+id+'/entries/'+saved.data.id)).data.entry.outputText,output);assert.equal(f.generated,0);
});
test('report requires reviewed common tools in all three current cases; corrections cannot rewrite an earlier report',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const id=await f.create(),{tools,cases}=await f.prepare(id),conclusion={findings:'Controlled fixtures reveal traceable assumptions and missing customer validation, but no real provider comparison was performed.',developmentDecisions:'Keep source provenance and separate actual cost from estimates. Run a genuine pilot before choosing a preferred tool.',limitations:'One internal reviewer and deterministic fixture outputs; quota, real cost and model quality were not tested.'};
 assert.equal((await f.change(id,'reports',conclusion)).status,409);let first;
 for(const c of cases)for(const tool of tools){const e=await f.change(id,'entries',f.entry(c,tool));assert.equal(e.status,201,JSON.stringify(e.data));first??=e.data.id;assert.equal((await f.change(id,'entries/'+e.data.id+'/reviews',f.review())).status,201);}
 let s=await f.snapshot(id);assert.equal(s.coverage.ready,true);const report=await f.change(id,'reports',conclusion);assert.equal(report.status,201,JSON.stringify(report.data));
 const original=(await f.scoped('/'+id+'/reports/'+report.data.id+'?mode=operator')).data.report;assert.equal(original.summary.length,2);assert.equal(original.entries.length,6);assert.equal(original.summary[0].unknownCosts,3);assert.equal(original.summary[0].knownActiveMinutes,15);assert.equal(original.summary[0].unknownActiveMinutes,0);assert.equal(original.summary[0].knownReviewMinutes,12);assert.equal(original.summary[0].unknownReviewMinutes,0);assert.ok(original.summary.every(t=>t.criteria.every(c=>c.meanScore===3)));assert.match(original.interpretation,/No automatic winner/);
 assert.equal((await f.scoped('/'+id+'/reports/'+report.data.id)).status,409);const markdown=await f.scoped('/'+id+'/reports/'+report.data.id+'/markdown?mode=operator');assert.equal(markdown.status,200);assert.match(markdown.data,/Development decisions/);assert.match(markdown.response.headers.get('content-disposition'),/attachment/);
 await f.change(id,'entries/'+first+'/reviews',f.review(5),'reviewer-two');const weighted=await f.change(id,'reports',conclusion);const weightedReport=(await f.scoped('/'+id+'/reports/'+weighted.data.id+'?mode=operator')).data.report;assert.ok(Math.abs(weightedReport.summary[0].criteria[0].meanScore-10/3)<1e-10,'Each case has equal weight even when reviewer counts differ');
 await f.change(id,'entries/'+first+'/reviews',f.review(1));assert.deepEqual((await f.scoped('/'+id+'/reports/'+report.data.id+'?mode=operator')).data.report,original);const second=await f.change(id,'reports',conclusion);assert.equal(second.data.version,3);
 await f.change(id,'cases/'+cases[0].id+'/versions',{brief:cases[0].brief+' Change the buyer assumption.',sharingAllowed:true});assert.equal((await f.snapshot(id)).coverage.ready,false);assert.equal((await f.change(id,'reports',conclusion)).status,409);assert.equal((await f.scoped('/'+id+'/reports/'+report.data.id+'?mode=operator')).status,200);assert.equal(f.generated,0);
});
test('mutations require a fresh revision, stable request content and server attribution, and foreign IDs cannot cross studies or companies',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const id=await f.create(),s=await f.snapshot(id),body={requestId:randomUUID(),expectedRevision:s.pilot.revision,name:'First private tool',version:'fixture-v1'};
 const created=await f.scoped('/'+id+'/tools','POST',body);assert.equal(created.status,201);assert.equal((await f.scoped('/'+id+'/tools','POST',body)).status,200);assert.equal((await f.scoped('/'+id+'/tools','POST',{...body,name:'Different data'})).status,409);
 assert.equal((await f.scoped('/'+id+'/tools','POST',{...body,requestId:randomUUID(),name:'Second tool'})).status,409);
 await f.seed('other-company');assert.equal((await f.scoped('/'+id,'GET',undefined,'other-company')).status,404);assert.equal((await f.scoped('/'+id+'/tools','POST',body,'other-company')).status,404);
 const otherId=await f.create(),other=await f.prepare(otherId);assert.equal((await f.change(id,'cases/'+other.cases[0].id+'/versions',{brief:other.cases[0].brief,sharingAllowed:true})).status,404);
 const mine=await f.prepare(id);assert.equal((await f.change(id,'entries',f.entry(mine.cases[0],other.tools[0]))).status,404);
 assert.equal((await f.db.prepare('SELECT actor_id FROM comparative_tools WHERE id=?').bind(created.data.id).first()).actor_id,'reviewer-one');
 const req=new Request('https://pilot.test/api/businesses/pilot-project/pilots/'+id+'/tools',{method:'POST',headers:{Origin:'https://attacker.example','Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal((await f.api.fetch(req,'owner','reviewer-one')).status,403);
});
test('pilot data survives reopen, archive is read-only, and deleting one company project cascades only its comparison data',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'comparative-pilot-'));let f=fixture(join(dir,'db.sqlite'));t.after(async()=>{f.db.close();await rm(dir,{recursive:true,force:true});});await f.seed();const id=await f.create(),prepared=await f.prepare(id),entry=(await f.change(id,'entries',f.entry(prepared.cases[0],prepared.tools[0]))).data.id;await f.change(id,'entries/'+entry+'/reviews',f.review());const original=(await f.scoped('/'+id+'/export?mode=operator')).data;
 f.db.close();f=fixture(join(dir,'db.sqlite'));assert.equal((await f.scoped('/'+id+'/entries/'+entry)).data.entry.outputText,output);assert.deepEqual((await f.snapshot(id)).reviews,original.reviews);
 await f.seed('other-company');const other=await f.scoped('','POST',{requestId:randomUUID(),name:'Other company pilot'},'other-company');assert.equal(other.status,201);
 const before=await f.project();await f.call('/pilot-project/archive','POST',{archived:true,expectedRevision:before.revision});assert.equal((await f.scoped('/'+id+'/export?mode=operator')).status,200);assert.equal((await f.change(id,'tools',{name:'Forbidden archived tool',version:'v1'})).status,409);
 const p=await f.project();assert.equal((await f.call('/pilot-project','DELETE',{expectedRevision:p.revision})).status,200);
 for(const table of ['comparative_entries','comparative_reviews','comparative_mutations'])assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM comparative_pilots').first()).n,1);assert.equal((await f.scoped('/'+other.data.pilot.id,'GET',undefined,'other-company')).status,200);assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
