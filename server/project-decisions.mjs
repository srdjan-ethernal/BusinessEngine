import {randomUUID,createHash} from 'node:crypto';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const fields=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))fail(400,'Unsupported decision fields.');};
const text=(v,name,min=0,max=2000)=>{if(typeof v!=='string'||v.trim().length<min||v.length>max)fail(400,'Enter a valid '+name+'.');return v.trim();};
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const date=v=>{if(v==null||v==='')return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail(400,'Enter a valid review date.');return v;};
// Aliases d/v refer to a scoped decision and its latest version.
export const DECISION_NEEDS_REVIEW_SQL=`(v.thesis_id!=(SELECT t.id FROM project_theses t WHERE t.owner_id=d.owner_id AND t.business_id=d.business_id ORDER BY t.version DESC LIMIT 1)
 OR EXISTS(SELECT 1 FROM json_each(v.data_json,'$.claims') ref JOIN project_claim_versions cv ON cv.claim_id=json_extract(ref.value,'$.id') WHERE cv.version>json_extract(ref.value,'$.version'))
 OR EXISTS(SELECT 1 FROM project_evidence_reviews er WHERE er.owner_id=d.owner_id AND er.business_id=d.business_id
 AND EXISTS(SELECT 1 FROM json_each(v.data_json,'$.evidence') e WHERE json_extract(e.value,'$.id')=er.evidence_id)
 AND EXISTS(SELECT 1 FROM json_each(v.data_json,'$.claims') c WHERE json_extract(c.value,'$.id')=er.claim_id AND json_extract(c.value,'$.version')=er.claim_version)
 AND er.version=(SELECT MAX(r2.version) FROM project_evidence_reviews r2 WHERE r2.evidence_id=er.evidence_id AND r2.claim_id=er.claim_id AND r2.claim_version=er.claim_version)
 AND NOT EXISTS(SELECT 1 FROM json_each(v.snapshot_json,'$.assessments') captured WHERE json_extract(captured.value,'$.id')=er.id)))`;
