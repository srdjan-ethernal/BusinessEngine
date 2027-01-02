// Shared request service for the local SQLite server and the hosted D1 Worker.
// Authentication is supplied by the host; owner IDs never come from request JSON.
export function createApi({ db, engine, marketing=null, startingInputs=null, pitches=null, sales=null, insights=null, operations=null, pilots=null, knowledge=null, crm=null, myWork=null, finance=null, forge=null, now = Date.now, durations = [18000, 20000, 24000, 22000] }) {
  const MAX_BODY = 2 * 1024 * 1024;
  const MAX_ROW = 2000000;
  const AUTO_RESUME_INTERVAL = 20 * 60 * 1000;
  // Portable and injected development engines may omit the built-in catalogue.
  const availableAgentIds=engine?.agentDefinitions?.map(agent=>agent.id)||'technical research pmf product market finance economics vc angel exit gtm marketing sales pricing content partnerships legal operations delivery support data risk'.split(' ');
  const normalizeAgentIds=ids=>{if(!Array.isArray(ids)||!ids.length||ids.length>availableAgentIds.length||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!availableAgentIds.includes(id)))fail(400,'Choose at least one of the available review agents.');return availableAgentIds.filter(id=>ids.includes(id));};
  const blockedKeys = new Set(['__proto__', 'prototype', 'constructor']);
  const activeCompletions = new Set();
  const activeJobs = new Map();
  const backgroundTasks = new Set();
  const generate = typeof engine === 'function' ? engine : engine?.generateStage?.bind(engine);
  if (!db || !generate || durations.length !== 4 || durations.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error('A database, stage engine, and four positive stage durations are required.');
  }

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const fail = (status, message) => { throw new ApiError(status, message); };
  const token = () => crypto.randomUUID();
  const statement = (sql, ...values) => db.prepare(sql).bind(...values);
  const rows = async (sql, ...values) => (await statement(sql, ...values).all()).results || [];
  const first = (sql, ...values) => statement(sql, ...values).first();
  const iso = value => new Date(value).toISOString();
  const date = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now()));
  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
  const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value);
  const businessGuard = 'EXISTS (SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND mutation_token=?)';
  const notArchived = "COALESCE(json_extract(record_json,'$.archivedAt'),0)=0";
  const jobGuard = 'EXISTS (SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=? AND token=?)';
  const importGuard = 'EXISTS (SELECT 1 FROM workspace_imports WHERE owner_id=? AND token=?)';
  const insightTransition=(owner,id,stage,kind,fence,timestamp)=>insights?.transitionStatement?[insights.transitionStatement(owner,id,stage,kind,fence,timestamp)]:[];
  const capabilities = () => ({...(typeof engine?.capabilities === 'function' ? engine.capabilities() : {pmf:{provider:'simulation',ready:true}}),startingInputs:{enabled:!!startingInputs},sales:{enabled:!!sales},insights:{enabled:!!insights},operations:{enabled:!!operations},pilots:{enabled:!!pilots},knowledge:{enabled:!!knowledge},crm:{enabled:!!crm},myWork:{enabled:!!myWork},finance:{enabled:!!finance},forge:{enabled:!!forge,rules:forge?1:null}});
  const configurationMessage = () => capabilities().pmf.reason || `Configure ${capabilities().pmf.keyEnv||'the model API key'} on the server before resuming.`;
  const providerName = () => capabilities().pmf.provider==='munito'?'Munito':capabilities().pmf.provider==='gemini'?'Gemini':capabilities().pmf.provider==='openai'?'OpenAI':'The model provider';
  function generationError(error) {
    if(error?.code==='forge_policy')return 'Create a separate FORGE B2B AI-first version from Operating model before new research. Existing work is retained.';
    if(typeof engine?.describeError==='function')return engine.describeError(error);
    if(error?.code==='budget')return 'Research reached a project-wide or per-run request/token budget. Review Usage and limits and the server run settings before resuming.';
    if(error?.code==='dossier_pdf')return 'The PDF could not be formatted. Check project text or resume to rewrite the failed chapter.';
    if(error?.provider==='tavily')return error.code==='rate_limit'?'Tavily search quota or rate limit was reached. Resume later.':error.code==='search_configuration'?'Configure a valid TAVILY_API_KEY on the server before resuming source research.':'Tavily source search could not finish. Resume later to retry.';
    if(error?.code==='configuration')return configurationMessage();
    if(['model_configuration','model_unavailable'].includes(error?.code))return 'Research provider, model or agent team changed, or the model is unavailable. Update the server settings and restart Product Market Fit.';
    if(['search_configuration','search_unavailable'].includes(error?.code))return `${providerName()} source search is unavailable. Check the search provider and API key on the server before resuming.`;
    if(['rate_limit','quota'].includes(error?.code))return `${providerName()} account quota or rate limit was reached. Resume later.`;
    if(error?.code==='capacity')return `${providerName()} has no available capacity. Completed work is saved; resume later.`;
    if(error?.code==='http'&&[401,403].includes(error?.status))return `${providerName()} API key was rejected. Update it on the server.`;
    return 'The evaluation could not finish. Resume the stage to retry.';
  }
  const liveStage = stage => typeof engine?.isBackgroundStage === 'function' && engine.isBackgroundStage(stage);
  function invalidateResearch(ownerId,id,timestamp,guardValues,fromStage=1) {
    return [...(fromStage===1?[statement(`DELETE FROM website_contexts WHERE owner_id=? AND business_id=? AND ${businessGuard}`,ownerId,id,...guardValues)]:[]),...(liveStage(1)?[statement(`UPDATE pmf_runs SET status='superseded',lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND business_id=? AND stage>=? AND status!='superseded' AND ${businessGuard}`,timestamp,ownerId,id,fromStage,...guardValues)]:[])];
  }
  const enrich = async (record,ownerId) => {const next=typeof engine?.enrichBusiness === 'function' ? await engine.enrichBusiness(record,ownerId) : record;const commercial=sales?await sales.enrichBusiness(next,ownerId):next;return forge?forge.enrichBusiness(commercial,ownerId):commercial;};
  // A persisted artifact is private draft work until its exact run is
  // published by the completed first stage. Reset/restart removes that marker.
  const visibleDossiers=`FROM plan_dossiers d JOIN pmf_runs r ON r.id=d.run_id AND r.owner_id=d.owner_id AND r.business_id=d.business_id AND r.status='complete' AND r.stage=1 JOIN stage_metadata m ON m.owner_id=d.owner_id AND m.business_id=d.business_id AND m.stage=1 AND json_extract(m.metadata_json,'$.dossierRunId')=d.run_id JOIN jobs j ON j.owner_id=d.owner_id AND j.business_id=d.business_id AND j.stage=1 AND j.status='complete' JOIN stage_outputs o ON o.owner_id=d.owner_id AND o.business_id=d.business_id AND o.stage=1 AND o.provider=d.provider WHERE d.owner_id=? AND EXISTS(SELECT 1 FROM json_each(o.ideas_json) idea WHERE json_extract(idea.value,'$.id')=d.idea_id)`;
  const dossierMetadata=row=>({pageCount:row.page_count,generatedAt:row.generated_at,provider:row.provider,model:row.model});
  const aiLogColumns='l.sequence,l.id,l.business_id,l.run_id,l.call_id,l.task_key,l.provider,l.model,l.event,l.created_at,l.duration_ms,l.http_status,l.reservation_id,l.input_tokens,l.output_tokens,l.total_tokens,l.endpoint,l.details_json,l.payload_truncated';
  const aiLogSummary=row=>({id:row.id,sequence:row.sequence,businessId:row.business_id,businessName:typeof row.business_name==='string'?row.business_name:row.business_id,runId:row.run_id,callId:row.call_id,taskKey:row.task_key,provider:row.provider,model:row.model,event:row.event,createdAt:row.created_at,durationMs:row.duration_ms,httpStatus:row.http_status,reservationId:row.reservation_id,inputTokens:row.input_tokens,outputTokens:row.output_tokens,totalTokens:row.total_tokens,endpoint:row.endpoint,details:JSON.parse(row.details_json),payloadTruncated:row.payload_truncated===1});
  async function aiLogs(ownerId,url){
    const allowed=new Set(['businessId','runId','provider','event','callId','taskKey','limit','cursor']);
    for(const key of url.searchParams.keys())if(!allowed.has(key)||url.searchParams.getAll(key).length!==1)fail(400,'Invalid AI log filter.');
    const filters={};
    for(const key of allowed){const value=url.searchParams.get(key);if(value!==null&&value!=='')filters[key]=value;}
    for(const key of ['businessId','runId','callId'])if(filters[key]&&!validId(filters[key]))fail(400,'Invalid AI log filter.');
    if(filters.provider&&!['openai','gemini','munito','tavily'].includes(filters.provider))fail(400,'Invalid AI log provider.');
    if(filters.event&&!/^[a-z][a-z0-9_]{0,63}$/.test(filters.event))fail(400,'Invalid AI log event.');
    if(filters.taskKey&&!/^[A-Za-z0-9_:.-]{1,200}$/.test(filters.taskKey))fail(400,'Invalid AI log task.');
    const limit=filters.limit===undefined?50:Number(filters.limit);
    if(!Number.isInteger(limit)||limit<1||limit>100||filters.limit&&!/^[1-9][0-9]{0,2}$/.test(filters.limit))fail(400,'AI log limit must be 1 to 100.');
    let cursor;
    if(filters.cursor){const match=/^(\d{1,16})~([1-9]\d{0,15})$/.exec(filters.cursor);if(!match||!match.slice(1).every(value=>Number.isSafeInteger(Number(value))))fail(400,'Invalid AI log cursor.');cursor=match.slice(1).map(Number);}
    if(filters.businessId)await findBusiness(ownerId,filters.businessId);
    if(filters.runId&&!await first('SELECT id FROM (SELECT id,owner_id,business_id FROM pmf_runs UNION ALL SELECT id,owner_id,business_id FROM project_pitches UNION ALL SELECT id,owner_id,business_id FROM sales_ai_jobs UNION ALL SELECT id,owner_id,business_id FROM crm_ai_jobs) WHERE id=? AND owner_id=?'+(filters.businessId?' AND business_id=?':''),filters.runId,ownerId,...(filters.businessId?[filters.businessId]:[])))fail(404,'AI run not found.');
    const conditions=['l.owner_id=?'],values=[ownerId];
    for(const [key,column] of [['businessId','business_id'],['runId','run_id'],['provider','provider'],['event','event'],['callId','call_id'],['taskKey','task_key']])if(filters[key]){conditions.push(`l.${column}=?`);values.push(filters[key]);}
    if(cursor){conditions.push('(l.created_at,l.sequence)<(?,?)');values.push(...cursor);}
    const selected=await rows(`SELECT ${aiLogColumns},json_extract(b.record_json,'$.params.name') AS business_name FROM ai_communication_logs l JOIN businesses b ON b.owner_id=l.owner_id AND b.id=l.business_id WHERE ${conditions.join(' AND ')} ORDER BY l.created_at DESC,l.sequence DESC LIMIT ?`,...values,limit+1);
    const hasMore=selected.length>limit,page=selected.slice(0,limit),last=page.at(-1);
    return json({logs:page.map(aiLogSummary),nextCursor:hasMore?`${last.created_at}~${last.sequence}`:null});
  }
  async function aiLogDetail(ownerId,id){
    if(!validId(id))fail(400,'Invalid AI log ID.');
    const row=await first(`SELECT ${aiLogColumns},l.payload_json,json_extract(b.record_json,'$.params.name') AS business_name FROM ai_communication_logs l JOIN businesses b ON b.owner_id=l.owner_id AND b.id=l.business_id WHERE l.id=? AND l.owner_id=?`,id,ownerId);
    if(!row)fail(404,'AI communication log not found.');
    return json({log:{...aiLogSummary(row),payload:JSON.parse(row.payload_json)}});
  }
  async function aiLogExport(ownerId,url){
    const allowed=new Set(['businessId','runId','provider','callId','taskKey']),filters={};
    for(const key of url.searchParams.keys())if(!allowed.has(key)||url.searchParams.getAll(key).length!==1)fail(400,'Invalid AI log export filter.');
    for(const key of allowed){const value=url.searchParams.get(key);if(value!==null&&value!=='')filters[key]=value;}
    for(const key of ['businessId','runId','callId'])if(filters[key]&&!validId(filters[key]))fail(400,'Invalid AI log export filter.');
    if(filters.provider&&!['openai','gemini','munito','tavily'].includes(filters.provider))fail(400,'Invalid AI log provider.');
    if(filters.taskKey&&!/^[A-Za-z0-9_:.-]{1,200}$/.test(filters.taskKey))fail(400,'Invalid AI log task.');
    if(filters.businessId)await findBusiness(ownerId,filters.businessId);
    if(filters.runId&&!await first('SELECT id FROM (SELECT id,owner_id,business_id FROM pmf_runs UNION ALL SELECT id,owner_id,business_id FROM project_pitches UNION ALL SELECT id,owner_id,business_id FROM sales_ai_jobs UNION ALL SELECT id,owner_id,business_id FROM crm_ai_jobs) WHERE id=? AND owner_id=?'+(filters.businessId?' AND business_id=?':''),filters.runId,ownerId,...(filters.businessId?[filters.businessId]:[])))fail(404,'AI run not found.');
    // Fence the entire download before selecting calls. Later responses and
    // newly started calls belong to the next export, even during a long read.
    const snapshotSequence=(await first('SELECT COALESCE(MAX(sequence),0) AS sequence FROM ai_communication_logs WHERE owner_id=?',ownerId)).sequence;
    const conditions=['l.owner_id=?',"l.event='request_started'",'l.call_id IS NOT NULL','l.sequence<=?'],values=[ownerId,snapshotSequence];
    for(const [key,column] of [['businessId','business_id'],['runId','run_id'],['provider','provider'],['callId','call_id'],['taskKey','task_key']])if(filters[key]){conditions.push(`l.${column}=?`);values.push(filters[key]);}
    const selected=await rows(`SELECT * FROM (SELECT l.business_id,l.run_id,l.call_id,l.task_key,l.provider,l.model,l.created_at,l.sequence,ROW_NUMBER() OVER(PARTITION BY l.run_id,l.call_id ORDER BY l.created_at,l.sequence) AS ordinal FROM ai_communication_logs l WHERE ${conditions.join(' AND ')}) WHERE ordinal=1 ORDER BY created_at DESC,sequence DESC LIMIT 100`,...values);
    const selectedJson=JSON.stringify(selected.map(call=>({runId:call.run_id,callId:call.call_id,taskKey:call.task_key})));
    const callJoin="JOIN json_each(?) chosen ON l.run_id=json_extract(chosen.value,'$.runId') AND l.call_id=json_extract(chosen.value,'$.callId')";
    const taskWhere="l.call_id IS NULL AND EXISTS(SELECT 1 FROM json_each(?) chosen WHERE l.run_id=json_extract(chosen.value,'$.runId') AND l.task_key=json_extract(chosen.value,'$.taskKey'))";
    const expectedCallEvents=selected.length?(await first(`SELECT COUNT(*) AS count FROM ai_communication_logs l ${callJoin} WHERE l.owner_id=? AND l.sequence<=?`,selectedJson,ownerId,snapshotSequence)).count:0;
    const expectedTaskEvents=selected.length?(await first(`SELECT COUNT(*) AS count FROM ai_communication_logs l WHERE ${taskWhere} AND l.owner_id=? AND l.sequence<=?`,selectedJson,ownerId,snapshotSequence)).count:0;
    const runRows=selected.length?await rows("SELECT r.id,r.business_id,r.stage,r.status,r.completed,r.progress_json,r.requests,r.tokens,r.reserved_tokens,r.input_tokens,r.output_tokens,r.search_calls,r.request_limit,r.token_limit,r.created_at,r.updated_at FROM pmf_runs r WHERE r.owner_id=? AND EXISTS(SELECT 1 FROM json_each(?) chosen WHERE r.id=json_extract(chosen.value,'$.runId')) ORDER BY r.created_at,r.id",ownerId,selectedJson):[];
    if(selected.length)runRows.push(...(await rows("SELECT p.id,p.business_id,p.kind,p.status,p.requests,p.input_tokens,p.output_tokens,p.reserved_tokens,p.token_limit,p.created_at,p.updated_at FROM project_pitches p WHERE p.owner_id=? AND EXISTS(SELECT 1 FROM json_each(?) chosen WHERE p.id=json_extract(chosen.value,'$.runId')) ORDER BY p.created_at,p.id",ownerId,selectedJson)).map(p=>({id:p.id,business_id:p.business_id,stage:null,operation:'pitch',pitchType:p.kind,status:p.status,completed:p.status==='ready'?1:0,progress_json:JSON.stringify({phase:'pitch_'+p.kind}),requests:p.requests,tokens:p.input_tokens+p.output_tokens,reserved_tokens:p.reserved_tokens,input_tokens:p.input_tokens,output_tokens:p.output_tokens,search_calls:0,request_limit:3,token_limit:p.token_limit,created_at:p.created_at,updated_at:p.updated_at})));
    if(selected.length)runRows.push(...(await rows("SELECT s.* FROM sales_ai_jobs s WHERE s.owner_id=? AND EXISTS(SELECT 1 FROM json_each(?) chosen WHERE s.id=json_extract(chosen.value,'$.runId')) ORDER BY s.created_at,s.id",ownerId,selectedJson)).map(s=>({id:s.id,business_id:s.business_id,stage:4,operation:'sales_draft',status:s.status,completed:s.status==='ready'?1:0,progress_json:JSON.stringify({phase:'sales_draft',opportunityId:s.opportunity_id,version:s.version}),requests:s.requests,tokens:s.input_tokens+s.output_tokens,reserved_tokens:s.reserved_tokens,input_tokens:s.input_tokens,output_tokens:s.output_tokens,search_calls:0,request_limit:3,token_limit:s.token_limit,created_at:s.created_at,updated_at:s.updated_at})));
    if(selected.length)runRows.push(...(await rows("SELECT s.id,s.business_id,s.status,s.requests,s.input_tokens,s.output_tokens,s.reserved_tokens,s.created_at,s.updated_at FROM crm_ai_jobs s WHERE s.owner_id=? AND EXISTS(SELECT 1 FROM json_each(?) chosen WHERE s.id=json_extract(chosen.value,'$.runId')) ORDER BY s.created_at,s.id",ownerId,selectedJson)).map(s=>({...s,stage:0,operation:'crm_draft',completed:s.status==='ready'?1:0,progress_json:JSON.stringify({phase:'crm_draft'}),tokens:s.input_tokens+s.output_tokens,search_calls:0,request_limit:2,token_limit:null})));
    if(runRows.length!==new Set(selected.map(call=>call.run_id)).size)fail(409,'AI log history changed during export. Refresh and try again.');
    const progressFields=['completed','total','researchCompleted','researchTotal','plansCompleted','plansTotal','evaluationsCompleted','evaluationsTotal','reportsCompleted','reportsTotal','planResearchCompleted','planResearchTotal','documentVersion','reportPages','agentCount'];
    const runs=runRows.map(run=>{
      const saved=JSON.parse(run.progress_json),progress=Object.fromEntries(progressFields.filter(key=>Number.isFinite(saved[key])&&saved[key]>=0).map(key=>[key,saved[key]]));
      if(typeof saved.phase==='string'&&/^[a-z_]{1,80}$/.test(saved.phase))progress.phase=saved.phase;
      return {id:run.id,businessId:run.business_id,stage:run.stage,...(run.operation?{operation:run.operation,pitchType:run.pitchType}:{}),status:run.status,completed:run.completed,progress,requests:run.requests,tokens:run.tokens,reservedTokens:run.reserved_tokens,inputTokens:run.input_tokens,outputTokens:run.output_tokens,searchCalls:run.search_calls,requestLimit:run.request_limit,tokenLimit:run.token_limit,createdAt:run.created_at,updatedAt:run.updated_at};
    });
    const exportedAt=iso(now()),metadata={format:'businessengine-ai-log-export',version:1,exportedAt,requestedCallLimit:100,callCount:selected.length,filters,snapshotSequence,storedPayloadLimitBytes:256*1024};
    const fullEvent=row=>({...aiLogSummary(row),payload:JSON.parse(row.payload_json)});
    async function* callEvents(){
      if(!selected.length)return;
      let callOrdinal=-1,sequence=0;
      while(true){
        const page=await rows(`SELECT ${aiLogColumns},l.payload_json,json_extract(b.record_json,'$.params.name') AS business_name,CAST(chosen.key AS INTEGER) AS call_ordinal FROM ai_communication_logs l ${callJoin} JOIN businesses b ON b.owner_id=l.owner_id AND b.id=l.business_id WHERE l.owner_id=? AND l.sequence<=? AND (CAST(chosen.key AS INTEGER),l.sequence)>(?,?) ORDER BY CAST(chosen.key AS INTEGER),l.sequence LIMIT 32`,selectedJson,ownerId,snapshotSequence,callOrdinal,sequence);
        if(!page.length)return;
        for(const row of page)yield row;
        const last=page.at(-1);callOrdinal=last.call_ordinal;sequence=last.sequence;
      }
    }
    async function* taskEvents(){
      if(!selected.length)return;
      let sequence=0;
      while(true){
        const page=await rows(`SELECT ${aiLogColumns},l.payload_json,json_extract(b.record_json,'$.params.name') AS business_name FROM ai_communication_logs l JOIN businesses b ON b.owner_id=l.owner_id AND b.id=l.business_id WHERE ${taskWhere} AND l.owner_id=? AND l.sequence<=? AND l.sequence>? ORDER BY l.sequence LIMIT 64`,selectedJson,ownerId,snapshotSequence,sequence);
        if(!page.length)return;
        for(const row of page)yield row;
        sequence=page.at(-1).sequence;
      }
    }
    async function* chunks(){
      let eventCount=0,callEventsRead=0,taskEventsRead=0;
      yield JSON.stringify(metadata).slice(0,-1)+',"calls":[';
      const iterator=callEvents()[Symbol.asyncIterator]();let current=await iterator.next();
      for(let index=0;index<selected.length;index++){
        const call=selected[index],summary={callId:call.call_id,runId:call.run_id,businessId:call.business_id,taskKey:call.task_key,provider:call.provider,model:call.model,startedAt:call.created_at};
        yield (index?',':'')+JSON.stringify(summary).slice(0,-1)+',"events":[';let separator='',hasRequest=false;
        while(!current.done&&current.value.call_ordinal===index){hasRequest||=current.value.event==='request_started';yield separator+JSON.stringify(fullEvent(current.value));eventCount++;callEventsRead++;separator=',';current=await iterator.next();}
        if(!hasRequest)throw new Error('AI log history changed during export.');
        yield ']}';
      }
      yield '],"taskEvents":[';let separator='';
      for await(const row of taskEvents()){yield separator+JSON.stringify(fullEvent(row));eventCount++;taskEventsRead++;separator=',';}
      // Without holding a long read transaction, deletion may remove unread
      // rows. Fail the download instead of producing an apparently complete
      // JSON file with a silently incomplete selected timeline.
      if(callEventsRead!==expectedCallEvents||taskEventsRead!==expectedTaskEvents)throw new Error('AI log history changed during export.');
      yield '],"eventCount":'+eventCount+',"runs":'+JSON.stringify(runs)+'}\n';
    }
    const iterator=chunks()[Symbol.asyncIterator](),encoder=new TextEncoder();
    const stream=new ReadableStream({async pull(controller){try{const part=await iterator.next();if(part.done)controller.close();else controller.enqueue(encoder.encode(part.value));}catch{controller.error(new Error('The AI log export could not be completed. Try again.'));}},async cancel(){await iterator.return?.();}});
    const stamp=exportedAt.slice(0,10).replaceAll('-','')+'-'+exportedAt.slice(11,19).replaceAll(':','');
    return new Response(stream,{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="BusinessEngine-ai-logs-${stamp}.json"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  const dossierDescriptor=(row,id)=>({status:'ready',...dossierMetadata(row),reportUrl:`/api/businesses/${encodeURIComponent(id)}/plans/${row.idea_id}/report`,pdfUrl:`/api/businesses/${encodeURIComponent(id)}/plans/${row.idea_id}/pdf`});
  async function validateStart(stage,ownerId,id) {
    if(stage===4&&sales&&await sales.isEligible(ownerId,id))fail(409,'Open the Sales workspace to manage recorded opportunities and outcomes.');
    const saved=await findBusiness(ownerId,id),entry=JSON.parse(saved.record_json).params.startStep??2;if(stage<entry-1)fail(409,'This stage uses supplied inputs. Change Start from Step in project parameters to run it.');
    if(typeof engine?.validateStart !== 'function')return;
    try {const previous=stage>1?await first('SELECT provider FROM stage_outputs WHERE owner_id=? AND business_id=? AND stage=?',ownerId,id,stage-1):null;await engine.validateStart(stage,{upstreamProvider:previous?.provider});} catch(error) {fail(error?.status===422?422:409, error?.code==='configuration'?configurationMessage():'This stage is not available.');}
  }

  function safeTree(value, depth = 0) {
    if (depth > 14) fail(400, 'The request is nested too deeply.');
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (blockedKeys.has(key)) fail(400, 'The request contains an invalid property.');
      safeTree(value[key], depth + 1);
    }
  }

  async function body(request, optional = false) {
    const length = Number(request.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_BODY) fail(413, 'The request exceeds the 2 MB limit.');
    if (!request.body) {
      if (optional) return {};
      fail(400, 'A JSON request body is required.');
    }
    if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) fail(415, 'Use application/json for request bodies.');
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.byteLength;
        if (size > MAX_BODY) { await reader.cancel(); fail(413, 'The request exceeds the 2 MB limit.'); }
        chunks.push(item.value);
      }
    } finally { reader.releaseLock(); }
    if (!size && optional) return {};
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    let parsed;
    try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { fail(400, 'The request body is not valid JSON.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, 'The request body must be a JSON object.');
    safeTree(parsed);
    return parsed;
  }

  function text(value, label, max, required = false) {
    if (typeof value !== 'string') {
      if (value == null && !required) return '';
      fail(400, `${label} must be text.`);
    }
    if (value.length > max || (required && !value.trim())) fail(400, `${label} is required and must be at most ${max} characters.`);
    return value.trim();
  }

  const innovationLevels=['standard','incremental','innovative','disruptive','breakthrough','new_category'];
  const ideaDiversities=['concentrated','focused','balanced','broad','wide'];
  const canonicalParams=value=>{const result={...value};if(result.startStep===undefined||result.startStep===2)delete result.startStep;if(!result.businessPlanId)delete result.businessPlanId;if(!result.gtmDocumentId)delete result.gtmDocumentId;if(result.innovationLevel===undefined||result.innovationLevel==='standard')delete result.innovationLevel;if(result.ideaDiversity===undefined||result.ideaDiversity==='balanced')delete result.ideaDiversity;if(result.planCount===undefined||result.planCount===100)delete result.planCount;if(result.agentIds!==undefined){result.agentIds=normalizeAgentIds(result.agentIds);if(result.agentIds.length===availableAgentIds.length)delete result.agentIds;}return result;};
  function params(value,existing={}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Business parameters are required.');
    const capital = value.capital, roi = value.roi;
    if (typeof capital !== 'number' || !Number.isFinite(capital) || capital <= 0 || capital > 100000000) fail(400, 'Capital must be positive and at most 100,000,000.');
    if (typeof roi !== 'number' || !Number.isInteger(roi) || roi < 1 || roi > 120) fail(400, 'The payback target must be between 1 and 120 months.');
    const result = {
      name: text(value.name, 'Business name', 120, true),
      industry: text(value.industry, 'Industry', 120, true),
      capital, roi,
      region: text(value.region===undefined?existing.region??'Europe':value.region, 'Market', 160, true),
      advantages: text(value.advantages, 'Founder strengths', 6000),
      linkedin: text(value.linkedin, 'Social profile', 2000),
      website: text(value.website, 'Website', 2000),
      notes: text(value.notes, 'Notes', 6000),
      innovationLevel:value.innovationLevel===undefined?existing.innovationLevel??'standard':value.innovationLevel,
      ideaDiversity:value.ideaDiversity===undefined?existing.ideaDiversity??'balanced':value.ideaDiversity,
      startStep:value.startStep===undefined?existing.startStep??2:value.startStep,
      businessPlanId:text(value.businessPlanId===undefined?existing.businessPlanId:value.businessPlanId,'Business plan attachment',96),
      gtmDocumentId:text(value.gtmDocumentId===undefined?existing.gtmDocumentId:value.gtmDocumentId,'GTM attachment',96),
      planCount:value.planCount===undefined?existing.planCount??((value.forgePolicyVersion??existing.forgePolicyVersion)===1?10:100):value.planCount,
      ...((value.forgePolicyVersion??existing.forgePolicyVersion)===undefined?{}:{forgePolicyVersion:value.forgePolicyVersion??existing.forgePolicyVersion}),
      ...((value.agentIds===undefined?existing.agentIds:value.agentIds)===undefined?{}:{agentIds:normalizeAgentIds(value.agentIds===undefined?existing.agentIds:value.agentIds)})
    };
    if(!Number.isInteger(result.startStep)||result.startStep<2||result.startStep>5)fail(400,'Choose Start from Step 2, 3, 4 or 5.');
    if(result.forgePolicyVersion!==undefined&&result.forgePolicyVersion!==1)fail(400,'FORGE supports the B2B AI-first operating model only.');
    if(existing.forgePolicyVersion===1&&result.forgePolicyVersion!==1)fail(400,'FORGE operating rules cannot be removed.');
    if(result.startStep>2)result.planCount=1;
    // Keep the default entry point implicit so existing paid runs and demo
    // score seeds retain the original parameter identity.
    if(result.startStep===2)delete result.startStep;
    if(!result.businessPlanId)delete result.businessPlanId;
    if(!result.gtmDocumentId)delete result.gtmDocumentId;
    if(result.forgePolicyVersion===1&&result.planCount>10)fail(400,'FORGE supports 1–10 plans, with the default 10 → 6 → 4 → 2 funnel.');
    if(!Number.isInteger(result.planCount)||result.planCount<1||result.planCount>100)fail(400,'Choose a whole number of business plans from 1 to 100.');
    if(!innovationLevels.includes(result.innovationLevel))fail(400,'Choose a valid innovation level.');
    if(!ideaDiversities.includes(result.ideaDiversity))fail(400,'Choose a valid idea diversity.');
    for (const key of ['linkedin', 'website']) {
      if (!result[key]) continue;
      let url;
      try { url = new URL(result[key]); } catch { fail(400, `${key} must be an HTTP or HTTPS URL.`); }
      if (!['http:', 'https:'].includes(url.protocol)) fail(400, `${key} must be an HTTP or HTTPS URL.`);
      if(key==='website'&&(url.protocol!=='https:'||url.username||url.password||url.port||!url.hostname.includes('.')||/^(?:localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(url.hostname)))fail(400,'Website must be a public HTTPS URL without credentials or a custom port.');
    }
    return result;
  }

  function metadata(value = {}, base = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Business details must be an object.');
    const result = { ...base };
    if (value.description !== undefined) result.description = text(value.description, 'Description', 2000);
    if (value.nextAction !== undefined) result.nextAction = text(value.nextAction, 'Next action', 1000);
    if (value.assets !== undefined) {
      if (!Array.isArray(value.assets) || value.assets.length > 50) fail(400, 'A business can have at most 50 assets.');
      result.assets = value.assets.map(asset => ({
        title: text(asset?.title, 'Asset title', 120, true),
        type: text(asset?.type, 'Asset type', 64),
        description: text(asset?.description, 'Asset description', 2000)
      }));
    }
    return result;
  }

  function normalize(input, imported = false) {
    if (!input || typeof input !== 'object' || !validId(input.id)) fail(400, 'A valid business ID is required.');
    const cleanParams = params(input.params);
    const industry=cleanParams.industry.toLowerCase();
    const kind = industry.includes('dropshipping') ? 'dropshipping' : industry.includes('affiliate')||industry.includes('referral') ? 'affiliate' : industry.includes('robot') ? 'robot' : 'custom';
    const meta = metadata(input.meta || {}, {
      kind, status: 'planning', startedOn: null, preparedOn: date(), earned: 0, profit: 0,
      orders: 0, customers: 0, monthlyRevenue: [], description: cleanParams.notes || 'Business in preparation.',
      nextAction: 'Enter your parameters and start the evaluation.', activity: [], assets: []
    });
    if (imported && input.meta && typeof input.meta === 'object') {
      // Import is the explicit, once-only migration path for the user's legacy demo.
      for (const field of ['earned', 'profit', 'orders', 'customers']) {
        const number = Number(input.meta[field] ?? 0);
        if (!Number.isFinite(number) || Math.abs(number) > 1000000000000) fail(400, 'An imported financial value is invalid.');
        meta[field] = number;
      }
      for (const field of ['startedOn', 'preparedOn']) {
        const value = input.meta[field];
        if (value != null) {
          if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'An imported date is invalid.');
          meta[field] = value;
        }
      }
      if (Array.isArray(input.meta.monthlyRevenue) && input.meta.monthlyRevenue.length <= 120) {
        meta.monthlyRevenue = input.meta.monthlyRevenue.map(item => {
          const value = Number(item?.value);
          if (!Number.isFinite(value) || Math.abs(value) > 1000000000000) fail(400, 'An imported monthly revenue is invalid.');
          return { month: text(item?.month, 'Month', 30, true), value };
        });
      }
      if (Array.isArray(input.meta.activity) && input.meta.activity.length <= 100) {
        meta.activity = input.meta.activity.map(item => ({ date: text(item?.date, 'Activity date', 30), label: text(item?.label, 'Activity label', 180), description: text(item?.description, 'Activity description', 2000) }));
      }
      meta.status = meta.startedOn ? 'active' : 'planning';
    }
    return { version: 1, id: input.id, params: cleanParams, created: !!input.created,
      activeStep: Math.max(0, Math.min(4, Number(input.activeStep) || 0)), savedAt: now(), meta,...(imported&&Number.isSafeInteger(input.archivedAt)&&input.archivedAt>0?{archivedAt:input.archivedAt}:{}) };
  }

  function initialJobs(ownerId, record, timestamp, imported) {
    return durations.map((duration, index) => {
      const old = imported ? imported.phases?.[index] : null;
      const status = old?.status === 'complete' ? 'complete' : ['running', 'paused'].includes(old?.status) ? 'paused' : 'idle';
      const elapsed = status === 'complete' ? duration : Math.max(0, Math.min(duration, Number(old?.elapsed) || 0));
      return [ownerId, record.id, index + 1, status, 0, elapsed, duration, token(), null, timestamp, timestamp];
    });
  }

  // Use at most 90 bound values per statement, below D1's 100-parameter limit.
  function inserts(table, columns, values, guard, guardValues) {
    const result = [];
    const width = Math.max(1, Math.floor((90 - guardValues.length) / columns.length));
    for (let start = 0; start < values.length; start += width) {
      const portion = values.slice(start, start + width);
      const placeholders = portion.map(() => '(' + columns.map(() => '?').join(',') + ')').join(',');
      result.push(statement(`INSERT OR REPLACE INTO ${table} (${columns.join(',')}) SELECT * FROM (VALUES ${placeholders}) WHERE ${guard}`, ...portion.flat(), ...guardValues));
    }
    return result;
  }

  const jobColumns = ['owner_id', 'business_id', 'stage', 'status', 'started_at', 'elapsed_ms', 'duration_ms', 'token', 'last_error', 'created_at', 'updated_at'];
  function encoded(value) {
    const result = JSON.stringify(value);
    if (new TextEncoder().encode(result).byteLength > MAX_ROW) throw new Error('Generated output exceeds the per-row storage limit.');
    return result;
  }

  function outputStatements(ownerId, businessId, stage, output, generatedAt, guard, guardValues) {
    if (!Array.isArray(output?.ideas) || !Array.isArray(output?.selectedIds) || !output.evaluations || typeof output.evaluations !== 'object') throw new Error('The stage engine returned invalid output.');
    const provider = output.provider || 'simulation';
    const outputRow = [ownerId, businessId, stage, provider, generatedAt, encoded(output.ideas), encoded(output.selectedIds)];
    const queries = inserts('stage_outputs', ['owner_id', 'business_id', 'stage', 'provider', 'generated_at', 'ideas_json', 'selected_ids_json'], [outputRow], guard, guardValues);
    const evaluations = Object.entries(output.evaluations).map(([ideaId, ratings]) => {
      const id = Number(ideaId);
      if (!Number.isInteger(id) || id < 1 || id > 100 || !Array.isArray(ratings)) throw new Error('The stage engine returned invalid evaluations.');
      return [ownerId, businessId, stage, id, encoded(ratings), provider, generatedAt];
    });
    queries.push(...inserts('idea_evaluations', ['owner_id', 'business_id', 'stage', 'idea_id', 'ratings_json', 'provider', 'generated_at'], evaluations, guard, guardValues));
    if(output.research||output.usage||output.dossierRunId||output.marketingRunId||output.businessContextRef)queries.push(...inserts('stage_metadata',['owner_id','business_id','stage','metadata_json'],[[ownerId,businessId,stage,encoded({research:output.research||null,usage:output.usage||null,...(output.businessContextRef?{businessContextRef:output.businessContextRef}:{}),...(output.dossierRunId?{dossierRunId:output.dossierRunId}:{}),...(output.marketingRunId?{marketingRunId:output.marketingRunId,marketingPrepared:output.marketingPrepared===true}:{})})]],guard,guardValues));
    return queries;
  }

  async function findBusiness(ownerId, id) {
    const row = await first('SELECT * FROM businesses WHERE owner_id=? AND id=?', ownerId, id);
    if (!row) fail(404, 'Business not found.');
    return row;
  }

  function hydrate(row, jobRows, outputRows,metadataRows=[],evaluationRows=[],dossierRows=[]) {
    const record = JSON.parse(row.record_json);
    record.params.innovationLevel??='standard';record.params.ideaDiversity??='balanced';record.params.planCount??=record.params.forgePolicyVersion===1?10:100;
    record.revision = row.revision;
    record.savedAt = row.updated_at;
    record.phases = durations.map((duration, index) => {
      const job = jobRows.find(item => item.stage === index + 1);
      const autoResume = liveStage(index+1)?{enabled:!record.archivedAt&&(job?.status==='running'||job?.status==='paused'&&!!job.last_error),intervalMs:AUTO_RESUME_INTERVAL,nextAttemptAt:!record.archivedAt&&job?.status==='paused'&&job.last_error?job.updated_at+AUTO_RESUME_INTERVAL:null}:undefined;
      if(forge&&record.params.forgePolicyVersion!==1&&autoResume){autoResume.enabled=false;autoResume.nextAttemptAt=null;}
      return job ? { status: job.status, started: job.started_at, elapsed: job.elapsed_ms, duration: job.duration_ms, updatedAt:job.updated_at, ...(job.last_error ? { error: job.last_error } : {}),...(autoResume?{autoResume}:{}) }
        : { status: 'idle', started: 0, elapsed: 0, duration };
    });
    record.results = Object.fromEntries(outputRows.map(output => {
      const count=evaluationRows.find(item=>item.stage===output.stage)?.agent_count;
      const ideas=JSON.parse(output.ideas_json).map(idea=>{const clean={...idea};delete clean.report;const dossier=output.stage===1?dossierRows.find(item=>item.idea_id===idea.id):null;if(dossier)clean.report=dossierDescriptor(dossier,row.id);return clean;});
      return [output.stage, {stage:output.stage,ideas,selectedIds:JSON.parse(output.selected_ids_json),provider:output.provider,generatedAt:output.generated_at,...JSON.parse(metadataRows.find(meta=>meta.stage===output.stage)?.metadata_json||'{}'),...(Number.isInteger(count)&&count>=0?{agentCount:count}:{})}];
    }));
    if (!record.meta.startedOn && record.phases.every(phase => phase.status === 'complete')) {
      record.meta.status = 'validation';
      record.meta.nextAction = record.results?.[4]?.provider==='sales'?'Commercial review complete. Review owner-recorded outcomes and receipts.':'Demo preparation complete. Review simulated results before planning a real test.';
    }
    return record;
  }

  async function business(ownerId, id) {
    const row = await findBusiness(ownerId, id);
    const jobRows = await rows('SELECT * FROM jobs WHERE owner_id=? AND business_id=? ORDER BY stage', ownerId, id);
    const outputRows = await rows('SELECT * FROM stage_outputs WHERE owner_id=? AND business_id=? ORDER BY stage', ownerId, id);
    const metadataRows=await rows('SELECT * FROM stage_metadata WHERE owner_id=? AND business_id=?',ownerId,id);
    const evaluationRows=await rows('SELECT stage,MIN(json_array_length(ratings_json)) AS agent_count FROM idea_evaluations WHERE owner_id=? AND business_id=? GROUP BY stage',ownerId,id);
    const dossierRows=await rows('SELECT d.idea_id,d.page_count,d.generated_at,d.provider,d.model '+visibleDossiers+' AND d.business_id=?',ownerId,id);
    return enrich(hydrate(row, jobRows, outputRows,metadataRows,evaluationRows,dossierRows),ownerId);
  }

  async function workspace(ownerId) {
    const records = await rows('SELECT * FROM businesses WHERE owner_id=? ORDER BY created_at,id', ownerId);
    const jobRows = await rows('SELECT * FROM jobs WHERE owner_id=? ORDER BY stage', ownerId);
    const outputRows = await rows('SELECT * FROM stage_outputs WHERE owner_id=? ORDER BY stage', ownerId);
    const metadataRows=await rows('SELECT * FROM stage_metadata WHERE owner_id=?',ownerId);
    const evaluationRows=await rows('SELECT business_id,stage,MIN(json_array_length(ratings_json)) AS agent_count FROM idea_evaluations WHERE owner_id=? GROUP BY business_id,stage',ownerId);
    const dossierRows=await rows('SELECT d.business_id,d.idea_id,d.page_count,d.generated_at,d.provider,d.model '+visibleDossiers,ownerId);
    return { businesses: await Promise.all(records.map(row => enrich(hydrate(row, jobRows.filter(job => job.business_id === row.id), outputRows.filter(output => output.business_id === row.id),metadataRows.filter(meta=>meta.business_id===row.id),evaluationRows.filter(item=>item.business_id===row.id),dossierRows.filter(item=>item.business_id===row.id)),ownerId))), provider: capabilities().pmf.provider,capabilities:capabilities() };
  }

  async function complete(job) {
    const key = `${job.owner_id}\0${job.business_id}\0${job.stage}\0${job.token}`;
    if (activeCompletions.has(key)) return false;
    activeCompletions.add(key);
    activeJobs.set(key,{owner:job.owner_id,business:job.business_id,stage:job.stage,token:job.token});
    try {
      const source = await business(job.owner_id, job.business_id);
      const generatedAt = iso(now());
      const output = await generate(source, job.stage, generatedAt,{ownerId:job.owner_id,businessId:job.business_id,jobToken:job.token});
      const fence = token(), timestamp = now();
      const guardValues = [job.owner_id, job.business_id, job.stage, fence];
      const queries = [
        statement("UPDATE jobs SET status=?,started_at=0,elapsed_ms=duration_ms,token=?,last_error=NULL,updated_at=? WHERE owner_id=? AND business_id=? AND stage=? AND token=? AND status='running'", output.marketingPrepared===true?'paused':'complete',fence, timestamp, job.owner_id, job.business_id, job.stage, job.token),
        statement(`UPDATE businesses SET revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND ${jobGuard}`, timestamp, job.owner_id, job.business_id, ...guardValues),
        ...outputStatements(job.owner_id, job.business_id, job.stage, output, generatedAt, jobGuard, guardValues),
        ...insightTransition(job.owner_id,job.business_id,job.stage,output.marketingPrepared===true?'prepared':'completed',fence,timestamp)
      ];
      const result = await db.batch(queries);
      return !!result[0]?.meta?.changes;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 || error?.code==='lease_busy' || error?.name==='AbortError') return false;
      const fence = token(), timestamp = now();
      const elapsed = Math.max(0, Math.min(job.duration_ms, job.elapsed_ms + Math.max(0, timestamp - job.started_at)));
      // Never mark a failed generation complete, nor expose provider errors/secrets.
      const publicError=generationError(error);
      await db.batch([
        statement("UPDATE jobs SET status='paused',started_at=0,elapsed_ms=?,token=?,last_error=?,updated_at=? WHERE owner_id=? AND business_id=? AND stage=? AND token=? AND status='running'", elapsed, fence, publicError, timestamp, job.owner_id, job.business_id, job.stage, job.token),
        statement(`UPDATE businesses SET revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND ${jobGuard}`, timestamp, job.owner_id, job.business_id, job.owner_id, job.business_id, job.stage, fence),
        ...insightTransition(job.owner_id,job.business_id,job.stage,'paused',fence,timestamp)
      ]);
      return false;
    } finally { activeCompletions.delete(key);activeJobs.delete(key); }
  }

  async function resumeDue(ownerId) {
    if(![1,2,3].some(liveStage))return;
    let cursor=null,attempts=0;
    // Keyset pagination skips obsolete brief snapshots without letting eight
    // ineligible records permanently hide a later resumable project.
    while(attempts<8){
      const candidates=await rows(`SELECT j.*,b.revision FROM jobs j JOIN businesses b ON b.owner_id=j.owner_id AND b.id=j.business_id WHERE COALESCE(json_extract(b.record_json,'$.archivedAt'),0)=0 AND j.stage IN (${[1,2,3].filter(liveStage).join(',')}) AND j.status='paused' AND j.last_error IS NOT NULL AND j.updated_at<=? AND EXISTS(SELECT 1 FROM pmf_runs r WHERE r.owner_id=j.owner_id AND r.business_id=j.business_id AND r.stage=j.stage AND r.status!='superseded')${ownerId?' AND j.owner_id=?':''}${cursor?' AND (j.updated_at,j.owner_id,j.business_id,j.stage)>(?,?,?,?)':''} ORDER BY j.updated_at,j.owner_id,j.business_id,j.stage LIMIT 32`,now()-AUTO_RESUME_INTERVAL,...(ownerId?[ownerId]:[]),...(cursor||[]));
      if(!candidates.length)return;
      for(const job of candidates){
        cursor=[job.updated_at,job.owner_id,job.business_id,job.stage];
        try{
          // Runtime enrichment excludes runs belonging to an obsolete brief. A
          // failed live run may resume; a fresh or imported project may not start.
          const current=await business(job.owner_id,job.business_id);if(forge&&current.params.forgePolicyVersion!==1)continue;
          if(current.phases[job.stage-1].status!=='paused'||!current.phases[job.stage-1].autoResume?.enabled)continue;
          attempts++;
          await stageAction(job.owner_id,job.business_id,job.stage,'start',{expectedRevision:job.revision});
        }catch(error){
          if(error instanceof ApiError&&error.status===404)continue;
          if(error instanceof ApiError&&error.status===409){
            const latest=await first('SELECT j.token,j.status,j.last_error,b.revision FROM jobs j JOIN businesses b ON b.owner_id=j.owner_id AND b.id=j.business_id WHERE j.owner_id=? AND j.business_id=? AND j.stage=?',job.owner_id,job.business_id,job.stage);
            if(!latest||latest.token!==job.token||latest.revision!==job.revision||latest.status!=='paused'||!latest.last_error)continue;
          }
          const fence=token(),timestamp=now(),message=error instanceof ApiError?error.message:generationError(error);
          // Failed readiness checks also wait another 20 minutes. Both the job
          // token and project revision fence a concurrent pause/reset/delete.
          await db.batch([
            statement("UPDATE jobs SET token=?,last_error=?,updated_at=? WHERE owner_id=? AND business_id=? AND stage=? AND token=? AND status='paused' AND last_error IS NOT NULL AND updated_at=? AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND revision=?)",fence,message,timestamp,job.owner_id,job.business_id,job.stage,job.token,job.updated_at,job.owner_id,job.business_id,job.revision),
            statement(`UPDATE businesses SET revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND ${jobGuard}`,timestamp,job.owner_id,job.business_id,job.owner_id,job.business_id,job.stage,fence)
          ]);
        }
        if(attempts>=8)return;
      }
      if(candidates.length<32)return;
    }
  }

  async function processDue(ownerId,{allowLive=true,dispatchLive=false}={}) {
    if(allowLive)await resumeDue(ownerId);
    // Leave room for reads and recovery writes within a hosted D1 invocation.
    // A subsequent local tick or workspace poll continues a larger backlog.
    // Exclude active work before LIMIT, so a long first project cannot starve
    // later projects. One JSON parameter keeps this below D1's bind limit.
    const active=JSON.stringify([...activeJobs.values()]);
    const liveStages=[1,2,3].filter(liveStage),liveSql=liveStages.join(',');
    const due = await rows(`SELECT * FROM jobs WHERE status='running' AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=jobs.owner_id AND id=jobs.business_id AND ${notArchived})${liveStages.length?` AND (stage IN (${liveSql}) OR started_at + duration_ms - elapsed_ms <= ?)`:" AND started_at + duration_ms - elapsed_ms <= ?"}${!allowLive&&liveStages.length?` AND stage NOT IN (${liveSql})`:''}${ownerId ? ' AND owner_id=?' : ''} AND NOT EXISTS(SELECT 1 FROM json_each(?) a WHERE json_extract(a.value,'$.owner')=jobs.owner_id AND json_extract(a.value,'$.business')=jobs.business_id AND json_extract(a.value,'$.stage')=jobs.stage AND json_extract(a.value,'$.token')=jobs.token) ORDER BY updated_at LIMIT 8`, now(), ...(ownerId ? [ownerId] : []),active);
    let completed = 0;
    for (const job of due)if(allowLive||!liveStage(job.stage)){
      if(dispatchLive&&liveStage(job.stage)){
        let task;
        task=complete(job).catch(()=>false).finally(()=>backgroundTasks.delete(task));
        backgroundTasks.add(task);
      }else if(await complete(job))completed+=1;
    }
    return { completed };
  }

  async function create(ownerId, input) {
    const record = normalize(input.record);if(forge){record.params.forgePolicyVersion=1;if(input.record.params.planCount===undefined)record.params.planCount=10;if(record.params.planCount>10)fail(400,'FORGE starts with 1–10 plans. The default funnel is 10 → 6 → 4 → 2.');}
    const mutation = token(), timestamp = now();
    const guardValues = [ownerId, record.id, mutation];
    const result = await db.batch([
      statement('INSERT INTO businesses(owner_id,id,record_json,revision,mutation_token,created_at,updated_at) VALUES(?,?,?,1,?,?,?) ON CONFLICT(owner_id,id) DO NOTHING', ownerId, record.id, encoded(record), mutation, timestamp, timestamp),
      ...inserts('jobs', jobColumns, initialJobs(ownerId, record, timestamp), businessGuard, guardValues)
    ]);
    if (!result[0]?.meta?.changes) fail(409, 'A business with that ID already exists.');
    return json({ business: await business(ownerId, record.id) }, 201);
  }

  async function update(ownerId, id, input) {
    const row = await findBusiness(ownerId, id);
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision !== row.revision) fail(409, 'This business changed. Refresh it before saving again.');
    if (!input.record || input.record.id !== id) fail(400, 'The business ID must match the URL.');
    const old = JSON.parse(row.record_json), nextParams = params(input.record.params,old.params);
    const changed = JSON.stringify(canonicalParams(old.params)) !== JSON.stringify(canonicalParams(nextParams));
    const next = { ...old, params: nextParams, created: old.created || !!input.record.created,
      activeStep: Math.max(0, Math.min(4, Number(input.record.activeStep) || 0)),
      meta: metadata(input.record.meta || {}, old.meta) };
    if (changed && !next.meta.startedOn) next.meta.status = 'planning';
    const mutation = token(), timestamp = now();
    const guardValues = [ownerId, id, mutation];
    const queries = [statement('UPDATE businesses SET record_json=?,revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=?', encoded(next), mutation, timestamp, ownerId, id, input.expectedRevision)];
    if (changed) {
      queries.push(...invalidateResearch(ownerId,id,timestamp,guardValues));
      queries.push(statement(`DELETE FROM jobs WHERE owner_id=? AND business_id=? AND ${businessGuard}`, ownerId, id, ...guardValues));
      queries.push(statement(`DELETE FROM stage_outputs WHERE owner_id=? AND business_id=? AND ${businessGuard}`, ownerId, id, ...guardValues));
      queries.push(...inserts('jobs', jobColumns, initialJobs(ownerId, next, timestamp), businessGuard, guardValues));
    }
    const result = await db.batch(queries);
    if (!result[0]?.meta?.changes) fail(409, 'This business changed. Refresh it before saving again.');
    if(changed&&typeof engine?.cancel==='function')await engine.cancel(ownerId,id,{invalidate:true,staleOnly:true});
    return json({ business: await business(ownerId, id) });
  }

  async function remove(ownerId,id,input) {
    const row=await findBusiness(ownerId,id);
    if(!Number.isInteger(input.expectedRevision)||input.expectedRevision<1)fail(400,'Provide the current project revision before deleting it.');
    if(input.expectedRevision!==row.revision)fail(409,'This business changed. Refresh it before deleting it.');
    // Foreign-key cascades remove all jobs, saved results and research data in
    // the same atomic write. The mutation token also fences a deleted/recreated ID.
    const results=await db.batch([
      statement('INSERT INTO workspace_imports(owner_id,token,created_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND revision=? AND mutation_token=?) ON CONFLICT(owner_id) DO NOTHING',ownerId,token(),now(),ownerId,id,input.expectedRevision,row.mutation_token),
      statement('DELETE FROM businesses WHERE owner_id=? AND id=? AND revision=? AND mutation_token=?',ownerId,id,input.expectedRevision,row.mutation_token)
    ]);
    if(!results[1]?.meta?.changes){
      if(!await first('SELECT id FROM businesses WHERE owner_id=? AND id=?',ownerId,id))fail(404,'Business not found.');
      fail(409,'This business changed. Refresh it before deleting it.');
    }
    if(typeof engine?.cancelDeleted==='function')await engine.cancelDeleted(ownerId,id);
    pitches?.cancelDeleted?.(ownerId,id);
    sales?.cancelDeleted?.(ownerId,id);crm?.cancelDeleted?.(ownerId,id);
    return json({deletedId:id});
  }

  async function archive(ownerId,id,input) {
    const row=await findBusiness(ownerId,id);
    if(typeof input.archived!=='boolean')fail(400,'Choose whether to archive or restore the project.');
    if(!Number.isInteger(input.expectedRevision)||input.expectedRevision!==row.revision)fail(409,'This project changed. Refresh before archiving or restoring it.');
    const record=JSON.parse(row.record_json),timestamp=now(),mutation=token(),guardValues=[ownerId,id,mutation];
    if(Boolean(record.archivedAt)===input.archived)return json({business:await business(ownerId,id)});
    record.archivedAt=input.archived?timestamp:null;
    const queries=[statement('UPDATE businesses SET record_json=?,revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=? AND mutation_token=?',encoded(record),mutation,timestamp,ownerId,id,row.revision,row.mutation_token)];
    if(input.archived){
      queries.push(
        statement(`UPDATE jobs SET elapsed_ms=CASE WHEN status='running' THEN MIN(duration_ms,elapsed_ms+MAX(0,?-started_at)) ELSE elapsed_ms END,status=CASE WHEN status='running' THEN 'paused' ELSE status END,started_at=0,token=CASE WHEN status IN ('running','paused') THEN ? ELSE token END,last_error=NULL,updated_at=? WHERE owner_id=? AND business_id=? AND ${businessGuard}`,timestamp,token(),timestamp,ownerId,id,...guardValues),
        statement(`UPDATE pmf_runs SET status='paused',lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND business_id=? AND status IN ('running','paused') AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        statement(`UPDATE project_pitches SET status='failed',error='Project archived. Restore it before requesting a new version.',lease_expires=0,updated_at=? WHERE owner_id=? AND business_id=? AND status IN ('queued','running') AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        statement(`UPDATE marketing_campaigns SET automation_enabled=0,revision=revision+1,updated_at=? WHERE owner_id=? AND business_id=? AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        statement(`UPDATE marketing_posts SET status='draft',updated_at=? WHERE status='scheduled' AND campaign_id IN (SELECT id FROM marketing_campaigns WHERE owner_id=? AND business_id=?) AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        statement(`UPDATE marketing_media_jobs SET status='cancelled',error='Project archived.',lease_token='',lease_expires=0,updated_at=? WHERE status IN ('queued','running') AND campaign_id IN (SELECT id FROM marketing_campaigns WHERE owner_id=? AND business_id=?) AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        statement(`UPDATE sales_workspaces SET revision=revision+1,updated_at=? WHERE owner_id=? AND business_id=? AND ${businessGuard}`,timestamp,ownerId,id,...guardValues),
        ...['sales_automation_settings','sales_email_settings'].map(table=>statement(`UPDATE ${table} SET enabled=0,updated_at=? WHERE workspace_id IN (SELECT id FROM sales_workspaces WHERE owner_id=? AND business_id=?) AND ${businessGuard}`,timestamp,ownerId,id,...guardValues)),
        statement(`UPDATE sales_ai_jobs SET status='cancelled',error='Project archived.',retry_at=NULL,lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND business_id=? AND status IN ('queued','running','failed') AND ${businessGuard}`,timestamp,ownerId,id,...guardValues)
      );
    }
    const result=await db.batch(queries);
    if(!result[0]?.meta?.changes)fail(409,'This project changed. Refresh before archiving or restoring it.');
    if(input.archived){
      pitches?.cancelDeleted?.(ownerId,id);
      sales?.cancelDeleted?.(ownerId,id);crm?.cancelDeleted?.(ownerId,id);
      if(typeof engine?.cancel==='function')await engine.cancel(ownerId,id,{staleOnly:true,unfinishedOnly:true});
    }
    return json({business:await business(ownerId,id)});
  }

  async function stageAction(ownerId, id, stage, action, input) {
    const row = await findBusiness(ownerId, id);
    const record = JSON.parse(row.record_json);
    if(record.archivedAt)fail(409,'This project is archived. Restore it before continuing.');
    if (input.expectedRevision !== undefined && input.expectedRevision !== row.revision) fail(409, 'This business changed. Refresh it before continuing.');
    const job = await first('SELECT * FROM jobs WHERE owner_id=? AND business_id=? AND stage=?', ownerId, id, stage);
    if (!job) fail(404, 'Stage not found.');
    if (action === 'start') {
      await validateStart(stage,ownerId,id);
      if (!record.created) fail(409, 'Save your project parameters before starting a stage.');
      if (stage > 1) {
        const previous = await first('SELECT status FROM jobs WHERE owner_id=? AND business_id=? AND stage=?', ownerId, id, stage - 1);
        if (previous?.status !== 'complete') fail(409, 'Complete the previous stage before continuing.');
      }
      if (job.status === 'running' || job.status === 'complete') return json({ business: await business(ownerId, id) });
    } else if (job.status !== 'running'&&!(liveStage(stage)&&job.status==='paused'&&job.last_error)) return json({ business: await business(ownerId, id) });
    const timestamp = now(), fence = token();
    const elapsed = action === 'pause'&&job.status==='running' ? Math.max(0, Math.min(job.duration_ms, job.elapsed_ms + Math.max(0, timestamp - job.started_at))) : job.elapsed_ms;
    const result = await db.batch([
      statement('UPDATE jobs SET status=?,started_at=?,elapsed_ms=?,token=?,last_error=NULL,updated_at=? WHERE owner_id=? AND business_id=? AND stage=? AND token=? AND status=? AND EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND revision=?)', action === 'start' ? 'running' : 'paused', action === 'start' ? timestamp : 0, elapsed, fence, timestamp, ownerId, id, stage, job.token, job.status, ownerId, id, row.revision),
      statement(`UPDATE businesses SET revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND ${jobGuard}`, timestamp, ownerId, id, ownerId, id, stage, fence),
      ...insightTransition(ownerId,id,stage,action==='start'?'started':'paused',fence,timestamp)
    ]);
    if (!result[0]?.meta?.changes) {
      const latest = await business(ownerId, id);
      const status = latest.phases[stage - 1].status;
      // Equivalent concurrent actions and an already completed stage are safe
      // to acknowledge. A changed brief needs an explicit refresh instead.
      if (status === 'complete' || status === (action === 'start' ? 'running' : 'paused')) return json({ business: latest });
      fail(409, 'This business changed. Refresh it before continuing.');
    }
    if(action==='pause'&&typeof engine?.cancel==='function')await engine.cancel(ownerId,id,{jobToken:job.token});
    return json({ business: await business(ownerId, id) });
  }

  async function restart(ownerId,id,stage,input){
    if(![1,2,3].includes(stage))fail(400,'Only the first three stages can be restarted here.');
    const row=await findBusiness(ownerId,id);
    if(!Number.isInteger(input.expectedRevision)||input.expectedRevision!==row.revision)fail(409,'This business changed. Refresh it before restarting.');
    await validateStart(stage,ownerId,id);
    const record=JSON.parse(row.record_json);
    if(!record.created)fail(409,'Save your project parameters first.');
    if(stage>1){const previous=await first('SELECT status FROM jobs WHERE owner_id=? AND business_id=? AND stage=?',ownerId,id,stage-1);if(previous?.status!=='complete')fail(409,'Complete the previous stage first.');}
    const mutation=token(),timestamp=now(),guardValues=[ownerId,id,mutation];
    const result=await db.batch([
      statement('UPDATE businesses SET revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=?',mutation,timestamp,ownerId,id,row.revision),
      ...invalidateResearch(ownerId,id,timestamp,guardValues,stage),
      statement(`DELETE FROM jobs WHERE owner_id=? AND business_id=? AND stage>=? AND ${businessGuard}`,ownerId,id,stage,...guardValues),
      statement(`DELETE FROM stage_outputs WHERE owner_id=? AND business_id=? AND stage>=? AND ${businessGuard}`,ownerId,id,stage,...guardValues),
      ...inserts('jobs',jobColumns,initialJobs(ownerId,record,timestamp).filter(job=>job[2]>=stage),businessGuard,guardValues)
    ]);
    if(!result[0].meta?.changes)fail(409,'This business changed. Refresh it before restarting.');
    if(typeof engine?.cancel==='function')await engine.cancel(ownerId,id,{invalidate:true,staleOnly:true,fromStage:stage});
    return stageAction(ownerId,id,stage,'start',{});
  }

  async function launch(ownerId, id, input) {
    const row = await findBusiness(ownerId, id);
    if (input.expectedRevision !== undefined && input.expectedRevision !== row.revision) fail(409, 'This business changed. Refresh it before continuing.');
    const record = await business(ownerId, id);
    if (!record.phases.every(phase => phase.status === 'complete')) fail(409, 'Complete all four stages before launching the business.');
    if (record.meta.startedOn) return json({ business: record });
    record.meta.startedOn = date(); record.meta.status = 'active';
    record.meta.nextAction = 'Track sales, costs and your first customers.';
    record.meta.activity.unshift({ date: date(), label: record.results?.[4]?.provider==='sales'?'Business launched':'Demo business launched', description: record.results?.[4]?.provider==='sales'?'Sales outcomes are saved. Continue recording opportunities and receipts in Sales.':'Validation is complete. Operating revenue starts at €0.' });
    delete record.results; delete record.revision; delete record.phases;
    const result = await statement('UPDATE businesses SET record_json=?,revision=revision+1,mutation_token=?,updated_at=? WHERE owner_id=? AND id=? AND revision=?', encoded(record), token(), now(), ownerId, id, row.revision).run();
    if (!result.meta?.changes) fail(409, 'This business changed. Refresh it before launching.');
    return json({ business: await business(ownerId, id) });
  }

  async function importWorkspace(ownerId, input) {
    if (!Array.isArray(input.businesses) || input.businesses.length > 100) fail(400, 'Import an array of at most 100 businesses.');
    if (await first('SELECT id FROM businesses WHERE owner_id=? LIMIT 1', ownerId)) fail(409, 'This workspace already contains businesses.');
    if (!input.businesses.length) return json(await workspace(ownerId));
    const records = input.businesses.map(value => normalize(value, true));
    if (new Set(records.map(record => record.id)).size !== records.length) fail(400, 'Imported business IDs must be unique.');
    const mutation = token(), timestamp = now(), guardValues = [ownerId, mutation];
    const queries = [statement('INSERT INTO workspace_imports(owner_id,token,created_at) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM businesses WHERE owner_id=?) ON CONFLICT(owner_id) DO NOTHING', ownerId, mutation, timestamp, ownerId)];
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index], legacy = input.businesses[index];
      const jobs = initialJobs(ownerId, record, timestamp, legacy);
      // Imported stages must remain sequential; an incomplete earlier stage
      // invalidates any claimed completed later stage.
      let unlocked = true;
      for (const job of jobs) { if (!unlocked) { job[3] = 'idle'; job[5] = 0; } if (job[3] !== 'complete') unlocked = false; }
      queries.push(...inserts('businesses', ['owner_id', 'id', 'record_json', 'revision', 'mutation_token', 'created_at', 'updated_at'], [[ownerId, record.id, encoded(record), 1, mutation, timestamp, timestamp]], importGuard, guardValues));
      queries.push(...inserts('jobs', jobColumns, jobs, importGuard, guardValues));
      const generationRecord = { ...record, phases: jobs.map(item => ({ status: item[3], started: item[4], elapsed: item[5] })), results: {} };
      for (const job of jobs) {
        if (job[3] !== 'complete') continue;
        const generatedAt = iso(timestamp);
        const output = await generate(generationRecord, job[2], generatedAt,{imported:true,ownerId,businessId:record.id});
        generationRecord.results[job[2]] = { stage: job[2], ideas: output.ideas, selectedIds: output.selectedIds, provider: output.provider || 'simulation', generatedAt };
        queries.push(...outputStatements(ownerId, record.id, job[2], output, generatedAt, importGuard, guardValues));
      }
    }
    const result = await db.batch(queries);
    if (!result[0]?.meta?.changes) fail(409, 'This workspace was initialized by another request. Refresh it to continue.');
    return json(await workspace(ownerId));
  }

  async function fetch(request, ownerId, actorId=null) {
    try {
      if (typeof ownerId !== 'string' || !ownerId || ownerId.length > 256) fail(401, 'Sign in to open your workspace.');
      const url = new URL(request.url);
      const method = request.method.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) fail(405, 'Method not allowed.');
      if (method !== 'GET') {
        const origin = request.headers.get('origin');
        if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') fail(403, 'Requests must come from this application.');
      }
      const path = url.pathname.replace(/\/$/, '');
      if(path==='/api/my-work'){if(!myWork)fail(422,'My work requires the Node/Hetzner workspace.');try{return await myWork.handle(request,ownerId,actorId||ownerId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if (method === 'GET' && path === '/api/config') return json({ mode: 'server', provider: capabilities().pmf.provider, durations,capabilities:capabilities() });
      if(method==='GET'&&path==='/api/ai-logs/export')return await aiLogExport(ownerId,url);
      if(method==='GET'&&path==='/api/ai-logs')return await aiLogs(ownerId,url);
      const aiLog=path.match(/^\/api\/ai-logs\/([^/]+)$/);
      if(method==='GET'&&aiLog){let logId;try{logId=decodeURIComponent(aiLog[1]);}catch{fail(400,'Invalid AI log ID.');}return await aiLogDetail(ownerId,logId);}
      if (method === 'GET' && path === '/api/workspace') { await processDue(ownerId,{allowLive:false}); return json(await workspace(ownerId)); }
      if (method === 'POST' && path === '/api/import') return await importWorkspace(ownerId, await body(request));
      if (method === 'POST' && path === '/api/businesses') return await create(ownerId, await body(request));
      const match = path.match(/^\/api\/businesses\/([^/]+)(?:\/(.*))?$/);
      if (!match) fail(404, 'API endpoint not found.');
      let id;
      try { id = decodeURIComponent(match[1]); } catch { fail(400, 'Invalid business ID.'); }
      if (!validId(id)) fail(400, 'Invalid business ID.');
      const suffix = match[2] || '';
      if(/^forge(?:\/|$)/.test(suffix)){if(!forge)fail(422,'FORGE operating model requires the Node server.');try{return await forge.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(forge&&method!=='GET'&&/^sales\/(?:workspaces\/[^/]+\/)?(?:quotes|receipts)(?:\/|$)/.test(suffix)){const b=await business(ownerId,id);if(b.params.forgePolicyVersion===1){let quoteId=null;const action=/^sales\/workspaces\/([^/]+)\/(?:quotes\/([^/]+)\/status|receipts(?:\/([^/]+)\/void)?)$/.exec(suffix);if(action){if(action[2])quoteId=action[2];else if(action[3])quoteId=(await first('SELECT r.quote_id FROM sales_receipts r JOIN sales_workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.id=? AND w.owner_id=? AND w.business_id=?',action[3],action[1],ownerId,id))?.quote_id;else {try{quoteId=(await request.clone().json()).quoteId;}catch{fail(400,'Enter valid receipt data.');}}}const annual=quoteId&&await first("SELECT id FROM forge_pilots WHERE owner_id=? AND business_id=? AND status='closed' AND (json_extract(data_json,'$.annualQuoteId')=? OR EXISTS(SELECT 1 FROM json_each(data_json,'$.renewalOffers') r WHERE json_extract(r.value,'$.quoteId')=?))",ownerId,id,quoteId,quoteId);if(!annual)fail(409,'Create paid-pilot and annual offers, and record pilot payments, in Operating model → Paid pilots. Frozen FORGE contracts cannot be changed through legacy quotes.');}}
      if(/^finance(?:\/|$)/.test(suffix)){if(!finance)fail(422,'Financial models require the Node/Hetzner workspace.');try{return await finance.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(/^crm(?:\/|$)/.test(suffix)){if(!crm)fail(422,'CRM requires the Node/Hetzner workspace.');try{return await crm.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<600)fail(error.status,error.message);throw error;}}
      if(/^knowledge(?:\/|$)/.test(suffix)){if(!knowledge)fail(422,'Project thesis and evidence require the Node/Hetzner server.');try{return await knowledge.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(/^pilots(?:\/|$)/.test(suffix)){if(!pilots)fail(422,'Comparative pilots require the Node/Hetzner server.');try{return await pilots.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(/^operations(?:\/|$)/.test(suffix)){if(!operations)fail(422,'Project operations require the Node/Hetzner server.');try{return await operations.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(/^(?:insights$|saved-work(?:\/|$)|pilot(?:\/|$))/.test(suffix)){if(!insights)fail(422,'Project insights require the Node/Hetzner server workspace.');try{return await insights.handle(request,ownerId,await business(ownerId,id),suffix,actorId);}catch(error){if(Number.isInteger(error.status)&&error.status>=400&&error.status<500)fail(error.status,error.message);throw error;}}
      if(method==='GET'&&suffix==='website-context'){const b=await first('SELECT record_json FROM businesses WHERE owner_id=? AND id=?',ownerId,id);if(!b)fail(404,'Business not found.');const website=JSON.parse(b.record_json).params.website;const saved=website?await first('SELECT snapshot_json FROM website_contexts WHERE owner_id=? AND business_id=? AND website_url=?',ownerId,id,website):null;return json({website:website||null,context:saved?JSON.parse(saved.snapshot_json):null});}
      if(method==='POST'&&suffix==='archive')return await archive(ownerId,id,await body(request));
      if(method!=='GET'&&method!=='DELETE'&&JSON.parse((await findBusiness(ownerId,id)).record_json).archivedAt)fail(409,'This project is archived. Restore it before making changes.');
      if(/^pitches(?:\/|$)/.test(suffix)){if(!pitches)fail(422,'Project pitches require the Node/Hetzner server workspace.');return await pitches.handle(request,ownerId,id,suffix);}
      if(startingInputs&&/^starting-(?:documents|point)(?:\/|$)/.test(suffix)){const response=await startingInputs.handle(request,ownerId,id,suffix);if(response)return response;}
      if(sales&&/^sales(?:\/|$)/.test(suffix))return await sales.handle(request,ownerId,id,suffix);
      if(marketing&&/^marketing(?:\/|$)/.test(suffix)){const response=await marketing.handle(request,ownerId,id,suffix,actorId);if(response)return response;}
      if (method === 'DELETE' && !suffix) return await remove(ownerId,id,await body(request));
      if (method === 'PUT' && !suffix) return await update(ownerId, id, await body(request));
      if (method === 'POST' && suffix === 'launch') return await launch(ownerId, id, await body(request, true));
      const action = suffix.match(/^stages\/([1-4])\/(start|pause|restart)$/);
      if(method==='POST'&&action&&action[2]==='restart')return await restart(ownerId,id,Number(action[1]),await body(request));
      if (method === 'POST' && action) return await stageAction(ownerId, id, Number(action[1]), action[2], await body(request, true));
      const report=suffix.match(/^plans\/(\d{1,3})\/(report|pdf)$/);
      if(method==='GET'&&report){
        await findBusiness(ownerId,id);
        const ideaId=Number(report[1]);if(ideaId<1||ideaId>100)fail(400,'Invalid idea ID.');
        const columns=report[2]==='pdf'?'d.pdf_bytes':'d.document_json';
        const saved=await first('SELECT '+columns+',d.page_count,d.generated_at,d.provider,d.model '+visibleDossiers+' AND d.business_id=? AND d.idea_id=?',ownerId,id,ideaId);
        if(!saved)fail(404,'This detailed report is not available. Complete a detailed Product Market Fit run first.');
        if(report[2]==='report')return json({report:JSON.parse(saved.document_json),metadata:dossierMetadata(saved)});
        const bytes=saved.pdf_bytes instanceof ArrayBuffer?new Uint8Array(saved.pdf_bytes):saved.pdf_bytes;
        return new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="BusinessEngine-${id}-plan-${String(ideaId).padStart(3,'0')}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Length':String(bytes.byteLength)}});
      }
      const evaluation = suffix.match(/^evaluations\/([1-4])\/(\d{1,3})$/);
      if (method === 'GET' && evaluation) {
        await findBusiness(ownerId, id);
        await processDue(ownerId,{allowLive:false});
        const ideaId = Number(evaluation[2]);
        if (ideaId < 1 || ideaId > 100) fail(400, 'Invalid idea ID.');
        const stage=Number(evaluation[1]);
        const result = await first('SELECT ratings_json,provider,generated_at FROM idea_evaluations WHERE owner_id=? AND business_id=? AND stage=? AND idea_id=?', ownerId, id, stage, ideaId);
        if (!result) fail(404, 'This evaluation is not available. Complete the stage first.');
        const savedResearch=await first('SELECT metadata_json FROM stage_metadata WHERE owner_id=? AND business_id=? AND stage=?',ownerId,id,stage);
        let research=stage>=2?JSON.parse(savedResearch?.metadata_json||'{}').research:undefined;
        if(stage>=2){
          const strategy=await first("SELECT json_extract(idea.value,'$.gtm.research') AS research_json FROM stage_outputs o,json_each(o.ideas_json) idea WHERE o.owner_id=? AND o.business_id=? AND o.stage=? AND o.provider=? AND json_extract(idea.value,'$.id')=?",ownerId,id,stage,result.provider,ideaId);
          if(strategy?.research_json)research={...research,...JSON.parse(strategy.research_json)};
        }
        if(stage===1){
          const document=await first('SELECT d.document_json '+visibleDossiers+' AND d.business_id=? AND d.idea_id=?',ownerId,id,ideaId);
          if(document){
            const metadata=await first('SELECT metadata_json FROM stage_metadata WHERE owner_id=? AND business_id=? AND stage=1',ownerId,id);
            const shared=JSON.parse(metadata?.metadata_json||'{}').research||{},dossier=JSON.parse(document.document_json);
            const sources=new Map([...(Array.isArray(shared.sources)?shared.sources:[]),...(Array.isArray(dossier.sources)?dossier.sources:[])].map(source=>[source.id,source]));
            research={...shared,sources:[...sources.values()]};
          }
        }
        return json({ ratings: JSON.parse(result.ratings_json), provider: result.provider, generatedAt: result.generated_at,...(research?{research}:{}) });
      }
      fail(404, 'API endpoint not found.');
    } catch (error) {
      return json({ error: error instanceof ApiError ? error.message : 'The server could not complete this request.' }, error instanceof ApiError ? error.status : 500);
    }
  }

  return { fetch, processDue,async drainBackground(){while(backgroundTasks.size)await Promise.allSettled([...backgroundTasks]);} };
}
