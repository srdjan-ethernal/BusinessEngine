// Reading progress and artifacts never starts AI work or changes approvals.
export function checkpointLabel(key='') {
  if(key==='concepts')return 'Business concepts';
  let m;
  if((m=/^research:(\d+)$/.exec(key)))return `Research area ${Number(m[1])+1}`;
  if((m=/^plans:(\d+)$/.exec(key)))return `Business plan batch ${Number(m[1])+1}`;
  if((m=/^plan-research:(\d+)$/.exec(key)))return `Plan ${m[1]} · market research`;
  if((m=/^dossier:(\d+):(\d+)(?::chapter:([a-z0-9_-]+))?$/.exec(key)))return `Plan ${m[1]} · ${m[3]?'chapter '+m[3].replaceAll('_',' '):'analysis part '+(Number(m[2])+1)}`;
  if((m=/^(?:gtm|marketing):(research|strategy|assets|catalogue):(\d+)(?::existing)?$/.exec(key)))return `Candidate ${m[2]} · ${m[1]==='assets'?'website and campaign drafts':m[1]==='catalogue'?'supplied catalogue':m[1]==='strategy'?'GTM strategy':'market research'}`;
  if(/^(?:(?:gtm|marketing):)?evaluation:[a-z]+:\d+$/.test(key))return 'Selected AI role assessments';
  return null;
}