export function createProjectDecisions(c){
 const {st,one,all,now,change,versions,claims,evidence,reviews,artifacts}=c;
 async function members(owner,actor){const team=await all('SELECT u.id,u.name,m.role FROM company_memberships m JOIN companies c ON c.id=m.company_id AND c.active=1 JOIN users u ON u.id=m.user_id AND u.active=1 WHERE m.company_id=? ORDER BY u.name,u.id',owner);return team.length||await one('SELECT id FROM companies WHERE id=?',owner)?team:[{id:actor,name:actor,role:'owner'}];}
 const decode=r=>({id:r.decision_id,version:r.version,thesisId:r.thesis_id,status:r.status,data:JSON.parse(r.data_json),actorId:r.actor_id,savedAt:r.created_at});
 const latestReviews=list=>list.filter(r=>!list.some(x=>x.evidenceId===r.evidenceId&&x.claimId===r.claimId&&x.claimVersion===r.claimVersion&&x.version>r.version));
 function relevantReviews(list,data){return latestReviews(list).filter(r=>data.evidence.some(e=>e.id===r.evidenceId)&&data.claims.some(c=>c.id===r.claimId&&c.version===r.claimVersion)).map(r=>({id:r.id,version:r.version,evidenceId:r.evidenceId,claimId:r.claimId,claimVersion:r.claimVersion,status:r.status,reason:r.reason,quotation:r.quotation,quotationOrigin:r.quotationOrigin,fetchId:r.fetchId,metadata:r.metadata})).sort((a,b)=>a.id.localeCompare(b.id));}
 async function rows(owner,business,id=null){return all('SELECT v.* FROM project_decision_versions v JOIN project_decisions d ON d.id=v.decision_id WHERE d.owner_id=? AND d.business_id=?'+(id?' AND d.id=?':' AND v.version=(SELECT MAX(x.version) FROM project_decision_versions x WHERE x.decision_id=d.id)')+(id?' ORDER BY v.version DESC':' ORDER BY v.created_at DESC,v.decision_id'),owner,business,...(id?[id]:[]));}
 async function list(owner,business){const [saved,theses,currentClaims,assessments]=await Promise.all([rows(owner,business),versions(owner,business),claims(owner,business),reviews(owner,business)]);return saved.map(r=>{const d=decode(r),snapshot=JSON.parse(r.snapshot_json),reasons=[];if(theses[0]?.id!==d.thesisId)reasons.push('The current business thesis has changed.');for(const ref of d.data.claims){const current=currentClaims.find(c=>c.id===ref.id);if(!current||current.version!==ref.version)reasons.push('A linked claim has a newer version.');}if(digest(relevantReviews(assessments,d.data))!==digest(snapshot.assessments||[]))reasons.push('A linked evidence assessment has changed.');return {...d,needsReview:d.status!=='withdrawn'&&reasons.length>0,reviewReasons:[...new Set(reasons)],capturedThesisVersion:snapshot.thesis.version};});}
 function validate(b){
  fields(b,['requestId','expectedRevision','thesisId','status','title','question','options','choice','rationale','risks','nextAction','responsibleId','reviewOn','claims','evidence','outputRefs','changeReason']);
  if(!['proposed','decided','withdrawn'].includes(b.status))fail(400,'Choose a decision status.');
  if(!Array.isArray(b.options)||b.options.length<2||b.options.length>8)fail(400,'Record 2–8 alternatives.');const options=b.options.map(v=>text(v,'alternative',2,300));if(new Set(options.map(v=>v.toLowerCase())).size!==options.length)fail(400,'Alternatives must be different.');
  const choice=text(b.choice??'','selected alternative',0,300);if(choice&&!options.includes(choice)||b.status==='decided'&&!choice)fail(400,'Select one of the recorded alternatives.');
  for(const [key,max]of [['claims',12],['evidence',12],['outputRefs',12]])if(!Array.isArray(b[key])||b[key].length>max)fail(400,'Link at most '+max+' '+key+'.');
  const claimRefs=b.claims.map(v=>{fields(v,['id','version']);if(typeof v.id!=='string'||!Number.isSafeInteger(v.version)||v.version<1)fail(400,'Choose an exact claim version.');return {id:v.id,version:v.version};});if(new Set(claimRefs.map(v=>v.id)).size!==claimRefs.length)fail(400,'Link each claim once.');
  const evidenceRefs=b.evidence.map(v=>{fields(v,['id','relation','reason']);if(typeof v.id!=='string'||!['supports','opposes','context'].includes(v.relation))fail(400,'Choose an evidence relationship.');return {id:v.id,relation:v.relation,reason:text(v.reason,'evidence relationship reason',5,500)};});if(new Set(evidenceRefs.map(v=>v.id)).size!==evidenceRefs.length)fail(400,'Link each evidence record once.');
  if(b.outputRefs.some(v=>typeof v!=='string')||new Set(b.outputRefs).size!==b.outputRefs.length)fail(400,'Choose distinct saved outputs.');
  return {title:text(b.title,'decision title',5,200),question:text(b.question,'decision question',10,2000),options,choice,rationale:text(b.rationale,'reasoning and trade-offs',20,4000),risks:text(b.risks,'risks and unknowns',10,2000),nextAction:text(b.nextAction,'next action',0,1000),responsibleId:text(b.responsibleId??'','responsible member',0,120),reviewOn:date(b.reviewOn),claims:claimRefs,evidence:evidenceRefs,outputRefs:b.outputRefs,changeReason:text(b.changeReason,'reason for this version',5,1000)};
 }
 async function context(owner,record,actor){return {revision:(await one('SELECT revision FROM project_knowledge WHERE owner_id=? AND business_id=?',owner,record.id))?.revision||0,items:await list(owner,record.id),theses:await versions(owner,record.id),claims:await claims(owner,record.id),evidence:await evidence(owner,record.id),artifacts:await artifacts(owner,record.id),members:await members(owner,actor),notice:'Decisions are recorded by your team. Each version keeps the thesis, claims and evidence assessments used at that time. Review reminders do not change project stages or approve external actions.'};}
 async function prepare(owner,record,actor,b,id,guard,args,at,additionalEvidence=[]){
 const data=validate(b);
   const theses=await versions(owner,record.id),thesis=theses.find(t=>t.id===b.thesisId);if(!thesis)fail(404,'Choose a thesis from this project.');const team=await members(owner,actor);if(data.responsibleId&&!team.some(m=>m.id===data.responsibleId))fail(400,'Choose an active member of this company.');
   const previous=id?await rows(owner,record.id,id):[];if(id&&!previous.length)fail(404,'Decision not found in this project.');if(!id&&(await one('SELECT COUNT(*) n FROM project_decisions WHERE owner_id=? AND business_id=?',owner,record.id)).n>=200)fail(422,'This project has 200 retained decisions. Existing history remains readable.');if(previous.length>=100)fail(422,'This decision has reached 100 retained versions.');
   const history=await claims(owner,record.id,'*'),sources=[...await evidence(owner,record.id),...additionalEvidence],outputs=await artifacts(owner,record.id),linkedClaims=data.claims.map(ref=>{const claim=history.find(v=>v.id===ref.id&&v.version===ref.version&&v.thesisId===thesis.id);if(!claim)fail(404,'Linked claim version is not part of this project thesis.');return claim;});
   const linkedEvidence=data.evidence.map(ref=>{const e=sources.find(e=>e.id===ref.id);if(!e)fail(404,'Evidence not found in this project.');return {...ref,source:{...e,excerpt:e.excerpt.slice(0,2000)}};});
   const linkedOutputs=data.outputRefs.map(ref=>{const item=outputs.find(a=>a.id===ref);if(!item)fail(404,'Saved output not found in this project.');return {id:item.id,label:item.label,thesis:item.thesis};});
   const snapshot={thesis,claims:linkedClaims.map(v=>({id:v.id,version:v.version,kind:v.kind,statement:v.statement,rationale:v.rationale.slice(0,1000),risks:v.risks,evidence:v.evidence})),evidence:linkedEvidence,outputs:linkedOutputs,assessments:relevantReviews(await reviews(owner,record.id),data),responsibleName:team.find(m=>m.id===data.responsibleId)?.name||'',capturedAt:at};if(Buffer.byteLength(JSON.stringify(snapshot))>100000)fail(413,'Link fewer evidence records to keep this decision readable.');
   const decisionId=id||b.requestId,version=(previous[0]?.version||0)+1,queries=[];if(!id)queries.push(st(`INSERT INTO project_decisions(id,owner_id,business_id) SELECT ?,?,? WHERE ${guard}`,decisionId,owner,record.id,...args));queries.push(st(`INSERT INTO project_decision_versions(decision_id,version,thesis_id,status,data_json,snapshot_json,actor_id,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,decisionId,version,thesis.id,b.status,JSON.stringify(data),JSON.stringify(snapshot),actor,at,...args));return {queries,result:{id:decisionId,version}};
 }
 async function handle(request,owner,record,suffix,actor){
  const route=/^knowledge\/decisions(?:\/([a-f0-9-]{36})(?:\/(versions|export))?)?$/i.exec(suffix);if(!route)fail(404,'Decision route not found.');const id=route[1];
  if(request.method==='GET'){
   if(!id)return json(await context(owner,record,actor));const saved=await rows(owner,record.id,id);if(!saved.length)fail(404,'Decision not found in this project.');return json({project:{id:record.id,name:record.params.name},versions:saved.map(r=>({...decode(r),capturedContext:JSON.parse(r.snapshot_json)})),notice:'Historical context is preserved exactly as recorded. Reading does not start AI or change any workflow.'});
  }
  if(request.method!=='POST'||id&&route[2]!=='versions')fail(405,'Decision action is not supported.');
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'Use JSON for decision changes.');const raw=await request.text();if(Buffer.byteLength(raw)>40000)fail(413,'Keep the decision and its references concise.');let b;try{b=JSON.parse(raw);}catch{fail(400,'Enter valid decision JSON.');}
  return change(owner,record,b,suffix,actor,async(guard,args,at)=>{
   return prepare(owner,record,actor,b,id,guard,args,at);
  });
 }
 return {list,handle,prepare,members};
}
