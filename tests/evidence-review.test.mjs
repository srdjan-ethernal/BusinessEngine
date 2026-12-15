import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createApi} from '../server/api.mjs';
import {createProjectKnowledge} from '../server/project-knowledge.mjs';
import {assessKnowledgeImpact} from '../server/knowledge-impact.mjs';
import {fetchWebsitePage} from '../server/website-context.mjs';
import {openSqliteDatabase} from '../server/sqlite.mjs';
import * as engine from '../server/engine.mjs';

const thesis={problem:'Inspection scope is uncertain.',customer:'Factory managers.',offer:'A supervised pilot.',market:'Europe.',pricing:'Unvalidated price hypothesis.',assumptions:'Demand needs testing.'};
const source={kind:'public_source',title:'Controlled source',url:'https://example.org/market',excerpt:'The observed market figure covers installations in one country, not all European buyers.',observedOn:'2026-12-15',limitations:'Synthetic source record for testing only.'};
function fixture({fetchPage}={}){
 const db=openSqliteDatabase(':memory:');let time=Date.UTC(2026,11,15,12),calls=0;const knowledge=createProjectKnowledge({db,now:()=>time,fetchPage}),api=createApi({db,knowledge,engine:{...engine,generateStage(){calls++;throw Error('Reading knowledge cannot generate');}}});
 const path='/businesses/evidence-project',scope=path+'/knowledge';
 const call=async(suffix='',method='GET',body,owner='owner')=>{const r=await api.fetch(new Request('https://evidence.test/api'+suffix,{method,headers:{Origin:'https://evidence.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),owner,'real-reviewer');return {status:r.status,body:await r.json()};};
 const read=async()=>(await call(scope)).body;
 const save=async(suffix,body)=>call(scope+'/'+suffix,'POST',{requestId:randomUUID(),expectedRevision:(await read()).revision,...body});
 async function seed(owner='owner'){const r=await call('/businesses','POST',{record:{id:'evidence-project',created:true,params:{name:'Controlled evidence project',industry:'Robotics',region:'Europe',capital:100000,roi:18,advantages:'Engineering team',planCount:1}}},owner);assert.equal(r.status,201);}
 async function prepare(){await seed();const t=await save('theses',{data:thesis,changeReason:'Initial controlled context.'}),e=await save('evidence',source);assert.equal(e.status,201,JSON.stringify(e.body));const c=await save('claims',{thesisId:t.body.id,kind:'sourced_statement',statement:'The source may support a small market test.',rationale:'The geographic scope limits this interpretation.',risks:'Do not generalize a local figure.',decisionNotes:'',evidence:[{id:e.body.id,relation:'supports',reason:'Only supports a limited test.'}],outputRefs:[],changeReason:'Initial interpretation.'});assert.equal(c.status,201,JSON.stringify(c.body));return {thesisId:t.body.id,evidenceId:e.body.id,claimId:c.body.id};}
 const assessment=(p,overrides={})=>({claimId:p.claimId,claimVersion:1,status:'supports',reason:'Supports a country-level observation, not the whole market.',quotation:'The observed market figure covers installations in one country',quotationOrigin:'recorded_excerpt',fetchId:null,metadata:{sourceType:'secondary',publicationYear:2025,region:'One country only',unit:'installations per year'},...overrides});
 return {db,knowledge,api,call,read,save,seed,prepare,assessment,path,scope,advance:ms=>time+=ms,get calls(){return calls;}};
}

test('saved citations are inspectable without network or AI and imported evidence retains honest source metadata and origin',async t=>{
 let fetched=0;const f=fixture({fetchPage:async()=>{fetched++;throw Error('No implicit network');}});t.after(()=>f.db.close());await f.seed();
 await f.db.prepare("INSERT INTO stage_outputs(owner_id,business_id,stage,provider,generated_at,ideas_json,selected_ids_json) VALUES('owner','evidence-project',1,'openai','2026-12-15T12:00:00Z','[]','[]')").run();
 await f.db.prepare("INSERT INTO stage_metadata(owner_id,business_id,stage,metadata_json) VALUES('owner','evidence-project',1,?)").bind(JSON.stringify({research:{sources:[{id:'S001',url:source.url,title:source.title,retrievedAt:'2026-12-15T12:00:00Z'},{id:'S002',url:'javascript:alert(1)',title:'Unsafe reference'}],findings:[{claim:'A model finding, not a verbatim quotation.',sourceIds:['S001']}]}})).run();
 const catalogue=(await f.call(f.scope+'/sources')).body;assert.equal(catalogue.items.length,1);const item=catalogue.items[0];assert.equal(item.publicationYear,null);assert.equal(item.region,'');assert.match(item.excerptKind,/not a verbatim/);assert.equal(item.excerpt,'A model finding, not a verbatim quotation.');
 const imported=await f.save('evidence',{...source,sourceRef:item.id,metadata:{sourceType:'secondary',publicationYear:2025,region:'Europe',unit:'installations/year'}});assert.equal(imported.status,201,JSON.stringify(imported.body));const e=(await f.read()).evidence[0];assert.equal(e.publicationYear,2025);assert.equal(e.sourceRef.sourceId,'S001');assert.equal(e.sourceRef.artifactId,item.artifactId);
 assert.equal((await f.save('evidence',{...source,sourceRef:'foreign-project-source'})).status,409);assert.equal(fetched,0);assert.equal(f.calls,0);
});

test('human assessments retain every correction and are bound to an exact linked claim version, with source context and passage provenance',async t=>{
 const f=fixture();t.after(()=>f.db.close());const p=await f.prepare(),before=(await f.call('/workspace')).body;
 const first=await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p));assert.equal(first.status,201,JSON.stringify(first.body));
 const original=await f.knowledge.current('owner','evidence-project');assert.equal(original.claims[0].evidence[0].source.review.status,'supports');
 const second=await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p,{status:'opposes',reason:'The regional scope opposes the broader interpretation.'}));assert.equal(second.body.version,2);const current=await f.knowledge.current('owner','evidence-project');assert.equal(current.claims[0].evidence[0].source.review.status,'opposes');assert.equal(current.claims[0].evidence[0].relation,'supports','Original link is not silently rewritten');assert.equal(original.claims[0].evidence[0].source.review.status,'supports');
 let data=await f.read();assert.equal(data.reviews.length,2);assert.equal(data.reviews[0].actorId,'real-reviewer');assert.equal(data.reviews[0].metadata.publicationYear,2025);assert.deepEqual((await f.call('/workspace')).body,before);
 const c=data.claims[0];
 const saved=await f.save('claims/'+c.id+'/versions',{thesisId:c.thesisId,kind:c.kind,statement:'Corrected narrower claim about a different customer scope.',rationale:c.rationale,risks:c.risks,decisionNotes:c.decisionNotes,evidence:c.evidence,outputRefs:c.outputRefs,changeReason:'Corrected claim scope.'});assert.equal(saved.status,201,JSON.stringify(saved.body));
 assert.equal((await f.knowledge.current('owner','evidence-project')).claims[0].evidence[0].source.review,null);data=(await f.call(f.scope+'/export')).body;assert.equal(data.reviews.length,2);assert.ok(data.reviews.every(r=>r.claimStatement===c.statement));assert.equal(data.claims.length,2);assert.equal(f.calls,0);
});

test('review validation rejects invented quotations, foreign claim links, invalid metadata and forged attribution without saving',async t=>{
 const f=fixture();t.after(()=>f.db.close());const p=await f.prepare();
 for(const override of [{quotation:'Invented verbatim quote not in this source.'},{claimId:randomUUID()},{claimVersion:'1'},{metadata:{publicationYear:1800}},{metadata:{sourceType:'verified_truth'}},{quotationOrigin:'fetched_snapshot',fetchId:randomUUID()},{actorId:'forged'}]){const r=await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p,override));assert.ok([400,404].includes(r.status),JSON.stringify(r));}
 assert.equal((await f.read()).reviews.length,0);
 const r=await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p,{status:'unavailable',quotation:'',reason:'The original reference could not be accessed; no claim is verified.'}));assert.equal(r.status,201);assert.equal((await f.read()).reviews[0].metadata.unit,'installations per year');
});

