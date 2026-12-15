import {ACTIVE_SALES_SQL} from './sales-state.mjs';
import {randomUUID} from 'node:crypto';
const modelId=value=>typeof value==='string'&&value.length<=120&&!/^(sk-|AIza|AQ[._-]|tvly-|munitoai_)/i.test(value)&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(value);
const stages=['Project','PMF preparation','Go-To-Market','Marketing','Sales'];
export function createProjectOperations({db,engine,marketing,email,now=Date.now}){
  const st=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>st(sql,...args).first(),all=async(sql,...args)=>(await st(sql,...args).all()).results||[];
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
  const json=data=>Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  const limitRow=(owner,id)=>one('SELECT request_limit AS requestLimit,token_limit AS tokenLimit,media_limit AS mediaLimit,revision,updated_at AS updatedAt FROM project_limits WHERE owner_id=? AND business_id=?',owner,id);
  async function usage(owner,id){
    const rows=await all(`SELECT id,stage,'research' AS operation,status,json_extract(config_json,'$.provider') AS provider,config_json,requests,input_tokens AS inputTokens,output_tokens AS outputTokens,tokens,reserved_tokens AS reservedTokens,request_limit AS requestLimit,token_limit AS tokenLimit,created_at AS createdAt FROM pmf_runs WHERE owner_id=? AND business_id=?
      UNION ALL SELECT id,0,'pitch',status,provider,json_object('model',model),requests,input_tokens,output_tokens,input_tokens+output_tokens,reserved_tokens,3,token_limit,created_at FROM project_pitches WHERE owner_id=? AND business_id=?
      UNION ALL SELECT id,4,'sales',status,provider,json_object('model',model),requests,input_tokens,output_tokens,input_tokens+output_tokens,reserved_tokens,3,token_limit,created_at FROM sales_ai_jobs WHERE owner_id=? AND business_id=?
      UNION ALL SELECT id,0,'crm',status,provider,json_object('model',model),requests,input_tokens,output_tokens,input_tokens+output_tokens,reserved_tokens,2,0,created_at FROM crm_ai_jobs WHERE owner_id=? AND business_id=? ORDER BY createdAt`,owner,id,owner,id,owner,id,owner,id);
    const totals={requests:0,inputTokens:0,outputTokens:0,tokens:0,reservedTokens:0};
    const groups=new Map();
    for(const row of rows){for(const key of Object.keys(totals))totals[key]+=row[key];const provider=['openai','gemini','munito'].includes(row.provider)?row.provider:'unknown';const key=row.operation+':'+row.stage+':'+provider;
      if(!groups.has(key))groups.set(key,{operation:row.operation,stage:row.stage,provider,label:row.operation==='pitch'?'Project pitches':row.operation==='sales'?'Sales drafts':row.operation==='crm'?'CRM drafts':stages[row.stage],requests:0,tokens:0,reservedTokens:0,runs:0});
      const group=groups.get(key);group.runs++;group.requests+=row.requests;group.tokens+=row.tokens;group.reservedTokens+=row.reservedTokens;
    }
    const callGroups=await all(`WITH calls AS (
      SELECT run_id,call_id,provider,model,MAX(CAST(json_extract(details_json,'$.stage') AS INTEGER)) AS stage,
      MAX(CASE WHEN event='request_started' THEN 1 ELSE 0 END) AS started,
      MAX(CASE WHEN event='request_failed' OR http_status>=400 THEN 1 ELSE 0 END) AS failed,
      MAX(CASE WHEN event='usage_recorded' THEN sequence END) AS usage_sequence
      FROM ai_communication_logs WHERE owner_id=? AND business_id=? AND call_id IS NOT NULL GROUP BY run_id,call_id,provider,model
    ) SELECT c.provider,COALESCE(json_extract(u.details_json,'$.actualModel'),c.model) AS model,c.model AS requestedModel,COALESCE(c.stage,0) AS stage,SUM(c.started) AS attempts,SUM(c.failed) AS failedAttempts,
      SUM(CASE WHEN c.started=1 AND u.total_tokens IS NOT NULL THEN 1 ELSE 0 END) AS knownUsageCalls,
      SUM(COALESCE(u.input_tokens,0)) AS inputTokens,SUM(COALESCE(u.output_tokens,0)) AS outputTokens,SUM(COALESCE(u.total_tokens,0)) AS tokens,
      SUM(COALESCE(json_extract(u.details_json,'$.searchCredits'),0)) AS searchCredits,SUM(COALESCE(json_extract(u.details_json,'$.webSearchCalls'),0)) AS webSearchCalls
      FROM calls c LEFT JOIN ai_communication_logs u ON u.sequence=c.usage_sequence GROUP BY c.provider,c.model,c.stage,json_extract(u.details_json,'$.actualModel')`,owner,id);
    const rates=await all('SELECT id,provider,model,input_usd_per_million AS inputUsdPerMillion,output_usd_per_million AS outputUsdPerMillion,source,as_of AS asOf,created_at AS recordedAt FROM project_price_rates WHERE owner_id=? AND business_id=? ORDER BY created_at DESC,rowid DESC',owner,id);
    let pricedSubtotal=0,unknownCalls=0,knownTokens=0;
    for(const group of callGroups){group.model=modelId(group.model)?group.model:null;group.requestedModel=modelId(group.requestedModel)?group.requestedModel:null;const rate=rates.find(r=>r.provider===group.provider&&r.model===group.model);knownTokens+=group.tokens;
      const priceable=!!rate&&group.knownUsageCalls===group.attempts&&group.tokens===group.inputTokens+group.outputTokens;
      group.estimatedUsd=priceable?(group.inputTokens*rate.inputUsdPerMillion+group.outputTokens*rate.outputUsdPerMillion)/1e6:null;
      group.rate=rate||null;if(group.estimatedUsd!==null)pricedSubtotal+=group.estimatedUsd;if(group.estimatedUsd===null||group.searchCredits>0||group.webSearchCalls>0)unknownCalls+=group.attempts;
    }
    unknownCalls+=Math.max(0,totals.requests-callGroups.reduce((n,r)=>n+r.attempts,0));
    const complete=unknownCalls===0&&knownTokens===totals.tokens&&totals.reservedTokens===0&&callGroups.reduce((n,r)=>n+r.attempts,0)===totals.requests;
    const media=await all('SELECT j.kind,j.status,COUNT(*) AS count FROM marketing_media_jobs j JOIN marketing_campaigns c ON c.id=j.campaign_id WHERE c.owner_id=? AND c.business_id=? GROUP BY j.kind,j.status',owner,id);
    const emailAttempts=await one('SELECT COUNT(*) AS count FROM sales_email_attempts a JOIN sales_email_outbox o ON o.id=a.outbox_id JOIN sales_email_sequences s ON s.id=o.sequence_id JOIN sales_workspaces w ON w.id=s.workspace_id WHERE w.owner_id=? AND w.business_id=?',owner,id);
    const social=await one('SELECT COALESCE(SUM(p.attempts),0) AS count FROM marketing_posts p JOIN marketing_campaigns c ON c.id=p.campaign_id WHERE c.owner_id=? AND c.business_id=?',owner,id);
    const domains=await all('SELECT status,sandbox,SUM(cost_cents) AS quotedCents,COUNT(*) AS count FROM domain_orders WHERE owner_id=? AND business_id=? GROUP BY status,sandbox',owner,id);
    const runs=rows.map(row=>{let config={};try{config=JSON.parse(row.config_json);}catch{}return {id:row.id,stage:row.stage,operation:row.operation,status:row.status,provider:['openai','gemini','munito'].includes(row.provider)?row.provider:'unknown',models:[...new Set(['model','research','planning','evaluation'].map(k=>config[k]).filter(modelId))],requests:row.requests,tokens:row.tokens,reservedTokens:row.reservedTokens,requestLimit:row.requestLimit,tokenLimit:row.tokenLimit};});
    return {totals,runs,groups:[...groups.values()],callGroups,rates,limits:await limitRow(owner,id)||{requestLimit:null,tokenLimit:null,mediaLimit:null,revision:0,updatedAt:null},
      cost:{currency:'USD',estimatedUsd:complete&&totals.requests>0?pricedSubtotal:null,pricedSubtotalUsd:pricedSubtotal,unpricedCalls:unknownCalls,confirmedBilledUsd:null,computedAt:now(),method:'User-entered current input/output rates applied to recorded calls. A subtotal excludes unpriced services and unknown usage. This is not an invoice or a USD spending cap.'},
      external:{media,totalMediaRequests:media.reduce((n,r)=>n+r.count,0),emailAttempts:emailAttempts.count,socialAttempts:social.count,domains,domainCurrency:'USD',notice:'Postiz/search credits, social and email charges are unknown. Domain amounts are saved quoted commitments, separated from sandbox and uncertain orders; they are not imported invoices.'}};
  }
  async function readiness(owner,record,consumption){
    const capabilities=engine?.capabilities?.()||{pmf:{provider:'simulation',ready:true}},connection=await marketing?.readiness?.(owner,record.id)||{connected:false,campaigns:[]},delivery=email?.readiness?.()||{ready:false,reason:'Email delivery is unavailable.'};
    const limits=consumption.limits,t=consumption.totals,capHit=limits.requestLimit!==null&&t.requests>=limits.requestLimit||limits.tokenLimit!==null&&t.tokens+t.reservedTokens>=limits.tokenLimit;
    const actions=[];
    function action(id,title,stage,checks,review=false,simulation=false){const blocked=record.archivedAt||checks.some(c=>!c.ok);actions.push({id,title,stage,state:blocked?'blocked':simulation?'simulation':review?'review_required':'ready',checks:[...(record.archivedAt?[{label:'Active project',ok:false,detail:'Restore this archived project before continuing.'}]:[]),...checks]});}
    for(const stage of [1,2,3]){
      const provided=record.results?.[stage]?.provided,upstream=record.results?.[stage-1]?.provider;
      const selected=stage===1?capabilities.pmf:stage===2?capabilities.gtm:capabilities.marketing;
      const simulated=selected?.provider==='simulation'||upstream==='simulation',ready=simulated||selected?.ready===true;
      action('research-'+stage,stages[stage],stage,[{label:'Project brief',ok:!!record.created,detail:record.created?'Saved':'Save the project parameters first.'},{label:'Stage input',ok:!provided&&(stage===1||record.phases[stage-2]?.status==='complete'),detail:provided?'This stage uses supplied input. Change Start from Step to generate it.':stage===1?'Your saved idea and constraints':'Complete the previous stage first.'},{label:simulated?'Simulation':'AI and search configuration',ok:ready,detail:simulated?'This stage uses simulation. No external model is called.':capabilities.pmf?.reason||'Configured on this server. Access, billing credit and current quota are verified only by the provider when a request is made.'},{label:'Project request/token allowance',ok:simulated||!capHit,detail:capHit?'A project cap is reached. Review Usage and limits.':'The next request must also fit its token reservation and the existing run limit.'}],false,simulated);
    }
    const hasCampaign=connection.campaigns.length>0,mediaHit=limits.mediaLimit!==null&&consumption.external.totalMediaRequests>=limits.mediaLimit;
    for(const kind of ['image','video'])action('generate-'+kind,'Generate '+kind,3,[{label:'Prepared Marketing campaign',ok:hasCampaign,detail:'Prepare Marketing assets first.'},{label:'Postiz connection',ok:connection.connected,detail:connection.connected?'Saved connection can be read. Refresh accounts in Marketing to verify remote access.':'Connect Postiz from Marketing → Connections.'},{label:'Generation connector',ok:connection[kind+'Enabled']===true,detail:'Generation uses the configured Postiz connector; available credits and model access are not checked by this read.'},{label:'Project media allowance',ok:!mediaHit,detail:mediaHit?'Media request cap reached. Review Usage and limits.':'Review the prompt and credit confirmation before requesting a version.'}],true);
    action('publish-website','Publish generated website',3,[{label:'Generated website draft',ok:connection.campaigns.some(c=>!c.existingWebsite),detail:hasCampaign?'Existing websites are retained; generated drafts can be reviewed and published from Marketing.':'Prepare Marketing first. No Postiz, registrar or email account is required to host a generated draft.'}],true);
    action('publish-social','Publish social campaign',3,[{label:'Prepared Marketing campaign',ok:hasCampaign,detail:'Review each campaign and its destination.'},{label:'Postiz connection',ok:connection.connected,detail:'Connect Postiz from Marketing → Connections.'},{label:'Cached social accounts',ok:connection.accountCount>0,detail:'Refresh connections, choose accounts and review approved media in Marketing.'}],true);
    const salesId=record.results?.[4]?.salesWorkspaceId,currentSales=salesId?await one('SELECT id FROM sales_workspaces WHERE id=? AND owner_id=? AND business_id=? AND '+ACTIVE_SALES_SQL,salesId,owner,record.id):null,settings=currentSales?await one('SELECT enabled FROM sales_email_settings WHERE workspace_id=? AND EXISTS(SELECT 1 FROM sales_workspaces WHERE id=? AND owner_id=? AND business_id=?)',salesId,salesId,owner,record.id):null;
    action('send-email','Send Sales offers and follow-ups',4,[{label:'Sales workspace',ok:!!currentSales,detail:'Open Sales after Marketing selection or provide the Sales starting inputs.'},{label:'Resend configuration',ok:delivery.ready===true,detail:delivery.reason||'Configured. Provider acceptance and delivery are checked when sending.'},{label:'Project email activation',ok:!!settings?.enabled,detail:'Enable delivery in Sales, then review and approve the recipient and the exact messages.'}],true);
    return {checkedAt:now(),verification:'Read-only local configuration and saved state. No remote health, paid generation, publishing or email call is made. Final action checks and approvals still apply.',actions};
  }
  async function input(request){if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415,'Use JSON settings.');const raw=await request.text();if(Buffer.byteLength(raw)>6000)fail(413,'Settings are too large.');try{const value=JSON.parse(raw);if(!value||Array.isArray(value)||typeof value!=='object')throw Error();return value;}catch{fail(400,'Provide valid settings.');}}
  const writable=record=>{if(record.archivedAt)fail(409,'Restore this project before changing its settings.');};
  async function handle(request,owner,record,suffix,actor){
    if(request.method==='GET'&&suffix==='operations'){const consumption=await usage(owner,record.id);return json({usage:consumption,readiness:await readiness(owner,record,consumption)});}
    if(request.method==='GET'&&suffix==='operations/export'){const consumption=await usage(owner,record.id);return json({application:'BusinessEngine',project:{id:record.id,name:record.params.name},exportedAt:now(),usage:consumption,readiness:await readiness(owner,record,consumption)});}
    if(request.method==='PUT'&&suffix==='operations/limits'){
      writable(record);const b=await input(request);if(Object.keys(b).some(k=>!['requestLimit','tokenLimit','mediaLimit','expectedRevision'].includes(k))||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0)fail(400,'Provide the current limit revision.');
      for(const [key,max] of [['requestLimit',10000000],['tokenLimit',10000000000],['mediaLimit',100000]])if(b[key]!==null&&(!Number.isSafeInteger(b[key])||b[key]<1||b[key]>max))fail(400,'Enter positive whole-number limits or leave them blank.');
      const result=await st(`INSERT INTO project_limits(owner_id,business_id,request_limit,token_limit,media_limit,revision,updated_at,actor_id) SELECT ?,?,?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0) AND (?=0 OR EXISTS(SELECT 1 FROM project_limits WHERE owner_id=? AND business_id=?))
        ON CONFLICT(owner_id,business_id) DO UPDATE SET request_limit=excluded.request_limit,token_limit=excluded.token_limit,media_limit=excluded.media_limit,revision=project_limits.revision+1,updated_at=excluded.updated_at,actor_id=excluded.actor_id WHERE project_limits.revision=?`,owner,record.id,b.requestLimit,b.tokenLimit,b.mediaLimit,now(),actor||null,owner,record.id,b.expectedRevision,owner,record.id,b.expectedRevision).run();
      if(!result.meta?.changes)fail(409,'Project limits changed or the project was archived. Refresh before saving.');return json({limits:await limitRow(owner,record.id)});
    }
    if(request.method==='POST'&&suffix==='operations/rates'){
      writable(record);const b=await input(request);if(Object.keys(b).some(k=>!['provider','model','inputUsdPerMillion','outputUsdPerMillion','source','asOf'].includes(k))||!['openai','gemini','munito'].includes(b.provider)||!modelId(b.model))fail(400,'Choose a provider and valid model ID.');
      if(![b.inputUsdPerMillion,b.outputUsdPerMillion].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000000)||typeof b.source!=='string'||b.source.trim().length<5||b.source.length>500||typeof b.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.asOf)||!Number.isFinite(Date.parse(b.asOf))||new Date(b.asOf).toISOString().slice(0,10)!==b.asOf)fail(400,'Enter valid USD rates, a pricing source and its date.');
      const saved=await st(`INSERT INTO project_price_rates(id,owner_id,business_id,provider,model,input_usd_per_million,output_usd_per_million,source,as_of,created_at,actor_id) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM businesses WHERE owner_id=? AND id=? AND COALESCE(json_extract(record_json,'$.archivedAt'),0)=0)`,randomUUID(),owner,record.id,b.provider,b.model,b.inputUsdPerMillion,b.outputUsdPerMillion,b.source.trim(),b.asOf,now(),actor||null,owner,record.id).run();if(!saved.meta?.changes)fail(409,'Project no longer accepts changes.');return json({saved:true});
    }
    fail(405,'Project operation is not supported.');
  }
  return {handle};
}
