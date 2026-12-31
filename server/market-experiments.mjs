import {randomUUID} from 'node:crypto';
import {fields,text,day,today,fail,json,plan,planHash,decodeExperiment,channels,metricNames,pilotTemplate,pilotQuestions,options,outcomeChoice} from './market-spec.mjs';
import {createMarketResults} from './market-results.mjs';
import {createMarketInterviews} from './market-interviews.mjs';
export function createMarketExperiments(c){
 const {st,one,all,now,change,versions,claims,evidence,decisions}=c,members=decisions.members;
 const results=createMarketResults(c),interviews=createMarketInterviews({...c,members});
 async function rows(owner,business,id){return all(`SELECT v.* FROM market_experiments e JOIN market_experiment_versions v ON v.experiment_id=e.id WHERE e.owner_id=? AND e.business_id=? ${id?'AND e.id=?':'AND v.version=(SELECT MAX(x.version) FROM market_experiment_versions x WHERE x.experiment_id=e.id)'} ORDER BY v.created_at DESC,v.version DESC`,owner,business,...(id?[id]:[]));}
 async function revision(owner,business){return (await one('SELECT revision FROM project_knowledge WHERE owner_id=? AND business_id=?',owner,business))?.revision||0;}
 async function candidates(owner,business){const found=new Map();for(const row of await all('SELECT ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=? ORDER BY stage',owner,business))for(const idea of JSON.parse(row.ideas_json))if(Number.isInteger(idea.id))found.set(idea.id,{id:idea.id,name:idea.name||'Candidate '+idea.id});return [...found.values()];}
 async function context(owner,record,actor){return {revision:await revision(owner,record.id),items:(await rows(owner,record.id)).map(decodeExperiment),theses:await versions(owner,record.id),claims:await claims(owner,record.id),evidence:await evidence(owner,record.id),members:await members(owner,actor),candidates:await candidates(owner,record.id),channels:record.params.forgePolicyVersion===1?['linkedin','website','interviews','partner','direct_sales']:channels,metricNames,pilotTemplate,pilotQuestions,notice:'Define the hypothesis and success criteria before starting. Link current Marketing and Sales records explicitly. Only reviewed shared interview summaries enter results. Starting a test does not send, publish, buy or call an AI model.'};}
 async function capture(owner,record,actor,data,at){
  if(record.params.forgePolicyVersion===1&&data.channels.some(c=>!['linkedin','website','interviews','partner','direct_sales'].includes(c)))fail('FORGE distribution uses LinkedIn only. Website conversion, interviews, referral partners and pilot sales remain valid measurements.');
  const thesis=(await versions(owner,record.id)).find(t=>t.id===data.thesisId);if(!thesis)fail('Choose a business thesis from this project.',404);
  const history=await claims(owner,record.id,'*'),sources=await evidence(owner,record.id),team=await members(owner,actor);
  if(data.responsibleId&&!team.some(m=>m.id===data.responsibleId))fail('Choose an active member of this company.');
  const linkedClaims=data.claims.map(ref=>{const item=history.find(c=>c.id===ref.id&&c.version===ref.version&&c.thesisId===thesis.id);if(!item)fail('Claim version not found in this project thesis.',404);return item;});
  const linkedEvidence=data.evidence.map(id=>{const item=sources.find(e=>e.id===id);if(!item)fail('Evidence not found in this project.',404);return item;});
  if(data.candidateId!==null&&!(await candidates(owner,record.id)).some(c=>c.id===data.candidateId))fail('Choose a saved candidate from this project.',404);
  const snapshot={thesis,claims:linkedClaims,evidence:linkedEvidence,planHash:planHash(data),capturedAt:at};if(Buffer.byteLength(JSON.stringify(snapshot))>100000)fail('Link fewer evidence records to keep the captured test context readable.',413);return snapshot;
 }
 const append=(id,version,status,data,context,started,ended,actor,at,guard,args)=>st(`INSERT INTO market_experiment_versions(experiment_id,version,status,data_json,context_json,started_at,ended_at,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`,id,version,status,JSON.stringify(data),JSON.stringify(context),started,ended,actor,at,...args);
 async function handle(request,owner,record,suffix,actor){
  const route=/^knowledge\/experiments(?:\/([a-f0-9-]{36})(?:\/(.*))?)?$/i.exec(suffix);if(!route)fail('Experiment route not found.',404);const id=route[1],sub=route[2]||'',saved=id?await rows(owner,record.id,id):[],e=saved[0]?decodeExperiment(saved[0]):null;if(id&&!e)fail('Experiment not found in this project.',404);
  if(request.method==='GET'){
   if(!id)return json(await context(owner,record,actor));
   if(sub.startsWith('interviews'))return interviews.handle(request,owner,record,e,actor,sub);
   const conclusion=await one('SELECT * FROM market_conclusions WHERE experiment_id=?',id);
   if(sub==='sources')return json({items:await results.catalogue(owner,record.id)});
   if(sub==='results')return json(conclusion?{...JSON.parse(conclusion.result_json),frozen:true,decisionId:conclusion.decision_id,evidenceId:conclusion.evidence_id,outcome:conclusion.outcome}:await results.calculate(owner,record.id,e));
   if(sub&&sub!=='export')fail('Experiment view not found.',404);
   return json({revision:await revision(owner,record.id),experiment:e,versions:saved.map(decodeExperiment),results:conclusion?{...JSON.parse(conclusion.result_json),frozen:true,decisionId:conclusion.decision_id,evidenceId:conclusion.evidence_id,outcome:conclusion.outcome}:await results.calculate(owner,record.id,e),interviews:(await interviews.rows(owner,record.id,id,actor)).map(interviews.decode),notice:'Export includes only interviews visible to the requesting user. Shared conclusions exclude raw interview notes. Previous experiment versions and concluded results are retained.'});
  }
  if(request.method!=='POST')fail('Experiment action is not supported.',405);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail('Use JSON for experiment changes.',415);const raw=await request.text();if(Buffer.byteLength(raw)>60000)fail('Experiment input is too large.',413);let b;try{b=JSON.parse(raw);}catch{fail('Enter valid experiment JSON.');}
  if(sub.startsWith('interviews'))return interviews.handle(request,owner,record,e,actor,sub,b);
  return change(owner,record,b,suffix,actor,async(guard,args,at)=>{
   if(e&&['completed','cancelled'].includes(e.status))fail('This experiment is closed. Create a new test for further work.',409);
   if(!id||sub==='versions'){
    fields(b,['requestId','expectedRevision','data']);const data=plan(b.data);let captured;if(e&&e.status!=='draft'){if(planHash(data)!==e.context.planHash)fail('The tested hypothesis and criteria are frozen. Create a new experiment for a different test.',409);if(data.responsibleId&&!(await members(owner,actor)).some(m=>m.id===data.responsibleId))fail('Choose an active member of this company.');captured=e.context;}else captured=await capture(owner,record,actor,data,at);
    if(saved.length>=100||!id&&(await rows(owner,record.id)).length>=100)fail('Experiment history capacity reached. Existing tests remain readable.',422);
    const eid=id||b.requestId,version=(e?.version||0)+1,queries=[];if(!id)queries.push(st(`INSERT INTO market_experiments(id,owner_id,business_id) SELECT ?,?,? WHERE ${guard}`,eid,owner,record.id,...args));queries.push(append(eid,version,e?.status||'draft',data,captured,e?.startedAt||null,null,actor,at,guard,args));return {queries,result:{id:eid,version}};
   }
   if(sub==='status'){
    fields(b,['requestId','expectedRevision','status','reason']);const transitions={draft:['active','cancelled'],active:['paused','cancelled'],paused:['active','cancelled']};if(!transitions[e.status]?.includes(b.status))fail('Choose a valid experiment transition.');const reason=text(b.reason,'status reason',1000,5);let context=e.context,started=e.startedAt;
    if(b.status==='active'&&!started){if(e.data.deadline<today(at))fail('Update the deadline before starting this test.');context={...await capture(owner,record,actor,e.data,at),testedVersion:e.version+1};started=at;}
    context={...context,statusReason:reason};return {queries:[append(id,e.version+1,b.status,e.data,context,started,b.status==='cancelled'?at:null,actor,at,guard,args)],result:{id,version:e.version+1}};
   }
   if(sub==='sources'){
    fields(b,['requestId','expectedRevision','kind','sourceId']);const source=(await results.catalogue(owner,record.id)).find(s=>s.kind===b.kind&&s.id===b.sourceId);if(!source)fail('Choose a current source from this project.',404);if(e.data.candidateId!==null&&e.data.candidateId!==source.candidateId)fail('This source belongs to another candidate.');if((await one('SELECT COUNT(*) n FROM market_source_links WHERE experiment_id=?',id)).n>=100)fail('Keep at most 100 attributed sources per experiment.',422);
    return {queries:[st(`INSERT INTO market_source_links(id,experiment_id,kind,source_id,context_json,actor_id,created_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`,b.requestId,id,source.kind,source.id,JSON.stringify(source),actor,at,...args)],result:{id:b.requestId}};
   }
   const exclusion=/^sources\/([a-f0-9-]{36})\/exclude$/i.exec(sub);if(exclusion){fields(b,['requestId','expectedRevision','reason']);const reason=text(b.reason,'exclusion reason',1000,10);if(!await one('SELECT id FROM market_source_links WHERE id=? AND experiment_id=? AND excluded_at IS NULL',exclusion[1],id))fail('Active source link not found.',404);return {queries:[st(`UPDATE market_source_links SET excluded_at=?,exclude_reason=? WHERE id=? AND experiment_id=? AND ${guard}`,at,reason,exclusion[1],id,...args)],result:{id:exclusion[1]}};}
   if(sub==='observations'){
    fields(b,['requestId','expectedRevision','value','observedOn','note','evidenceId']);if(!e.startedAt)fail('Start the experiment before recording a measurement.');if(!Number.isSafeInteger(b.value)||b.value<0||b.value>1000000000)fail('Use a nonnegative integer observation.');const date=day(b.observedOn);if(!date||date<today(e.startedAt)||date>today(at))fail('Use an observation date within the test window.');const note=text(b.note,'measurement method and limitations',3000,20);if(b.evidenceId&&!(await evidence(owner,record.id)).some(x=>x.id===b.evidenceId))fail('Evidence not found in this project.',404);if((await one('SELECT COUNT(*) n FROM market_observations WHERE experiment_id=?',id)).n>=500)fail('Observation capacity reached.',422);
    return {queries:[st(`INSERT INTO market_observations(id,experiment_id,value,observed_on,note,evidence_id,actor_id,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,b.requestId,id,b.value,date,note,b.evidenceId||null,actor,at,...args)],result:{id:b.requestId}};
   }
   if(sub==='conclude'){
    fields(b,['requestId','expectedRevision','fingerprint','outcome','rationale','risks','nextAction','responsibleId','reviewOn','acknowledgeGaps']);if(!e.startedAt)fail('Start the experiment before recording its conclusion.');if(!Object.hasOwn(outcomeChoice,b.outcome))fail('Choose a conclusion.');const result=await results.calculate(owner,record.id,e);if(result.fingerprint!==b.fingerprint)fail('Results changed since your review. Refresh and review them again.',409);if(result.gaps.length&&b.acknowledgeGaps!==true)fail('Acknowledge missing or changed data before concluding.');
    if((await evidence(owner,record.id)).length>=200)fail('Evidence capacity reached.',422);const evidenceId=randomUUID(),source={id:evidenceId,kind:'experiment_record',title:'Experiment conclusion · '+e.data.title,url:'',excerpt:JSON.stringify({hypothesis:e.data.hypothesis,criteria:result.criteria,baseline:result.baseline,status:result.status}),observedOn:today(at),limitations:text(b.risks,'risks and unknowns',1500,10),actorId:actor,savedAt:at,sourceType:'other',publicationYear:null,region:'',unit:'experiment',sourceRef:{experimentId:id,testedVersion:e.context.testedVersion}};
    const decision={requestId:b.requestId,expectedRevision:b.expectedRevision,thesisId:e.data.thesisId,status:'decided',title:'Experiment: '+e.data.title,question:'What should we do after testing: '+e.data.hypothesis.slice(0,1800),options,choice:outcomeChoice[b.outcome],rationale:b.rationale,risks:b.risks,nextAction:b.nextAction,responsibleId:b.responsibleId,reviewOn:b.reviewOn,claims:e.data.claims,evidence:[{id:evidenceId,relation:'context',reason:'Owner-reviewed results and limitations of the completed experiment.'}],outputRefs:[],changeReason:'Experiment concluded with a recorded team decision.'};
    const prepared=await decisions.prepare(owner,record,actor,decision,null,guard,args,at,[source]);
    const frozen={...result,window:{...result.window,endedAt:at},concludedAt:at};return {precondition:result.dependency,queries:[st(`INSERT INTO project_evidence(id,owner_id,business_id,kind,title,url,excerpt,observed_on,limitations,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,source.id,owner,record.id,source.kind,source.title,source.url,source.excerpt,source.observedOn,source.limitations,actor,at,...args),st(`INSERT INTO project_evidence_details(evidence_id,source_type,region,unit,source_ref_json) SELECT ?,'other','','experiment',? WHERE ${guard}`,evidenceId,JSON.stringify(source.sourceRef),...args),...prepared.queries,st(`INSERT INTO market_conclusions(id,experiment_id,tested_version,outcome,result_json,decision_id,evidence_id,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`,b.requestId,id,e.context.testedVersion,b.outcome,JSON.stringify(frozen),prepared.result.id,evidenceId,actor,at,...args),append(id,e.version+1,'completed',e.data,e.context,e.startedAt,at,actor,at,guard,args)],result:{id,decisionId:prepared.result.id,evidenceId}};
   }
   fail('Experiment action not found.',404);
  });
 }
 return {handle};
}