test('explicit fetch is idempotent across concurrent retries, strips scripts, hashes saved text and retains failed later attempts',async t=>{
 let fetched=0,release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);const f=fixture({fetchPage:async url=>{fetched++;entered();await gate;if(fetched>1)throw Error('Private provider diagnostic must not leak');return {url,html:'<p>Readable public source text about a bounded inspection market.</p><script>SECRET_SCRIPT</script>'};}});t.after(()=>f.db.close());const p=await f.prepare(),revision=(await f.read()).revision,body={requestId:randomUUID(),expectedRevision:revision};
 const first=f.call(f.scope+'/evidence/'+p.evidenceId+'/fetch','POST',body);await ready;const retry=await f.call(f.scope+'/evidence/'+p.evidenceId+'/fetch','POST',body);assert.equal(retry.status,200);assert.equal(retry.body.status,'pending');release();assert.equal((await first).status,201);assert.equal(fetched,1);
 const saved=(await f.call(f.scope+'/fetches/'+body.requestId)).body.snapshot;assert.equal(saved.status,'ready');assert.doesNotMatch(saved.text,/SECRET_SCRIPT|<script>/);assert.equal(saved.contentHash,createHash('sha256').update(saved.text).digest('hex'));
 assert.equal((await f.save('evidence/'+p.evidenceId+'/fetch',{})).status,429);f.advance(60001);assert.equal((await f.save('evidence/'+p.evidenceId+'/fetch',{})).body.status,'unavailable');assert.equal((await f.read()).fetches.length,2);assert.equal((await f.call(f.scope+'/fetches/'+body.requestId)).body.snapshot.text,saved.text);assert.equal(f.calls,0);
 const reviewed=await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p,{quotation:saved.text,quotationOrigin:'fetched_snapshot',fetchId:body.requestId}));assert.equal(reviewed.status,201,JSON.stringify(reviewed.body));
});

