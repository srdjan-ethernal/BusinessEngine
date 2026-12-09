import {createHash, randomUUID} from 'node:crypto';
import {createOpenAIClient, OpenAIRequestError} from './openai-client.mjs';
import {createGeminiClient} from './gemini-client.mjs';
import {createMunitoClient,DEFAULT_MUNITO_MODEL,MUNITO_EU_BASE_URL,validMunitoModel} from './munito-client.mjs';
import {createTavilyClient} from './tavily-client.mjs';
import {createLivePmf, PMF_RESEARCH_AREAS, pmfWorkTotal} from './live-pmf.mjs';
import {agentDefinitions} from './engine.mjs';
import {canonicalBrief,projectPlanCount,projectAgentIds} from './project-parameters.mjs';
import {DOSSIER_VERSION,DOSSIER_PAGE_COUNT} from './dossier-spec.mjs';
import {createDossierStore} from './dossier-store.mjs';
import {publicResearchError,researchFailure} from './research-errors.mjs';
import {createAiLogStore} from './ai-log-store.mjs';

const abort = () => new DOMException('The research run was paused, replaced, or claimed by another worker.', 'AbortError');
const integer = (value, fallback, min, max) => Number.isInteger(Number(value)) && Number(value)>=min && Number(value)<=max ? Number(value) : fallback;
const briefHash = params => createHash('sha256').update(JSON.stringify(canonicalBrief(params))).digest('hex');
const encode = value => {const result=JSON.stringify(value);if(Buffer.byteLength(result)>1900000)throw new Error('Research checkpoint exceeds its storage limit');return result;};

