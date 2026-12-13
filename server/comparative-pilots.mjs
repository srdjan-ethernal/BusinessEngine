import {createHash,randomUUID} from 'node:crypto';
import {PILOT_CASES,PILOT_CRITERIA,PILOT_RUBRIC} from './pilot-protocol.mjs';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(canonical(value))).digest('hex');
export function createComparativePilots({db,now=Date.now}){
 const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results||[];
 const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
 const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 function text(value,label,min=0,max=2000){if(typeof value!=='string'||value.trim().length<min||value.length>max)fail(400,'Enter a valid '+label+'.');return value.trim();}
 function fields(body,allowed){if(Object.keys(body).some(k=>!allowed.includes(k)))fail(400,'Unsupported pilot fields.');}
 const minutes=value=>value===null||Number.isSafeInteger(value)&&value>=0&&value<=1000000;
 const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
 async function body(request){if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'Use JSON for pilot changes.');const raw=await request.text();if(Buffer.byteLength(raw)>800000)fail(413,'Pilot input is too large.');try{const b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b;}catch{fail(400,'Enter valid pilot data.');}}
 async function owned(owner,business,id){const row=await one('SELECT * FROM comparative_pilots WHERE owner_id=? AND business_id=? AND id=?',owner,business,id);if(!row)fail(404,'Comparative pilot not found.');return row;}
 async function snapshot(pilot,mode,actor,includeText=false){
  const cases=await all('SELECT c.id,c.case_key AS caseKey,c.title,c.current_version AS currentVersion,b.brief,b.sharing_allowed AS sharingAllowed,b.created_at AS savedAt FROM comparative_cases c JOIN comparative_briefs b ON b.case_id=c.id AND b.version=c.current_version WHERE c.pilot_id=? ORDER BY c.case_key',pilot.id);
  const briefs=await all('SELECT b.case_id AS caseId,b.version,b.brief,b.sharing_allowed AS sharingAllowed,b.created_at AS savedAt,b.actor_id AS actorId FROM comparative_briefs b JOIN comparative_cases c ON c.id=b.case_id WHERE c.pilot_id=? ORDER BY b.case_id,b.version',pilot.id);
  const rawTools=await all('SELECT id,name,version,alias FROM comparative_tools WHERE pilot_id=? ORDER BY alias',pilot.id);
  const rawEntries=await all(`SELECT e.id,e.case_id AS caseId,e.case_version AS caseVersion,e.tool_id AS toolId,e.version,e.output_hash AS outputHash,e.provenance,e.produced_on AS producedOn,e.source_notes AS sourceNotes,e.active_minutes AS activeMinutes,e.elapsed_minutes AS elapsedMinutes,e.cost_cents AS costCents,e.cost_currency AS costCurrency,e.cost_kind AS costKind,e.cost_source AS costSource,e.created_at AS savedAt${includeText?',e.output_text AS outputText':''} FROM comparative_entries e WHERE e.pilot_id=? ORDER BY e.created_at,e.rowid`,pilot.id);
  const reviews=await all('SELECT r.id,r.entry_id AS entryId,r.actor_id AS actorId,r.version,r.ratings_json AS ratingsJson,r.review_mode AS reviewMode,r.active_minutes AS activeMinutes,r.created_at AS savedAt FROM comparative_reviews r JOIN comparative_entries e ON e.id=r.entry_id WHERE e.pilot_id=? AND r.version=(SELECT MAX(x.version) FROM comparative_reviews x WHERE x.entry_id=r.entry_id AND x.actor_id=r.actor_id) ORDER BY r.created_at,r.rowid',pilot.id);
  const entries=rawEntries.map(e=>({...e,toolAlias:rawTools.find(t=>t.id===e.toolId)?.alias||'Unknown',currentBrief:cases.some(c=>c.id===e.caseId&&c.currentVersion===e.caseVersion),...(mode==='blind'?{sourceNotes:undefined}:{}),reviewCount:reviews.filter(r=>r.entryId===e.id).length}));
  const tools=mode==='blind'?rawTools.map(t=>({id:t.id,alias:t.alias})):rawTools;
  const visibleReviews=reviews.map(r=>mode==='blind'&&r.actorId!==actor?{entryId:r.entryId,reviewMode:r.reviewMode,savedAt:r.savedAt}:({...r,ratings:JSON.parse(r.ratingsJson),ratingsJson:undefined}));
  const reports=await all('SELECT id,version,pilot_revision AS pilotRevision,created_at AS savedAt FROM comparative_reports WHERE pilot_id=? ORDER BY version DESC',pilot.id);
  const coverage=coverageFor(cases,rawTools,entries,reviews);
  return {pilot:{id:pilot.id,name:pilot.name,revision:pilot.revision,createdAt:pilot.created_at},mode,cases,briefs,tools,entries,reviews:visibleReviews,reports,coverage,criteria:PILOT_CRITERIA,rubric:PILOT_RUBRIC,
   notice:'User-recorded comparative pilot. Blind mode hides the tool mapping and other reviewers’ ratings, but output text or prior knowledge may reveal origin. Company members can open either view; use independent reviewers where practical. No external AI, competitor trial, publication or message is run here.'};
 }
 function coverageFor(cases,tools,entries,reviews){
  const latest=[];
  for(const c of cases)for(const tool of tools){const e=entries.filter(e=>e.caseId===c.id&&e.caseVersion===c.currentVersion&&e.toolId===tool.id).sort((a,b)=>b.version-a.version)[0];if(e)latest.push(e);}
  const comparableTools=tools.filter(tool=>cases.length===3&&cases.every(c=>latest.some(e=>e.caseId===c.id&&e.toolId===tool.id&&reviews.some(r=>r.entryId===e.id))));
  const gaps=[];
  if(comparableTools.length<2)gaps.push('At least two tool versions need their latest output reviewed against all three current brief versions.');
  for(const c of cases){const available=latest.filter(e=>e.caseId===c.id);gaps.push(...available.filter(e=>!reviews.some(r=>r.entryId===e.id)).map(e=>c.title+' / '+e.toolAlias+': latest output has no review.'));}
  return {ready:comparableTools.length>=2,comparableToolIds:comparableTools.map(t=>t.id),latestEntryIds:latest.map(e=>e.id),gaps};
 }
 async function change(pilot,b,kind,actor,build){
  if(!uuid(b.requestId))fail(400,'Use a stable pilot request ID.');
  const {expectedRevision,...payload}=b,digest=hash({kind,actor,payload}),previous=await one('SELECT payload_hash,result_json FROM comparative_mutations WHERE pilot_id=? AND id=?',pilot.id,b.requestId);
  if(previous){if(previous.payload_hash!==digest)fail(409,'This request ID belongs to different pilot data.');return json({...JSON.parse(previous.result_json),reused:true});}
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==pilot.revision)fail(409,'This pilot changed. Refresh it before saving.');
  const token=randomUUID(),at=now(),guard='EXISTS(SELECT 1 FROM comparative_pilots WHERE id=? AND mutation_token=?)',args=[pilot.id,token];
  const {queries,result}=await build(guard,args,at);
  const changes=await db.batch([st("UPDATE comparative_pilots SET revision=revision+1,mutation_token=?,updated_at=? WHERE id=? AND owner_id=? AND business_id=? AND revision=? AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0)",token,at,pilot.id,pilot.owner_id,pilot.business_id,expectedRevision,pilot.owner_id,pilot.business_id),...queries,st(`INSERT INTO comparative_mutations(pilot_id,id,payload_hash,result_json,created_at) SELECT ?,?,?,?,? WHERE ${guard}`,pilot.id,b.requestId,digest,JSON.stringify(result),at,...args)]);
  if(!changes[0].meta?.changes)fail(409,'The pilot changed or the project was archived. Refresh before saving.');
  return json(result,201);
 }
 async function create(owner,record,b,actor){
  fields(b,['requestId','name']);if(!uuid(b.requestId))fail(400,'Use a stable pilot request ID.');const name=text(b.name,'pilot name',3,120),existing=await one('SELECT * FROM comparative_pilots WHERE id=?',b.requestId);
  if(existing){if(existing.owner_id!==owner||existing.business_id!==record.id||existing.name!==name)fail(409,'This pilot request ID is already in use.');return json({pilot:{id:existing.id,name:existing.name,revision:existing.revision},reused:true});}
  if((await one('SELECT COUNT(*) n FROM comparative_pilots WHERE owner_id=? AND business_id=?',owner,record.id)).n>=20)fail(422,'Keep at most 20 comparative pilots per project.');
  const id=b.requestId,token=randomUUID(),at=now(),guard='EXISTS(SELECT 1 FROM comparative_pilots WHERE id=? AND mutation_token=?)',args=[id,token],queries=[];
  for(const template of PILOT_CASES){const caseId=randomUUID();queries.push(st(`INSERT INTO comparative_cases(id,pilot_id,case_key,title) SELECT ?,?,?,? WHERE ${guard}`,caseId,id,template.key,template.title,...args),st(`INSERT INTO comparative_briefs(case_id,version,brief,sharing_allowed,created_at,actor_id) SELECT ?,1,?,0,?,? WHERE ${guard}`,caseId,template.brief,at,actor,...args));}
  const saved=await db.batch([st("INSERT INTO comparative_pilots(id,owner_id,business_id,name,mutation_token,created_at,updated_at,actor_id) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0) AND (SELECT COUNT(*) FROM comparative_pilots WHERE owner_id=? AND business_id=?)<20 ON CONFLICT(id) DO NOTHING",id,owner,record.id,name,token,at,at,actor,owner,record.id,owner,record.id),...queries]);
  if(!saved[0].meta?.changes){const old=await one('SELECT name FROM comparative_pilots WHERE id=? AND owner_id=? AND business_id=?',id,owner,record.id);if(old?.name===name)return json({pilot:{id,name},reused:true});fail(409,'Project no longer accepts this pilot.');}return json({pilot:{id,name,revision:1}},201);
 }
 async function handle(request,owner,record,suffix,actorId){
  const actor=actorId||owner,url=new URL(request.url),mode=url.searchParams.get('mode')||'blind';if(!['blind','operator'].includes(mode))fail(400,'Choose blind or operator mode.');
  if(suffix==='pilots'){
   if(request.method==='GET')return json({pilots:await all('SELECT id,name,revision,created_at AS createdAt FROM comparative_pilots WHERE owner_id=? AND business_id=? ORDER BY created_at DESC,id',owner,record.id),criteria:PILOT_CRITERIA,templates:PILOT_CASES,rubric:PILOT_RUBRIC});
   if(request.method==='POST'){if(record.archivedAt)fail(409,'Restore the project before changing a pilot.');return create(owner,record,await body(request),actor);}fail(405,'Pilot action is not supported.');
  }
  const match=/^pilots\/([a-f0-9-]{36})(?:\/(.*))?$/i.exec(suffix);if(!match||!uuid(match[1]))fail(404,'Pilot not found.');const pilot=await owned(owner,record.id,match[1]),path=match[2]||'';
  if(request.method==='GET'){
   if(!path)return json(await snapshot(pilot,mode,actor));
   if(path==='export')return json({application:'BusinessEngine',exportedAt:now(),...(await snapshot(pilot,mode,actor,true))});
   let item;
   if((item=/^entries\/([a-f0-9-]{36})$/i.exec(path))){const data=await snapshot(pilot,mode,actor),entry=data.entries.find(e=>e.id===item[1]);if(!entry)fail(404,'Pilot output not found.');const output=await one('SELECT output_text FROM comparative_entries WHERE pilot_id=? AND id=?',pilot.id,entry.id);return json({entry:{...entry,outputText:output.output_text},ownReview:data.reviews.filter(r=>r.entryId===entry.id&&r.actorId===actor).sort((a,b)=>b.version-a.version)[0]||null,criteria:PILOT_CRITERIA,notice:data.notice});}
   if((item=/^reports\/([a-f0-9-]{36})(?:\/(markdown))?$/i.exec(path))){const report=await one('SELECT * FROM comparative_reports WHERE pilot_id=? AND id=?',pilot.id,item[1]);if(!report)fail(404,'Pilot report not found.');if(mode!=='operator')fail(409,'Reports reveal tool identities. Switch to operator mode to open this report.');if(item[2])return new Response(reportMarkdown(JSON.parse(report.snapshot_json)),{headers:{'Content-Type':'text/markdown; charset=utf-8','Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="BusinessEngine-comparison-${pilot.id}-v${report.version}.md"`,'X-Content-Type-Options':'nosniff'}});return json({report:JSON.parse(report.snapshot_json)});}
   fail(404,'Pilot resource not found.');
  }
  if(request.method!=='POST')fail(405,'Pilot action is not supported.');if(record.archivedAt)fail(409,'Restore this project before changing a pilot.');const b=await body(request);
  return change(pilot,b,path,actor,async(guard,args,at)=>{
   if(path==='tools'){
    fields(b,['requestId','expectedRevision','name','version']);const name=text(b.name,'tool name',2,100),version=text(b.version,'tool/model version',1,120),count=(await one('SELECT COUNT(*) n FROM comparative_tools WHERE pilot_id=?',pilot.id)).n;if(count>=12)fail(422,'Use at most 12 tool versions in one pilot.');if(await one('SELECT id FROM comparative_tools WHERE pilot_id=? AND lower(name)=lower(?) AND lower(version)=lower(?)',pilot.id,name,version))fail(409,'This tool version is already registered.');const id=randomUUID(),alias='Tool '+String.fromCharCode(65+count);return {queries:[st(`INSERT INTO comparative_tools(id,pilot_id,name,version,alias,created_at,actor_id) SELECT ?,?,?,?,?,?,? WHERE ${guard}`,id,pilot.id,name,version,alias,at,actor,...args)],result:{id,alias}};
   }
   let item;
   if((item=/^cases\/([a-f0-9-]{36})\/versions$/i.exec(path))){fields(b,['requestId','expectedRevision','brief','sharingAllowed']);const c=await one('SELECT * FROM comparative_cases WHERE pilot_id=? AND id=?',pilot.id,item[1]);if(!c)fail(404,'Pilot case not found.');const brief=text(b.brief,'comparison brief',100,16000);if(typeof b.sharingAllowed!=='boolean')fail(400,'Record whether this brief may be shared with the selected services.');const version=c.current_version+1;if(version>25)fail(422,'Use a new pilot after 25 versions of one brief.');return {queries:[st(`INSERT INTO comparative_briefs(case_id,version,brief,sharing_allowed,created_at,actor_id) SELECT ?,?,?,?,?,? WHERE ${guard}`,c.id,version,brief,b.sharingAllowed?1:0,at,actor,...args),st(`UPDATE comparative_cases SET current_version=? WHERE id=? AND ${guard}`,version,c.id,...args)],result:{id:c.id,version}};}
   if(path==='entries'){
    fields(b,['requestId','expectedRevision','caseId','caseVersion','toolId','outputText','sourceNotes','provenance','producedOn','activeMinutes','elapsedMinutes','costCents','costCurrency','costKind','costSource','briefMatched']);
    const c=await one('SELECT c.*,b.sharing_allowed FROM comparative_cases c JOIN comparative_briefs b ON b.case_id=c.id AND b.version=c.current_version WHERE c.pilot_id=? AND c.id=?',pilot.id,b.caseId);if(!c||c.current_version!==b.caseVersion)fail(409,'Use the current saved brief version.');if(!c.sharing_allowed||b.briefMatched!==true)fail(422,'Review sharing permission and confirm the exact brief version used for this output.');if(!await one('SELECT id FROM comparative_tools WHERE pilot_id=? AND id=?',pilot.id,b.toolId))fail(404,'Pilot tool not found.');
    const output=text(b.outputText,'output text',100,220000),source=text(b.sourceNotes,'output provenance',10,2000);if(Buffer.byteLength(output)>600000)fail(413,'Use at most 600 KB of output text.');if(!['real_provider','controlled_test','manual_copy'].includes(b.provenance)||!validDate(b.producedOn)||!minutes(b.activeMinutes)||!minutes(b.elapsedMinutes))fail(400,'Record output provenance, date and valid active/elapsed minutes (or null when unknown).');
    if(!['unknown','estimate','invoice'].includes(b.costKind)||typeof b.costSource!=='string'||b.costSource.length>1000||b.costKind==='unknown'&&(b.costCents!==null||b.costCurrency!==null)||b.costKind!=='unknown'&&(!Number.isSafeInteger(b.costCents)||b.costCents<0||b.costCents>1000000000||!['USD','EUR','GBP','RSD'].includes(b.costCurrency)||b.costSource.trim().length<5))fail(400,'Separate unknown cost from a sourced estimate or user-recorded invoice amount.');
    const total=await one('SELECT COUNT(*) n,COALESCE(SUM(length(CAST(output_text AS BLOB))),0) bytes FROM comparative_entries WHERE pilot_id=?',pilot.id);if(total.n>=36||total.bytes+Buffer.byteLength(output)>8*1024*1024)fail(422,'This pilot reached its saved-output allowance (36 outputs / 8 MB). Create another pilot for additional trials.');
    const id=randomUUID(),version=(await one('SELECT COALESCE(MAX(version),0)+1 v FROM comparative_entries WHERE case_id=? AND case_version=? AND tool_id=?',c.id,c.current_version,b.toolId)).v;
    return {queries:[st(`INSERT INTO comparative_entries(id,pilot_id,case_id,case_version,tool_id,version,output_text,output_hash,source_notes,provenance,produced_on,active_minutes,elapsed_minutes,cost_cents,cost_currency,cost_kind,cost_source,created_at,actor_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard}`,id,pilot.id,c.id,c.current_version,b.toolId,version,output,hash(output),source,b.provenance,b.producedOn,b.activeMinutes,b.elapsedMinutes,b.costCents,b.costCurrency,b.costKind,b.costSource.trim(),at,actor,...args)],result:{id,version}};
   }
   if((item=/^entries\/([a-f0-9-]{36})\/reviews$/i.exec(path))){fields(b,['requestId','expectedRevision','ratings','reviewMode','activeMinutes','blindDeclared']);const entry=await one('SELECT id FROM comparative_entries WHERE pilot_id=? AND id=?',pilot.id,item[1]);if(!entry)fail(404,'Pilot output not found.');if(!['blind','open'].includes(b.reviewMode)||b.reviewMode==='blind'&&b.blindDeclared!==true||!minutes(b.activeMinutes))fail(400,'Record the review condition and active review minutes.');
    if(!Array.isArray(b.ratings)||b.ratings.length!==PILOT_CRITERIA.length||new Set(b.ratings.map(r=>r?.criterion)).size!==PILOT_CRITERIA.length)fail(400,'Rate all six criteria once.');const ratings=PILOT_CRITERIA.map(c=>{const r=b.ratings.find(r=>r?.criterion===c.id);if(!r||Object.keys(r).some(k=>!['criterion','score','reason'].includes(k))||!Number.isInteger(r.score)||r.score<0||r.score>5)fail(400,'Use criterion scores from 0 to 5.');return {criterion:c.id,score:r.score,reason:text(r.reason,'criterion reasoning',10,1500)};});const id=randomUUID(),version=(await one('SELECT COALESCE(MAX(version),0)+1 v FROM comparative_reviews WHERE entry_id=? AND actor_id=?',entry.id,actor)).v;if(version>25)fail(422,'This reviewer has saved 25 versions for this output. Start a new trial for further review.');return {queries:[st(`INSERT INTO comparative_reviews(id,entry_id,actor_id,version,ratings_json,review_mode,active_minutes,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,id,entry.id,actor,version,JSON.stringify(ratings),b.reviewMode,b.activeMinutes,at,...args)],result:{id,version}};
   }
   if(path==='reports'){
    fields(b,['requestId','expectedRevision','findings','developmentDecisions','limitations']);const findings=text(b.findings,'comparison findings',40,12000),decisions=text(b.developmentDecisions,'development decisions',40,12000),limitations=text(b.limitations,'comparison limitations',30,12000),data=await snapshot(pilot,'operator',actor);if(!data.coverage.ready)fail(409,data.coverage.gaps[0]);
    const selected=data.entries.filter(e=>data.coverage.latestEntryIds.includes(e.id)&&data.coverage.comparableToolIds.includes(e.toolId)),reviews=data.reviews.filter(r=>selected.some(e=>e.id===r.entryId)),tools=data.tools.filter(t=>data.coverage.comparableToolIds.includes(t.id));
    const summary=tools.map(tool=>{
     const entries=selected.filter(e=>e.toolId===tool.id),ratings=reviews.filter(r=>entries.some(e=>e.id===r.entryId));
     return {...tool,outputs:entries.length,reviewCount:ratings.length,
      criteria:PILOT_CRITERIA.map(c=>{const caseMeans=entries.map(e=>{const rr=ratings.filter(r=>r.entryId===e.id);return {caseId:e.caseId,entryId:e.id,reviews:rr.length,score:rr.reduce((n,r)=>n+r.ratings.find(r=>r.criterion===c.id).score,0)/rr.length};});return {id:c.id,label:c.label,caseMeans,meanScore:caseMeans.reduce((n,c)=>n+c.score,0)/caseMeans.length};}),
      knownActiveMinutes:entries.filter(e=>e.activeMinutes!==null).reduce((n,e)=>n+e.activeMinutes,0),unknownActiveMinutes:entries.filter(e=>e.activeMinutes===null).length,
      knownReviewMinutes:ratings.filter(r=>r.activeMinutes!==null).reduce((n,r)=>n+r.activeMinutes,0),unknownReviewMinutes:ratings.filter(r=>r.activeMinutes===null).length,
      costs:['USD','EUR','GBP','RSD'].map(currency=>({currency,
       invoiceEntries:entries.filter(e=>e.costCurrency===currency&&e.costKind==='invoice').length,
       estimateEntries:entries.filter(e=>e.costCurrency===currency&&e.costKind==='estimate').length,
       invoiceCents:entries.filter(e=>e.costCurrency===currency&&e.costKind==='invoice').reduce((n,e)=>n+e.costCents,0),
       estimateCents:entries.filter(e=>e.costCurrency===currency&&e.costKind==='estimate').reduce((n,e)=>n+e.costCents,0)})),
      unknownCosts:entries.filter(e=>e.costKind==='unknown').length};
    });
    const id=randomUUID(),version=(await one('SELECT COALESCE(MAX(version),0)+1 v FROM comparative_reports WHERE pilot_id=?',pilot.id)).v;if(version>25)fail(422,'Create a new pilot after 25 report snapshots.');const report={schema:1,id,version,name:pilot.name,pilotId:pilot.id,pilotRevision:pilot.revision+1,createdAt:at,source:'User-recorded comparison; provider identities, provenance and invoice claims are not independently verified.',rubric:PILOT_RUBRIC,cases:data.cases,tools,entries:selected,excludedEntryIds:data.entries.filter(e=>!selected.some(s=>s.id===e.id)).map(e=>e.id),coverageGaps:data.coverage.gaps,reviews,summary,findings,developmentDecisions:decisions,limitations,interpretation:'Only tool versions reviewed across all three current briefs are included. Latest output per tool and current brief version; latest review per reviewer. Each case has equal weight; its score averages the latest review per reviewer. Criterion means describe recorded judgments, not success probabilities. No automatic winner or overall score is computed. Unknown metrics are gaps. Currency totals and estimates/invoices remain separate.'};
    return {queries:[st(`INSERT INTO comparative_reports(id,pilot_id,version,pilot_revision,snapshot_json,created_at,actor_id) SELECT ?,?,?,?,?,?,? WHERE ${guard}`,id,pilot.id,version,pilot.revision+1,JSON.stringify(report),at,actor,...args)],result:{id,version}};
   }
   fail(404,'Pilot action not found.');
  });
 }
 return {handle};
}

export function reportMarkdown(report){
 const money=(cents,currency)=>currency+' '+(cents/100).toFixed(2);
 return '# '+report.name+' — comparison report v'+report.version+'\n\n'+report.source+'\n\n'+report.interpretation+'\n\n## Findings\n\n'+report.findings+'\n\n## Development decisions\n\n'+report.developmentDecisions+'\n\n## Limitations\n\n'+report.limitations+'\n\n## Protocol\n\n'+report.rubric+'\n\n'+report.cases.map(c=>'### '+c.title+' — brief v'+c.currentVersion+'\n\n'+c.brief).join('\n\n')+'\n\n## Recorded results\n\n'+report.summary.map(t=>'### '+t.alias+' — '+t.name+' / '+t.version+'\n\n'+t.criteria.map(c=>'- '+c.label+': '+c.meanScore.toFixed(2)+' / 5').join('\n')+'\n\nKnown active generation effort: '+t.knownActiveMinutes+' minutes; unknown entries: '+t.unknownActiveMinutes+'. Unknown cost entries: '+t.unknownCosts+'.\n\n'+t.costs.filter(c=>c.invoiceEntries||c.estimateEntries).map(c=>'- '+money(c.invoiceCents,c.currency)+' user-recorded invoices; '+money(c.estimateCents,c.currency)+' estimates.').join('\n')).join('\n\n')+'\n\n## Traceability\n\n'+report.entries.map(e=>'- Output '+e.id+' · '+e.toolAlias+' · brief v'+e.caseVersion+' · output v'+e.version+' · SHA-256 '+e.outputHash+' · provenance '+e.provenance).join('\n')+'\n\nReview reasons and source notes are retained in the JSON report and the authenticated pilot workspace. No paid trial or external action is triggered by this report.\n';
}