export function createProjectInsights({db,now=Date.now,knowledge=null}) {
  const stmt=(sql,...values)=>db.prepare(sql).bind(...values);
  const all=async(sql,...values)=>(await stmt(sql,...values).all()).results||[];
  const one=(sql,...values)=>stmt(sql,...values).first();
  const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  const fail=(status,message)=>{const e=new Error(message);e.status=status;throw e;};
  const source=record=>{const providers=Object.values(record.results||{}).map(r=>r.provider);if(providers.includes('simulation'))return providers.some(p=>['openai','gemini','munito','sales'].includes(p))?'mixed':'simulation';if(providers.includes('sales'))return 'owner-recorded';return record.phases.some(p=>p.live)||providers.some(p=>['openai','gemini','munito'].includes(p))?'ai-research':providers.includes('uploaded')?'provided-input':'not-started';};
  async function currentRuns(ownerId,record) {
    const ids=record.phases.map(p=>p.runId).filter(Boolean);
    if(!ids.length)return [];
    return all(`SELECT id,stage,status,created_at FROM pmf_runs WHERE owner_id=? AND business_id=? AND status!='superseded' AND id IN (${ids.map(()=>'?').join(',')})`,ownerId,record.id,...ids);
  }

  async function savedWork(ownerId,record,requestUrl) {
    const items=[];
    for(const run of await currentRuns(ownerId,record)){
      const cps=await all('SELECT task_key,updated_at FROM pmf_checkpoints WHERE run_id=? ORDER BY updated_at,task_key',run.id);
      for(const cp of cps){const label=checkpointLabel(cp.task_key);if(label)items.push({runId:run.id,stage:run.stage,key:cp.task_key,label,savedAt:cp.updated_at,status:'Accepted checkpoint · stage may be incomplete'});}
      const pdfs=await all('SELECT idea_id,page_count,generated_at FROM plan_dossiers WHERE owner_id=? AND business_id=? AND run_id=?',ownerId,record.id,run.id);
      for(const pdf of pdfs)items.push({runId:run.id,stage:run.stage,ideaId:pdf.idea_id,label:`Plan ${pdf.idea_id} · saved PDF (${pdf.page_count} pages)`,savedAt:Date.parse(pdf.generated_at),format:'pdf',status:'Validated PDF · AI reviews may still be incomplete'});
    }
    items.sort((a,b)=>b.savedAt-a.savedAt||a.label.localeCompare(b.label));
    const url=new URL(requestUrl),offset=Number(url.searchParams.get('offset')||0);
    if(!Number.isInteger(offset)||offset<0||offset>100000)fail(400,'Invalid saved-work offset.');
    return {items:items.slice(offset,offset+40),total:items.length,offset,nextOffset:offset+40<items.length?offset+40:null};
  }
  async function readArtifact(ownerId,record,url) {
    const runId=url.searchParams.get('runId'),runs=await currentRuns(ownerId,record);
    if(!runs.some(r=>r.id===runId))fail(404,'This saved run is no longer current. Open its replacement from the project.');
    const key=url.searchParams.get('key');
    if(key){
      const label=checkpointLabel(key);if(!label)fail(404,'Only accepted research checkpoints can be opened here.');
      const row=await one('SELECT value_json,updated_at FROM pmf_checkpoints WHERE run_id=? AND task_key=?',runId,key);
      if(!row)fail(404,'The saved checkpoint was not found.');
      const value=JSON.parse(row.value_json);
      if(value.version!==1||!value.data||typeof value.data!=='object')fail(404,'This saved checkpoint has no readable accepted content.');
      const result={label,stage:runs.find(r=>r.id===runId).stage,status:'Accepted checkpoint; incomplete stage output is a draft, not proof of demand.',savedAt:row.updated_at,data:value.data};
      if(JSON.stringify(result).length>600000)fail(413,'This checkpoint is too large to preview. Open its saved document instead.');
      return json(result);
    }
    const id=Number(url.searchParams.get('ideaId'));if(!Number.isInteger(id)||id<1||id>100)fail(400,'Choose a saved plan PDF.');
    const row=await one('SELECT pdf_bytes FROM plan_dossiers WHERE owner_id=? AND business_id=? AND run_id=? AND idea_id=?',ownerId,record.id,runId,id);
    if(!row)fail(404,'This PDF has not been validated and saved yet.');
    return new Response(row.pdf_bytes,{headers:{'Content-Type':'application/pdf','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':`attachment; filename="BusinessEngine-${record.id}-saved-plan-${id}.pdf"`}});
  }
  async function handle(request,ownerId,record,suffix,actorId=null) {
    const url=new URL(request.url);
    if(request.method==='GET'&&suffix==='insights')return json({activity:await activity(ownerId,record),pilot:await pilot(ownerId,record),...(knowledge?{knowledgeStatus:await knowledge.impactStatus(ownerId,record.id)}:{})});
    if(request.method==='GET'&&suffix==='saved-work')return json(await savedWork(ownerId,record,request.url));
    if(request.method==='GET'&&suffix==='saved-work/artifact')return readArtifact(ownerId,record,url);
    if(request.method==='POST'&&suffix==='pilot/events')return observe(request,ownerId,record,actorId);
    if(request.method==='GET'&&suffix==='pilot/export')return json({application:'BusinessEngine',exportedAt:now(),project:{id:record.id,name:record.params.name},measurement:'Explicit user observations; elapsed project time is not active human work. Experiment completion is owner-recorded.',pilot:await pilot(ownerId,record)});
    fail(405,'This project-insights action is not supported.');
  }
  async function activity(ownerId,record) {
    const result=[];
    for(const run of await currentRuns(ownerId,record)){
      const cps=await all('SELECT task_key,updated_at FROM pmf_checkpoints WHERE run_id=? ORDER BY updated_at DESC,task_key',run.id);
      const accepted=cps.filter(cp=>checkpointLabel(cp.task_key));
      const latest=await one('SELECT task_key,event,created_at FROM ai_communication_logs WHERE owner_id=? AND business_id=? AND run_id=? ORDER BY sequence DESC LIMIT 1',ownerId,record.id,run.id);
      result.push({stage:run.stage,runId:run.id,lastActivityAt:Math.max(run.created_at,latest?.created_at||0,accepted[0]?.updated_at||0),lastCheckpoint:accepted[0]?{label:checkpointLabel(accepted[0].task_key),savedAt:accepted[0].updated_at}:null,recordedTask:checkpointLabel(latest?.task_key)||null,acceptedCheckpoints:accepted.length});
    }
    return result;
  }
  async function pilot(ownerId,record) {
    const row=await one('SELECT created_at FROM businesses WHERE owner_id=? AND id=?',ownerId,record.id);
    if(!row)fail(404,'Project not found.');
    const events=await all("SELECT id,kind,stage,minutes,note,source,CASE WHEN source='simulation' THEN 'simulation' ELSE usage_type END AS usage,usage_type AS declaredUsage,actor_id AS actorId,created_at AS recordedAt FROM project_pilot_events WHERE owner_id=? AND business_id=? ORDER BY created_at,id",ownerId,record.id);
    const useful=events.find(e=>e.kind==='useful_result');
    const firstSavedCandidates=await all("SELECT c.task_key,c.updated_at FROM pmf_checkpoints c JOIN pmf_runs r ON r.id=c.run_id WHERE r.owner_id=? AND r.business_id=? AND c.task_key NOT LIKE '%:draft' AND c.task_key NOT LIKE '%:recovery' AND c.task_key NOT LIKE '%:search'",ownerId,record.id);
    const firstSaved=firstSavedCandidates.filter(c=>checkpointLabel(c.task_key)).sort((a,b)=>a.updated_at-b.updated_at)[0];
    const transitions=await all('SELECT stage,kind,recorded_at AS recordedAt FROM project_stage_events WHERE owner_id=? AND business_id=? ORDER BY recorded_at,id',ownerId,record.id);
    const stages=[1,2,3,4].map(stage=>{const history=transitions.filter(e=>e.stage===stage);return {stage,startedAt:history.find(e=>e.kind==='started')?.recordedAt||null,completedAt:history.findLast(e=>e.kind==='completed')?.recordedAt||null};});
    const salesId=record.results?.[4]?.salesWorkspaceId;
    if(salesId){const sales=await one('SELECT created_at,finalized_at FROM sales_workspaces WHERE owner_id=? AND business_id=? AND id=?',ownerId,record.id,salesId);if(sales)Object.assign(stages[3],{startedAt:sales.created_at,completedAt:sales.finalized_at||null});}
    const outputs=await all('SELECT stage,provider,generated_at AS savedAt FROM stage_outputs WHERE owner_id=? AND business_id=? ORDER BY stage',ownerId,record.id);
    for(const output of outputs)if(record.phases[output.stage-1]?.status==='complete'&&!stages[output.stage-1].completedAt)stages[output.stage-1].completedAt=Date.parse(output.savedAt)||null;
    return {source:source(record),createdAt:row.created_at,firstSavedResultAt:firstSaved?.updated_at||null,firstUsefulResultAt:useful?.recordedAt||null,timeToUsefulResultMs:useful?Math.max(0,useful.recordedAt-row.created_at):null,manualInterventions:events.filter(e=>e.kind==='manual_intervention').length,usageCounts:Object.fromEntries(['unclassified','internal_pilot','customer_project','simulation'].map(type=>[type,events.filter(e=>e.usage===type).length])),manualHelpMinutes:events.filter(e=>e.kind==='manual_intervention').reduce((n,e)=>n+e.minutes,0),decisions:events.filter(e=>e.kind==='decision').length,completedExperiments:events.filter(e=>e.kind==='experiment_completed').length,stages,transitions,outputs,events};
  }
  async function observe(request,ownerId,record,actorId) {
    if(record.archivedAt)fail(409,'Restore this project before recording a pilot observation.');
    const raw=await request.text();if(new TextEncoder().encode(raw).length>6000)fail(413,'Pilot observation is too large.');
    let input;try{input=JSON.parse(raw);}catch{fail(400,'Provide a valid pilot observation.');}
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['id','kind','stage','minutes','note','usage'].includes(k)))fail(400,'Invalid pilot observation fields.');
    if(typeof input.id!=='string'||!/^[a-zA-Z0-9_-]{8,96}$/.test(input.id))fail(400,'Provide a stable observation ID.');
    if(!['useful_result','decision','experiment_completed','manual_intervention'].includes(input.kind))fail(400,'Choose a pilot observation type.');
    if(!Number.isInteger(input.stage)||input.stage<0||input.stage>4)fail(400,'Choose a valid project stage.');
    const minutes=input.minutes??0,note=input.note??'',usage=input.usage??'unclassified';
    if(!['unclassified','internal_pilot','customer_project','simulation'].includes(usage))fail(400,'Choose a valid pilot usage classification.');
    if(!Number.isInteger(minutes)||minutes<0||minutes>1440||(input.kind==='manual_intervention'?minutes<1:minutes!==0))fail(400,'Record 1–1440 minutes for manual help; other observations use zero.');
    if(typeof note!=='string'||note.length>1000)fail(400,'Use at most 1,000 characters for the observation.');
    const saved=await stmt(`INSERT INTO project_pilot_events(id,owner_id,business_id,kind,stage,minutes,note,source,usage_type,actor_id,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0)
      ON CONFLICT(owner_id,business_id,id) DO NOTHING`,input.id,ownerId,record.id,input.kind,input.stage,minutes,note.trim(),source(record),usage,actorId||null,now(),ownerId,record.id).run();
    const event=await one('SELECT kind,stage,minutes,note,usage_type FROM project_pilot_events WHERE owner_id=? AND business_id=? AND id=?',ownerId,record.id,input.id);
    if(!event)fail(409,'The project is no longer available for pilot observations.');
    if(event.kind!==input.kind||event.stage!==input.stage||event.minutes!==minutes||event.note!==note.trim()||event.usage_type!==usage)fail(409,'This observation ID already belongs to different content.');
    return json({pilot:await pilot(ownerId,record),reused:!saved.meta?.changes},saved.meta?.changes?201:200);
  }

  function transitionStatement(ownerId,businessId,stage,kind,fence,timestamp){
    return stmt(`INSERT INTO project_stage_events(owner_id,business_id,id,stage,kind,recorded_at)
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=? AND token=?)
      ON CONFLICT(owner_id,business_id,id) DO NOTHING`,ownerId,businessId,'stage-'+fence,stage,kind,timestamp,ownerId,businessId,stage,fence);
  }
  return {handle,transitionStatement};
}