export function createRuntimeEngine({db,env={},simulation,agents=simulation?.agentDefinitions,client:injectedClient,livePmf:injectedPmf,documentVersion=DOSSIER_VERSION,now=Date.now,leaseMs=60000,heartbeatMs=10000}={}) {
  if(!db||typeof simulation?.generateStage!=='function')throw new Error('A database and simulation provider are required');
  if(![0,DOSSIER_VERSION].includes(documentVersion))throw new Error('Unsupported business document format');
  const roster=agents||agentDefinitions,agentIds=roster.map(agent=>agent.id),agentCount=agentIds.length,assessments=agentCount*100,workTotal=pmfWorkTotal(agentCount,documentVersion);
  const dossierStore=createDossierStore({db,now});
  const communicationLogs=createAiLogStore({db,now,secrets:Object.entries(env).filter(([key,value])=>/(?:API_KEY|PASSWORD|SECRET)(?:$|_)|(?:^|_)TOKEN$/i.test(key)&&typeof value==='string'&&value.length).map(([,value])=>value)});
  const requested=env.BUSINESS_ENGINE_PMF_PROVIDER===undefined?'simulation':env.BUSINESS_ENGINE_PMF_PROVIDER;
  const provider=['openai','gemini','munito','simulation'].includes(requested)?requested:'unavailable';
  const live=provider!=='simulation',supported=['openai','gemini','munito'].includes(provider),externalSearch=['gemini','munito'].includes(provider);
  const prefix=provider==='munito'?'MUNITO':provider==='gemini'?'GEMINI':'OPENAI';
  const displayName=provider==='munito'?'Munito (EU)':provider==='gemini'?'Gemini':provider==='openai'?'OpenAI':provider==='simulation'?'Simulation':'Unavailable provider';
  const keyEnv=supported?prefix+'_API_KEY':null;
  const requestedSearch=env[prefix+'_SEARCH_PROVIDER']===undefined?'tavily':env[prefix+'_SEARCH_PROVIDER'];
  const searchProvider=externalSearch?(requestedSearch==='tavily'?'tavily':'unavailable'):null;
  const searchKeyEnv=externalSearch?'TAVILY_API_KEY':null;
  const searchNotice=provider==='munito'?'Munito inference uses the EU endpoint. Public web search uses Tavily separately. Both services have limited free quotas; your account settings determine billing.':provider==='gemini'?'Gemini and Tavily have limited free quotas. Your provider account settings determine billing.':null;
  const defaultModel=provider==='munito'?DEFAULT_MUNITO_MODEL:provider==='gemini'?'gemini-3.5-flash-lite':'gpt-6.1-terra';
  const model=env[prefix+'_PMF_MODEL']||defaultModel;
  const config={
    provider,model,
    researchModel:env[prefix+'_RESEARCH_MODEL']||model,
    planningModel:env[prefix+'_PLANNING_MODEL']||model,
    evaluationModel:env[prefix+'_EVALUATION_MODEL']||model,
    concurrency:integer(env[prefix+'_PMF_CONCURRENCY'],externalSearch?1:3,1,4)
  };
  const requestLimit=integer(env[prefix+'_PMF_MAX_REQUESTS'],externalSearch?1000:900,1,10000);
  const tokenLimit=integer(env[prefix+'_PMF_MAX_TOKENS'],12000000,1000,100000000);
  config.documentVersion=documentVersion;
  config.maxRequests=requestLimit;
  const models={research:config.researchModel,planning:config.planningModel,evaluation:config.evaluationModel};
  const validModel=value=>provider==='munito'?validMunitoModel(value):typeof value==='string'&&!/^(?:sk-|AIza|AQ[._-]|tvly-|munitoai_)/i.test(value)&&(provider==='gemini'?/^gemini-[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/:/^[A-Za-z0-9][A-Za-z0-9._:-]{1,100}$/).test(value);
  const modelsValid=[config.model,...Object.values(models)].every(validModel);
  const searchClient=searchProvider==='tavily'?createTavilyClient({apiKey:env.TAVILY_API_KEY}):null;
  const client=supported?(injectedClient||(provider==='munito'?createMunitoClient:provider==='gemini'?createGeminiClient:createOpenAIClient)({apiKey:env[keyEnv],model:config.model,...(externalSearch?{searchClient}:{})})):null;
  const keyReady=Boolean(client?.ready);
  const ready=!live||supported&&modelsValid&&keyReady&&(!externalSearch||searchProvider==='tavily'&&searchClient.ready);
  const active=new Map();
  let closed=false;
  const statement=(sql,...values)=>db.prepare(sql).bind(...values);
  const one=(sql,...values)=>statement(sql,...values).first();
  const all=async(sql,...values)=>(await statement(sql,...values).all()).results||[];
  const currentJob='EXISTS(SELECT 1 FROM jobs j WHERE j.owner_id=pmf_runs.owner_id AND j.business_id=pmf_runs.business_id AND j.stage=1 AND j.token=pmf_runs.job_token AND j.status=\'running\')';
  const guard=`id=? AND lease_token=? AND lease_expires>? AND status='running' AND ${currentJob}`;
  const projectRoster=record=>{const ids=projectAgentIds(record.params,roster);return roster.filter(agent=>ids.includes(agent.id));};
  function savedProvider(run){try{return JSON.parse(run.config_json).provider||'openai';}catch{return 'openai';}}
  function sameRoster(saved,expectedIds=agentIds){return Array.isArray(saved?.agentIds)&&saved.agentIds.length===expectedIds.length&&saved.agentIds.every((id,index)=>id===expectedIds[index]);}
  function sameConfiguration(snapshot){try{const saved=JSON.parse(snapshot);return (saved.provider||'openai')===provider&&Object.entries(models).every(([key,value])=>saved[key]===value)&&(!externalSearch||saved.searchProvider===searchProvider)&&(provider!=='munito'||saved.endpoint===MUNITO_EU_BASE_URL);}catch{return false;}}

  function capabilities(){return {pmf:{provider,displayName,keyEnv,ready,reason:provider==='unavailable'?'Set BUSINESS_ENGINE_PMF_PROVIDER to openai, gemini, munito, or simulation on the server.':supported&&!modelsValid?`Configure valid ${displayName} model IDs on the server.`:live&&!keyReady?`Configure ${keyEnv} on the server to enable ${displayName} research and agent assessments.`:externalSearch&&searchProvider!=='tavily'?`Set ${prefix}_SEARCH_PROVIDER to tavily on the server.`:externalSearch&&!searchClient.ready?`Configure TAVILY_API_KEY on the server to enable source research with ${displayName}.`:null,models:supported&&modelsValid?models:null,searchProvider,searchKeyEnv,searchNotice,...(provider==='munito'?{endpoint:MUNITO_EU_BASE_URL,region:'EU'}:{}),requestLimit,tokenLimit,concurrency:config.concurrency,agentCount,assessments,workTotal,plans:100,documentVersion:live?documentVersion:0,reportPages:live&&documentVersion===DOSSIER_VERSION?DOSSIER_PAGE_COUNT:0,reports:live&&documentVersion===DOSSIER_VERSION?100:0}};}
  function validateStart(stage){if(live&&stage===1&&!ready){const error=new Error(capabilities().pmf.reason);error.code='configuration';error.status=422;throw error;}}

  async function cancel(ownerId,businessId,{invalidate=false,exceptParams,jobToken,staleOnly=false}={}) {
    const keep=exceptParams?briefHash(exceptParams):null;
    const conditions=['owner_id=?','business_id=?'];const values=[ownerId,businessId];
    if(jobToken){conditions.push('job_token=?');values.push(jobToken);}
    if(keep){conditions.push('brief_hash!=?');values.push(keep);}
    if(staleOnly)conditions.push(`NOT (${currentJob})`);
    await statement(`UPDATE pmf_runs SET status=CASE WHEN status='superseded' OR ? THEN 'superseded' ELSE 'paused' END,lease_token='',lease_expires=0,updated_at=? WHERE ${conditions.join(' AND ')}`,invalidate?1:0,now(),...values).run();
    const cancelled=await all(`SELECT id,job_token FROM pmf_runs WHERE ${conditions.join(' AND ')} AND lease_token=''`,...values);
    for(const run of cancelled){const entry=active.get(run.id);if(entry?.jobToken===run.job_token)entry.controller.abort(abort());}
  }

  async function cancelDeleted(ownerId,businessId) {
    // Run IDs are unique across project incarnations. Only abort controllers
    // whose own durable run disappeared, even if this project ID was recreated.
    for(const [runId,entry] of [...active])if(entry.ownerId===ownerId&&entry.businessId===businessId){
      if(!await one('SELECT id FROM pmf_runs WHERE id=? AND owner_id=? AND business_id=?',runId,ownerId,businessId))entry.controller.abort(abort());
    }
  }

  async function enrichBusiness(record,ownerId){
    const planCount=projectPlanCount(record.params),selectedIds=projectAgentIds(record.params,roster),selectedCount=selectedIds.length;
    const phase=record.phases[0],result=record.results?.[1],storedProvider=result?.provider,complete=phase.status==='complete';
    if(complete&&!['openai','gemini','munito'].includes(storedProvider)){
      const savedCount=result?.agentCount||selectedCount;
      Object.assign(phase,{live:false,provider:storedProvider||'simulation',agentCount:savedCount,assessments:savedCount*(result?.ideas?.length||100),workTotal:pmfWorkTotal(savedCount,0,result?.ideas?.length||planCount),documentVersion:0,rosterChanged:false});return record;
    }
    const run=await one("SELECT * FROM pmf_runs WHERE owner_id=? AND business_id=? AND brief_hash=? AND status!='superseded' ORDER BY created_at DESC LIMIT 1",ownerId,record.id,briefHash(record.params));
    if(phase.autoResume&&(!live||!run&&phase.status==='paused'))phase.autoResume={...phase.autoResume,enabled:false,nextAttemptAt:null};
    if(live||run||['openai','gemini','munito'].includes(storedProvider)){
      const saved=run?JSON.parse(run.config_json):null,savedStats=run?JSON.parse(run.progress_json):{};
      // Snapshots predating roster IDs used the original 24-role team. Only
      // historical metadata uses that count; new work always uses the roster.
      const savedCount=complete&&result?.agentCount?result.agentCount:saved?.agentIds?.length||savedStats.agentCount||(savedStats.evaluationsTotal?Math.round(savedStats.evaluationsTotal/(savedStats.plansTotal||100)):run?24:selectedCount);
      const savedVersion=run?saved.documentVersion||0:complete?0:documentVersion;
      const savedPlans=savedStats.plansTotal||planCount;
      const savedWorkTotal=savedStats.total||pmfWorkTotal(savedCount,savedVersion,savedPlans),savedAssessments=savedStats.evaluationsTotal||savedCount*savedPlans;
      const stats={phase:complete?'complete':'ready',completed:complete?savedWorkTotal:0,total:savedWorkTotal,researchCompleted:complete?PMF_RESEARCH_AREAS.length:0,researchTotal:PMF_RESEARCH_AREAS.length,plansCompleted:complete?savedPlans:0,plansTotal:savedPlans,evaluationsCompleted:complete?savedAssessments:0,evaluationsTotal:savedAssessments,reportsCompleted:complete&&savedVersion===DOSSIER_VERSION?savedPlans:0,reportsTotal:savedVersion===DOSSIER_VERSION?savedPlans:0,planResearchCompleted:complete&&savedVersion===DOSSIER_VERSION?savedPlans:0,planResearchTotal:savedVersion===DOSSIER_VERSION?savedPlans:0,...savedStats,agentCount:savedCount};
      Object.assign(phase,{live:true,documentVersion:savedVersion,provider:complete&&storedProvider?storedProvider:run?savedProvider(run):provider,agentCount:savedCount,assessments:savedAssessments,rosterChanged:!complete&&Boolean(run)&&!sameRoster(saved,selectedIds),progress:complete?100:Math.min(99,Math.floor((stats.completed||0)/savedWorkTotal*100)),workTotal:savedWorkTotal,message:stats.phase||'ready',stats,lastFailure:complete?null:savedStats.lastFailure||null,runId:run?.id||null,usage:run?{requests:run.requests,tokens:run.tokens,reservedTokens:run.reserved_tokens,inputTokens:run.input_tokens,outputTokens:run.output_tokens,webSearchCalls:run.search_calls,requestLimit:run.request_limit,tokenLimit:run.token_limit}:null});
    }
    return record;
  }

  async function generateStage(record,stage,generatedAt,context={}){
    if(closed)throw abort();
    if(!live||stage!==1||context.imported)return simulation.generateStage(record,stage,generatedAt);
    validateStart(stage);
    const {ownerId,businessId=record.id,jobToken}=context;
    if(!ownerId||!jobToken)throw new Error('Live research requires an authoritative job identity');
    const selected=projectRoster(record),agentIds=selected.map(agent=>agent.id),agentCount=selected.length;
    const pmf=injectedPmf||createLivePmf({client,agents:selected,config});
    const modelSnapshot=JSON.stringify({provider,...models,agentIds,documentVersion,...(externalSearch?{searchProvider}:{}),...(provider==='munito'?{endpoint:MUNITO_EU_BASE_URL}:{})});
    const planCount=projectPlanCount(record.params),runAssessments=agentCount*planCount;
    const hash=briefHash(record.params),timestamp=now(),id=randomUUID(),lease=randomUUID();
    // One non-superseded run per business prevents two processes starting duplicate paid work.
    await statement("UPDATE pmf_runs SET status='superseded',lease_token='',lease_expires=0,updated_at=? WHERE owner_id=? AND business_id=? AND brief_hash!=? AND status!='superseded' AND EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=1 AND token=? AND status='running')",timestamp,ownerId,businessId,hash,ownerId,businessId,jobToken).run();
    await statement(`INSERT INTO pmf_runs(id,owner_id,business_id,brief_hash,job_token,status,config_json,request_limit,token_limit,created_at,updated_at) SELECT ?,?,?,?,?,'paused',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=1 AND token=? AND status='running') ON CONFLICT DO NOTHING`,id,ownerId,businessId,hash,jobToken,modelSnapshot,requestLimit,tokenLimit,timestamp,timestamp,ownerId,businessId,jobToken).run();
    const run=await one("SELECT * FROM pmf_runs WHERE owner_id=? AND business_id=? AND brief_hash=? AND status!='superseded'",ownerId,businessId,hash);
    if(!run)throw abort();
    if(!sameRoster(JSON.parse(run.config_json),agentIds))throw new OpenAIRequestError('The agent roster changed. Restart Product Market Fit to use the current agent team.','model_configuration');
    if(!sameConfiguration(run.config_json))throw new OpenAIRequestError('Research provider or model settings changed. Restart Product Market Fit to use the new settings.','model_configuration');
    const runDocumentVersion=JSON.parse(run.config_json).documentVersion||0,runWorkTotal=pmfWorkTotal(agentCount,runDocumentVersion,planCount);
    if(![0,DOSSIER_VERSION].includes(runDocumentVersion))throw new OpenAIRequestError('The saved document format is unsupported. Restart Product Market Fit to create current reports.','model_configuration');
    const acquired=await statement("UPDATE pmf_runs SET status='running',job_token=?,lease_token=?,lease_expires=?,request_limit=?,token_limit=?,updated_at=? WHERE id=? AND (lease_expires<=? OR lease_token='') AND EXISTS(SELECT 1 FROM jobs WHERE owner_id=? AND business_id=? AND stage=1 AND token=? AND status='running')",jobToken,lease,timestamp+leaseMs,requestLimit,tokenLimit,timestamp,run.id,timestamp,ownerId,businessId,jobToken).run();
    if(!acquired.meta?.changes){const error=new Error('Another worker is processing this research run.');error.code='lease_busy';throw error;}
    const controller=new AbortController();
    if(closed)controller.abort(abort());
    const entry={ownerId,businessId,jobToken,hash,controller};active.set(run.id,entry);
    const args=()=>[run.id,lease,now()];
    async function check(){
      if(closed)controller.abort(abort());
      if(controller.signal.aborted)throw controller.signal.reason||abort();
      if(!await one(`SELECT id FROM pmf_runs WHERE ${guard}`,...args())){controller.abort(abort());throw controller.signal.reason;}
      if(closed||controller.signal.aborted)throw controller.signal.reason||abort();
    }
    const heartbeat=setInterval(async()=>{
      try{const changed=await statement(`UPDATE pmf_runs SET lease_expires=?,updated_at=? WHERE ${guard}`,now()+leaseMs,now(),...args()).run();if(!changed.meta?.changes)controller.abort(abort());}
      catch{controller.abort(abort());}
    },heartbeatMs);heartbeat.unref?.();
    try{
      await check();
      const output=await pmf.run(record,{
        signal:controller.signal,generatedAt,documentVersion:runDocumentVersion,previousFailure:JSON.parse(run.progress_json).lastFailure||null,
        async recordEvent(event){
          if(event.event==='request_started')await check();
          const recorded=await communicationLogs.record({...event,details:{...(event.kind?{kind:event.kind}:{}),...(event.attempt?{attempt:event.attempt}:{}),...event.details},ownerId,businessId,runId:run.id});
          if(event.event==='request_started'){if(!recorded.recorded)throw abort();await check();}
          return recorded;
        },
        async loadDossier(ideaId){await check();return dossierStore.load({runId:run.id,ownerId,businessId,ideaId});},
        async saveDossier(dossier,pdf){await check();return dossierStore.save({runId:run.id,ownerId,businessId,leaseToken:lease,dossier,pdf});},
        async load(key){await check();const saved=await one('SELECT value_json FROM pmf_checkpoints WHERE run_id=? AND task_key=?',run.id,key);return saved?JSON.parse(saved.value_json):null;},
        async save(key,value){
          await check();if(typeof key!=='string'||key.length>200)throw new Error('Invalid research checkpoint key');
          const result=await statement(`INSERT OR REPLACE INTO pmf_checkpoints(run_id,task_key,value_json,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${guard})`,run.id,key,encode(value),now(),...args()).run();
          if(!result.meta?.changes)throw abort();
        },
        async report(progress){
          await check();const completed=Math.max(0,Math.min(runWorkTotal,Number(progress.completed)||0));
          const normalizedProgress={...progress,total:runWorkTotal,agentCount,evaluationsTotal:runAssessments,researchTotal:PMF_RESEARCH_AREAS.length,plansTotal:planCount};
          await statement(`UPDATE pmf_runs SET completed=?,progress_json=json_patch(progress_json,?),updated_at=? WHERE ${guard} AND completed<=?`,completed,encode(normalizedProgress),now(),...args(),completed).run();
        },
        async reserveRequest(meta={}){
          await check();const reservation=randomUUID();
          const reserved=Math.ceil(Math.max(0,Number(meta.estimatedInputTokens)||0)+Math.max(0,Number(meta.maxOutputTokens)||0)+(meta.webSearch?25000:1024));
          const results=await db.batch([
            statement(`INSERT INTO pmf_requests(id,run_id,reserved_tokens,status,created_at) SELECT ?,?,?,'reserved',? WHERE EXISTS(SELECT 1 FROM pmf_runs WHERE ${guard} AND requests<request_limit AND tokens+reserved_tokens+?<=token_limit)`,reservation,run.id,reserved,now(),...args(),reserved),
            statement('UPDATE pmf_runs SET requests=requests+1,reserved_tokens=reserved_tokens+?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM pmf_requests WHERE id=?)',reserved,now(),run.id,reservation)
          ]);
          if(!results[0].meta?.changes){await check();const error=new OpenAIRequestError('This research run reached its configured request or token budget. Increase its limit on the server before resuming.','budget');throw error;}
          return reservation;
        },
        async recordUsage(usage={}){
          const request=await one('SELECT * FROM pmf_requests WHERE id=? AND run_id=?',usage.reservationId||'',run.id);
          if(!request)throw new Error('Model usage has no matching token reservation');
          if(request.status==='settled')return;
          const input=Math.max(0,Number(usage.inputTokens)||0),out=Math.max(0,Number(usage.outputTokens)||0),total=Math.max(input+out,Number(usage.totalTokens)||0),searches=Math.max(0,Number(usage.webSearchCalls)||0);
          // Usage accounting deliberately survives a pause/fence: a completed
          // external request may have been billed even if its result is discarded.
          const marker=randomUUID();
          await db.batch([
            statement("UPDATE pmf_requests SET status='settled',actual_tokens=?,settlement_token=? WHERE id=? AND run_id=? AND status='reserved'",total,marker,request.id,run.id),
            statement('UPDATE pmf_runs SET reserved_tokens=MAX(0,reserved_tokens-?),tokens=tokens+?,input_tokens=input_tokens+?,output_tokens=output_tokens+?,search_calls=search_calls+?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM pmf_requests WHERE id=? AND settlement_token=?)',request.reserved_tokens,total,input,out,searches,now(),run.id,request.id,marker)
          ]);
          const current=await one('SELECT tokens,token_limit FROM pmf_runs WHERE id=?',run.id);
          if(current.tokens>current.token_limit)throw new OpenAIRequestError('This research run reached its token budget. Increase its limit on the server before resuming.','budget');
        }
      });
      await check();
      if((output.documentVersion||0)!==runDocumentVersion)throw new OpenAIRequestError('The completed analysis does not match this run’s document format.','validation');
      if(runDocumentVersion===DOSSIER_VERSION){
        const documents=await all('SELECT idea_id FROM plan_dossiers WHERE run_id=? AND owner_id=? AND business_id=? AND page_count BETWEEN 20 AND 30',run.id,ownerId,businessId);
        const ids=new Set(documents.map(document=>document.idea_id));
        if(ids.size!==planCount||output.ideas.length!==planCount||new Set(output.ideas.map(idea=>idea.id)).size!==planCount||output.ideas.some(idea=>!ids.has(idea.id)))throw new OpenAIRequestError('All requested complete business PDFs must be saved before PMF can finish.','validation');
      }
      const finalized=await statement(`UPDATE pmf_runs SET status='complete',completed=?,updated_at=? WHERE ${guard}`,runWorkTotal,now(),...args()).run();
      if(!finalized.meta?.changes)throw abort();
      const ledger=await one('SELECT * FROM pmf_runs WHERE id=?',run.id);
      return {...output,...(output.documentVersion===DOSSIER_VERSION?{dossierRunId:run.id}:{}),usage:{...output.usage,inputTokens:ledger.input_tokens,outputTokens:ledger.output_tokens,totalTokens:ledger.tokens,webSearchCalls:ledger.search_calls,requests:ledger.requests,reservedTokens:ledger.reserved_tokens,requestLimit:ledger.request_limit,tokenLimit:ledger.token_limit}};
    }catch(error){
      if(error?.name!=='AbortError'&&!controller.signal.aborted){
        const latest=await one(`SELECT progress_json FROM pmf_runs WHERE ${guard}`,...args());
        if(latest){
          const previous=JSON.parse(latest.progress_json).lastFailure,failure=researchFailure(error,{provider,occurredAt:now(),previous,configurationMessage:capabilities().pmf.reason});
          await statement(`UPDATE pmf_runs SET progress_json=json_set(progress_json,'$.lastFailure',json(?)),updated_at=? WHERE ${guard}`,encode(failure),now(),...args()).run();
        }
      }
      throw error;
    }finally{
      clearInterval(heartbeat);if(active.get(run.id)===entry)active.delete(run.id);
      await statement("UPDATE pmf_runs SET lease_token='',lease_expires=0,status=CASE WHEN status='running' THEN 'paused' ELSE status END,updated_at=? WHERE id=? AND lease_token=?",now(),run.id,lease).run();
    }
  }

  return {agentDefinitions:roster,generateStage,capabilities,enrichBusiness,validateStart,cancel,cancelDeleted,describeError:error=>publicResearchError(error,{provider,configurationMessage:capabilities().pmf.reason}),isBackgroundStage:stage=>live&&stage===1,
    async close(){closed=true;for(const entry of active.values())entry.controller.abort(abort());}
  };
}