test('source fetch uses the existing SSRF guard and records a bounded unavailable gap without diagnostic leakage',async t=>{
 let connections=0;const f=fixture({fetchPage:url=>fetchWebsitePage(url,{lookup:async()=>[{address:'10.0.0.9',family:4}],transport:()=>{connections++;throw Error('Must not connect');}})});t.after(()=>f.db.close());const p=await f.prepare();
 const r=await f.save('evidence/'+p.evidenceId+'/fetch',{});assert.equal(r.status,201);assert.equal(r.body.status,'unavailable');assert.equal(connections,0);const snapshot=(await f.call(f.scope+'/fetches/'+r.body.id)).body;assert.equal(snapshot.snapshot.text,'');assert.doesNotMatch(JSON.stringify(snapshot),/10\.0\.0\.9|Must not connect/);
});

test('archiving during a pending source request fences its late text while retaining the original reference',async t=>{
 let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);const f=fixture({fetchPage:async url=>{entered();await gate;return {url,html:'<p>Late public text must not be saved after project archive.</p>'};}});t.after(()=>f.db.close());const p=await f.prepare(),pending=f.save('evidence/'+p.evidenceId+'/fetch',{});await ready;
 const b=(await f.call('/workspace')).body.businesses[0];assert.equal((await f.call(f.path+'/archive','POST',{expectedRevision:b.revision,archived:true})).status,200);release();assert.equal((await pending).status,409);const row=await f.db.prepare('SELECT text_content,status FROM project_evidence_fetches').first();assert.equal(row.text_content,'');assert.equal(row.status,'pending');assert.equal((await f.read()).evidence.length,1);assert.equal((await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p))).status,409);
});

