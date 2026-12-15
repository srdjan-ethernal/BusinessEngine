import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/api.mjs';
import {createProjectKnowledge} from '../server/project-knowledge.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as engine from '../server/engine.mjs';

export const thesisData={problem:'Factories cannot scope inspection pilots reliably.',customer:'European manufacturing SMEs and their plant managers.',offer:'A supervised inspection discovery and pilot service.',market:'Europe, initially regional engineering contacts.',pricing:'EUR 5000 is a founder price hypothesis, not a verified market price.',assumptions:'Demand and willingness to pay remain unvalidated.'};
export function fixture(filename=':memory:'){
 const db=openSqliteDatabase(filename),knowledge=createProjectKnowledge({db});let generated=0;
 const api=createApi({db,engine:{...engine,generateStage(...args){generated++;return engine.generateStage(...args);}},knowledge,durations:[1,1,1,1]});
 const call=async(path='',method='GET',body,owner='owner',actor='real-user')=>{const response=await api.fetch(new Request('https://knowledge.test/api'+path,{method,headers:{Origin:'https://knowledge.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,actor);return {status:response.status,body:await response.json()};};
 const scope='/businesses/knowledge-project/knowledge';
 const read=async()=>(await call(scope)).body;
 const save=async(path,body)=>call(scope+'/'+path,'POST',{requestId:randomUUID(),expectedRevision:(await read()).revision,...body});
 const seed=async(owner='owner')=>{const r=await call('/businesses','POST',{record:{id:'knowledge-project',created:true,params:{name:'Controlled knowledge project',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineering team',planCount:1,agentIds:['finance']}}},owner);assert.equal(r.status,201,JSON.stringify(r.body));};
 return {db,api,knowledge,call,scope,read,save,seed,get generated(){return generated;}};
}
const source=(kind='public_source')=>({kind,title:'Controlled source record',url:kind==='public_source'?'https://example.org/evidence':'',excerpt:'Controlled evidence record; not a live market finding.',observedOn:'2026-12-15',limitations:'Synthetic test only; no independent validation.'});
const claim=(thesisId,evidence=[])=>({thesisId,kind:'founder_input',statement:'Plant managers may pay for a scoped inspection pilot.',rationale:'Founder hypothesis requiring interviews and a priced pilot test.',risks:'No verified willingness to pay.',decisionNotes:'Discuss a limited discovery test; no publishing authorized.',evidence,outputRefs:[],changeReason:'Initial controlled hypothesis.'});

test('knowledge reads do not seed data; versioned thesis is idempotent, attributed and leaves existing project work untouched',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const before=(await f.call('/workspace')).body.businesses[0];assert.equal((await f.read()).revision,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_knowledge').first()).n,0);
 const body={requestId:randomUUID(),expectedRevision:0,data:thesisData,changeReason:'Capture the initial founder thesis.'};const results=await Promise.all([f.call(f.scope+'/theses','POST',body),f.call(f.scope+'/theses','POST',body)]);assert.ok(results.every(r=>[200,201].includes(r.status)),JSON.stringify(results));
 let s=await f.read();assert.equal(s.theses.length,1);assert.equal(s.currentThesis.actorId,'real-user');assert.deepEqual(s.currentThesis.data,thesisData);assert.deepEqual((await f.call('/workspace')).body.businesses[0],before);assert.equal(f.generated,0);
 assert.equal((await f.call(f.scope+'/theses','POST',{...body,data:{...thesisData,market:'Changed market'}})).status,409);
 assert.equal((await f.save('theses',{data:{...thesisData,market:'Germany first; demand remains unverified.'},changeReason:'Narrow the initial customer test.'})).status,201);s=await f.read();assert.equal(s.theses[0].version,2);assert.equal(s.theses[1].data.market,thesisData.market);
});

test('claims retain origin, supporting/opposing evidence, risks, decisions and every correction; future context excludes other thesis versions',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const thesis=(await f.save('theses',{data:thesisData,changeReason:'Initial context.'})).body.id;
 const e1=(await f.save('evidence',source())).body.id,e2=(await f.save('evidence',source('founder_record'))).body.id;
 const links=[{id:e1,relation:'supports',reason:'Supports a limited test, not demand.'},{id:e2,relation:'opposes',reason:'Records an unresolved customer objection.'}];
 const input={...claim(thesis,links),kind:'sourced_statement'};const saved=await f.save('claims',input);assert.equal(saved.status,201,JSON.stringify(saved.body));
 let s=await f.read();assert.equal(s.claims[0].evidence.length,2);assert.equal(s.claims[0].risks,input.risks);assert.equal(s.claims[0].decisionNotes,input.decisionNotes);assert.equal(s.claims[0].kind,'sourced_statement');
 assert.equal((await f.save('claims/'+saved.body.id+'/versions',{...input,kind:'model_estimate',statement:'Corrected model estimate is explicitly unvalidated.',changeReason:'Correct the origin classification.'})).status,201);
 const history=(await f.call(f.scope+'/claims/'+saved.body.id)).body.versions;assert.equal(history.length,2);assert.equal(history[1].kind,'sourced_statement');assert.equal(history[0].kind,'model_estimate');
 const context=await f.knowledge.current('owner','knowledge-project');assert.equal(context.claims[0].version,2);assert.equal(context.claims[0].evidence[1].relation,'opposes');
 await f.save('theses',{data:{...thesisData,customer:'Large factories only.'},changeReason:'Test a different buyer.'});const latest=await f.knowledge.current('owner','knowledge-project');assert.equal(latest.claims.length,0);assert.equal(latest.coverage.otherThesisClaims,1);
 s=(await f.call(f.scope+'/export')).body;assert.equal(s.schema,1);assert.equal(s.claims.length,2);assert.equal(s.theses.length,2);assert.equal(f.generated,0);
});

test('evidence and claim inputs enforce provenance, source type, safe reference schemes and exact company/project scope',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const thesis=(await f.save('theses',{data:thesisData,changeReason:'Initial context.'})).body.id;
 for(const kind of ['sourced_statement','calculation','experiment_result'])assert.equal((await f.save('claims',{...claim(thesis),kind})).status,400);
 for(const url of ['javascript:alert(1)','file:///secret','https://user:password@example.org'])assert.equal((await f.save('evidence',{...source(),url})).status,400);
 assert.equal((await f.save('evidence',{...source(),observedOn:'2026-02-30'})).status,400);
 assert.equal((await f.save('claims',{...claim(thesis),outputRefs:['run:foreign-private-run']})).status,404);
 assert.equal((await f.save('claims',{...claim(thesis),evidence:[{id:randomUUID(),relation:'supports',reason:'Foreign source'}]})).status,404);
 assert.equal((await f.save('theses',{data:thesisData,changeReason:'Forged attribution.',actorId:'fake'})).status,400);
 await f.seed('other-company');assert.equal((await f.call(f.scope+'/claims/'+randomUUID(),'GET',undefined,'other-company')).status,404);assert.equal((await f.call(f.scope,'GET',undefined,'other-company')).body.theses.length,0);
 const foreign={...claim(thesis),requestId:randomUUID(),expectedRevision:0};assert.equal((await f.call(f.scope+'/claims','POST',foreign,'other-company')).status,404);
 const response=await f.api.fetch(new Request('https://knowledge.test/api'+f.scope+'/theses',{method:'POST',headers:{Origin:'https://evil.test','Content-Type':'application/json'},body:JSON.stringify({})}),'owner');assert.equal(response.status,403);
});

test('stale writers cannot overwrite knowledge and archived projects remain read-only',async t=>{
 const f=fixture();t.after(()=>f.db.close());await f.seed();const inputs=[1,2].map(n=>({requestId:randomUUID(),expectedRevision:0,data:{...thesisData,market:'Controlled market '+n},changeReason:'Concurrent initial context.'}));
 const results=await Promise.all(inputs.map(b=>f.call(f.scope+'/theses','POST',b)));assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal((await f.read()).theses.length,1);
 const b=(await f.call('/workspace')).body.businesses[0];assert.equal((await f.call('/businesses/knowledge-project/archive','POST',{expectedRevision:b.revision,archived:true})).status,200);
 assert.equal((await f.save('evidence',source())).status,409);assert.equal((await f.read()).theses.length,1);assert.equal((await f.call(f.scope+'/export')).status,200);
});

test('persisted knowledge reopens unchanged and deletion cascades only through the selected company',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'businessengine-knowledge-')),file=join(dir,'db.sqlite');let f=fixture(file);t.after(async()=>{f.db.close();await rm(dir,{recursive:true,force:true});});await f.seed();const thesis=(await f.save('theses',{data:thesisData,changeReason:'Retained context.'})).body.id;
 const e=(await f.save('evidence',source())).body.id;await f.save('claims',claim(thesis,[{id:e,relation:'context',reason:'Retained controlled reference.'}]));const saved=await f.read();f.db.close();f=fixture(file);assert.deepEqual(await f.read(),saved);
 await f.seed('other-company');await f.call(f.scope+'/theses','POST',{requestId:randomUUID(),expectedRevision:0,data:thesisData,changeReason:'Other company context.'},'other-company');
 const b=(await f.call('/workspace')).body.businesses[0];assert.equal((await f.call('/businesses/knowledge-project','DELETE',{expectedRevision:b.revision})).status,200);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_claim_versions').first()).n,0);assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM project_theses').first()).n,1);assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
