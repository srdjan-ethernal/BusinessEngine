import {createHash,randomUUID} from 'node:crypto';
import {CALCULATOR_VERSION,INPUTS,SCENARIOS,ORIGINS,LIMITATIONS,exactFields,validateFinanceModel,computeFinance,financeCsv} from './finance-model.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export function createProjectFinance({db,now=Date.now}){
 const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results||[];
 const decode=row=>({version:row.version,data:JSON.parse(row.data_json),result:JSON.parse(row.result_json),capturedContext:JSON.parse(row.context_json),changeReason:row.change_reason,actorId:row.actor_id,savedAt:row.saved_at});
 async function rows(owner,id,version){return all('SELECT * FROM project_finance_versions WHERE owner_id=? AND business_id=?'+(version?' AND version=?':'')+' ORDER BY version DESC LIMIT 1',owner,id,...(version?[version]:[]));}
 async function context(owner,record){
  const theses=(await all('SELECT id,version,data_json FROM project_theses WHERE owner_id=? AND business_id=? ORDER BY version DESC',owner,record.id)).map(t=>({id:t.id,version:t.version,data:JSON.parse(t.data_json)}));
  const saved=await all('SELECT stage,provider,generated_at,ideas_json FROM stage_outputs WHERE owner_id=? AND business_id=? ORDER BY stage',owner,record.id),candidates=[];
  for(const output of saved)for(const idea of JSON.parse(output.ideas_json))if(Number.isSafeInteger(idea.id)&&!candidates.some(c=>c.id===idea.id))candidates.push({id:idea.id,name:String(idea.name||'Candidate '+idea.id),stage:output.stage,provider:output.provider,generatedAt:output.generated_at,financials:idea.plan?.financials||null});
  return {theses,candidates};
 }
 async function input(request){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'Use JSON for financial model input.');
  const raw=await request.text();if(Buffer.byteLength(raw)>25000)fail(413,'Keep this model and its source notes below 25 KB.');
  try{return JSON.parse(raw);}catch{fail(400,'Enter valid financial model JSON.');}
 }
 async function handle(request,owner,record,suffix,actorId){
  const match=/^finance(?:\/(preview|versions|export)(?:\/([1-9]\d{0,2}))?)?$/.exec(suffix);if(!match)fail(404,'Financial model route not found.');
  const action=match[1]||'',version=match[2]?Number(match[2]):null;
  if(request.method==='GET'){
   if(!action){const history=await all("SELECT version,saved_at AS savedAt,actor_id AS actorId,change_reason AS changeReason,json_extract(data_json,'$.title') AS title FROM project_finance_versions WHERE owner_id=? AND business_id=? ORDER BY version DESC",owner,record.id),saved=history.length?await rows(owner,record.id,history[0].version):[],refs=await context(owner,record);return json({schema:1,project:{id:record.id,name:record.params.name,archived:!!record.archivedAt},revision:history[0]?.version||0,current:saved[0]?decode(saved[0]):null,versions:history,context:refs,definitions:INPUTS,scenarios:SCENARIOS,origins:ORIGINS,calculatorVersion:CALCULATOR_VERSION,limitations:LIMITATIONS});}
   if(action==='versions'&&version||action==='export'&&!version){
    const url=new URL(request.url),requested=action==='export'?url.searchParams.get('version'):String(version);if(requested!==null&&!/^[1-9]\d{0,2}$/.test(requested))fail(400,'Choose a saved financial version.');
    const saved=(await rows(owner,record.id,requested?Number(requested):null))[0];if(!saved)fail(404,'Financial model version not found in this project.');const snapshot=decode(saved);
    if(action==='export'){
     const format=url.searchParams.get('format')||'json';if(!['json','csv'].includes(format))fail(400,'Choose JSON or CSV export.');
     if(format==='csv')return json({filename:'FORGE-finance-'+record.id+'-v'+snapshot.version+'.csv',csv:financeCsv(snapshot)});
     return json({application:'FORGE BusinessEngine',schema:1,exportedAt:now(),project:{id:record.id,name:snapshot.capturedContext.projectName},...snapshot,definitions:INPUTS,notice:'Saved assumptions and computed projections only. No raw provider logs, contact records or actual Sales receipts are included.'});
    }
    return json(snapshot);
   }
   fail(405,'Financial read is not supported.');
  }
  if(request.method!=='POST'||version||!['preview','versions'].includes(action))fail(405,'Financial action is not supported.');
  const body=await input(request);
  if(action==='preview'){exactFields(body,['data'],'preview');const data=validateFinanceModel(body.data);return json({data,result:computeFinance(data),notice:'Unsaved preview. No AI call, payment or Sales change is made.'});}
  exactFields(body,['requestId','expectedRevision','data','changeReason'],'save');
  if(typeof body.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=200)fail(400,'Use a stable request ID and current financial model revision (maximum 200 retained versions).');
  if(typeof body.changeReason!=='string'||body.changeReason.trim().length<5||body.changeReason.length>1000)fail(400,'Record why these assumptions changed.');
  const data=validateFinanceModel(body.data),reason=body.changeReason.trim(),actor=actorId||owner,hash=digest({data,reason,actor});
  const replay=await one('SELECT version,payload_hash FROM project_finance_versions WHERE owner_id=? AND business_id=? AND request_id=?',owner,record.id,body.requestId);
  if(replay){if(replay.payload_hash!==hash)fail(409,'This save ID was used for different financial assumptions.');return json({version:replay.version,reused:true});}
  if(record.archivedAt)fail(409,'Restore the project before saving a financial model.');
  const refs=await context(owner,record),thesis=data.thesisId?refs.theses.find(t=>t.id===data.thesisId):null,candidate=data.candidateId?refs.candidates.find(c=>c.id===data.candidateId):null;
  if(data.thesisId&&!thesis||data.candidateId&&!candidate)fail(404,'Choose a thesis and candidate from this project.');
  const result=computeFinance(data),captured={projectName:record.params.name,thesis,candidate:candidate?{id:candidate.id,name:candidate.name,stage:candidate.stage,provider:candidate.provider,generatedAt:candidate.generatedAt}:null,capturedAt:now()},token=randomUUID(),next=body.expectedRevision+1;
  const guard='EXISTS(SELECT 1 FROM project_finance WHERE owner_id=? AND business_id=? AND mutation_token=?)';
  let updates;try{updates=await db.batch([
   st("INSERT INTO project_finance(owner_id,business_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0) ON CONFLICT DO NOTHING",owner,record.id,owner,record.id),
   st("UPDATE project_finance SET revision=revision+1,mutation_token=? WHERE owner_id=? AND business_id=? AND revision=? AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0)",token,owner,record.id,body.expectedRevision,owner,record.id),
   st(`INSERT INTO project_finance_versions(owner_id,business_id,version,request_id,payload_hash,data_json,result_json,context_json,change_reason,actor_id,saved_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,owner,record.id,next,body.requestId,hash,JSON.stringify(data),JSON.stringify(result),JSON.stringify(captured),reason,actor,now(),owner,record.id,token)
  ]);}catch(e){if(/UNIQUE constraint failed/.test(e.message))fail(409,'Financial assumptions changed. Refresh before saving.');throw e;}
  if(!updates[1].meta?.changes){const r=await one('SELECT version,payload_hash FROM project_finance_versions WHERE owner_id=? AND business_id=? AND request_id=?',owner,record.id,body.requestId);if(r?.payload_hash===hash)return json({version:r.version,reused:true});fail(409,'Financial assumptions changed or the project was archived. Refresh before saving.');}
  return json({version:next},201);
 }
 return {handle};
}