test('source review, captured context, snapshots and export remain scoped to their company and delete with only their own project',async t=>{
 const f=fixture({fetchPage:async url=>({url,html:'<p>Controlled public text for source snapshot retention tests.</p>'})});t.after(()=>f.db.close());const p=await f.prepare();await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p));const fetched=await f.save('evidence/'+p.evidenceId+'/fetch',{});await f.seed('other-company');
 for(const suffix of ['/fetches/'+fetched.body.id,'/context?artifactId=run:foreign'])assert.equal((await f.call(f.scope+suffix,'GET',undefined,'other-company')).status,404);assert.equal((await f.call(f.scope+'/export','GET',undefined,'other-company')).body.reviews.length,0);
 const write={requestId:randomUUID(),expectedRevision:0,...f.assessment(p)};assert.equal((await f.call(f.scope+'/evidence/'+p.evidenceId+'/reviews','POST',write,'other-company')).status,404);
 const b=(await f.call('/workspace')).body.businesses[0];assert.equal((await f.call(f.path,'DELETE',{expectedRevision:b.revision})).status,200);for(const table of ['project_evidence_details','project_evidence_reviews','project_evidence_fetches'])assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0);assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('impact assessment explains field and claim/review changes without treating unknown provenance as current or creating output mutations',()=>{
 const c={id:'t1',version:1,data:thesis,claims:[{id:'c',version:1,evidence:[{id:'e',source:{review:{id:'review1'}}}]}]};
 assert.equal(assessKnowledgeImpact(c,structuredClone(c),[{id:'review1',claimId:'c',claimVersion:1,evidenceId:'e'}]).status,'matches_context');
 const next={...c,id:'t2',version:2,data:{...thesis,pricing:'A different founder price hypothesis.'},claims:[{id:'c',version:2,evidence:[]},{id:'new',version:1,evidence:[]}]},before=JSON.stringify(c);
 const result=assessKnowledgeImpact(c,next,[{id:'review2',claimId:'c',claimVersion:1,evidenceId:'e',status:'insufficient'}]);assert.equal(result.status,'needs_review');for(const kind of ['thesis_field','claim_version','added_claim','evidence_review'])assert.ok(result.reasons.some(r=>r.kind===kind));assert.equal(result.reasons.find(r=>r.field==='pricing').before,thesis.pricing);assert.equal(JSON.stringify(c),before);
 assert.equal(assessKnowledgeImpact(null,next).status,'unknown');assert.equal(assessKnowledgeImpact({id:'legacy-ref'},next).status,'unknown');assert.equal(assessKnowledgeImpact({...c,id:'t3',version:3},{...c,id:'t4',version:4},[{id:'review1',claimId:'c',claimVersion:1,evidenceId:'e'}]).status,'matches_context','A version-only change is not a substantive field change');
});

test('source snapshot history limits reject a new network request and saved snapshots stay readable',async t=>{
 let network=0;const f=fixture({fetchPage:async()=>{network++;throw Error('No request allowed');}});t.after(()=>f.db.close());const p=await f.prepare();
 for(let i=0;i<25;i++)await f.db.prepare("INSERT INTO project_evidence_fetches(id,owner_id,business_id,evidence_id,status,original_url,started_at,actor_id) VALUES(?,'owner','evidence-project',?,'unavailable',?,1,'test')").bind(randomUUID(),p.evidenceId,source.url).run();
 assert.equal((await f.save('evidence/'+p.evidenceId+'/fetch',{})).status,422);assert.equal(network,0);assert.equal((await f.read()).fetches.length,25);
});

test('review edits create context warnings while the original captured input remains readable and unchanged',async t=>{
 const f=fixture();t.after(()=>f.db.close());const p=await f.prepare(),captured=await f.knowledge.current('owner','evidence-project');
 await f.db.prepare("INSERT INTO pmf_runs(id,owner_id,business_id,stage,brief_hash,job_token,status,config_json,request_limit,token_limit,created_at,updated_at) VALUES('retained-run','owner','evidence-project',1,'brief','fence','complete',?,100,100000,1,1)").bind(JSON.stringify({businessContext:captured})).run();
 assert.equal((await f.read()).artifacts[0].impact.status,'matches_context');await f.save('evidence/'+p.evidenceId+'/reviews',f.assessment(p,{status:'insufficient'}));
 const result=(await f.call(f.scope+'/context?artifactId=run:retained-run')).body;assert.equal(result.artifact.impact.status,'needs_review');assert.ok(result.artifact.impact.reasons.some(r=>r.kind==='evidence_review'));assert.deepEqual(result.capturedContext,captured);assert.equal(result.capturedContext.claims[0].evidence[0].source.review,null);
});
