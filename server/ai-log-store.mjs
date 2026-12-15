import {randomUUID} from 'node:crypto';

export const AI_LOG_PAYLOAD_BYTES=256*1024;
const providers=new Set(['openai','gemini','munito','tavily']);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value);
const count=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
const sensitive=(name,value)=>{
  const normalized=name.replace(/[^a-z0-9]/gi,'').toLowerCase();
  if(/^(?:authorization|proxyauthorization|auth|cookie|setcookie|password|passwd|secret|clientsecret|privatekey|credential|credentials)$/.test(normalized)||/apikey$/.test(normalized))return true;
  // Counts such as inputTokens or tokens remain numeric; token credentials in
  // custom headers (x-api-token, csrfToken, session_token) are always hidden.
  return /token$/.test(normalized)||/tokens$/.test(normalized)&&typeof value!=='number';
};
const logError=()=>Object.assign(new Error('AI communication could not be recorded. The research task was stopped to preserve its audit trail.'),{code:'communication_log'});

// Sanitize before truncating: cutting an opaque key first could retain an
// unrecognizable fragment. Numeric token counters are deliberately retained.
export function createAiLogSanitizer({secrets=[]}={}){
  const known=[...new Set(secrets.filter(value=>typeof value==='string').flatMap(value=>{
    const trimmed=value.trim(),unquoted=/^(["']).*\1$/s.test(trimmed)?trimmed.slice(1,-1).trim():trimmed;
    return [value,trimmed,unquoted];
  }).filter(value=>value.length>=4))].sort((a,b)=>b.length-a.length);
  const text=value=>{
    let result=value;
    for(const secret of known)result=result.replaceAll(secret,'[REDACTED]');
    return result.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,'Bearer [REDACTED]')
      .replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|AQ[._-][A-Za-z0-9._~+/=-]{12,}|tvly-[A-Za-z0-9_-]{8,}|munitoai_[A-Za-z0-9._~+/=-]{8,})/g,'[REDACTED]')
      .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|authorization|password|secret|client[_-]?secret|key|cookie)["']?\s*[:=]\s*["']?)([^"'\s,;&}<]+)/gi,'$1[REDACTED]');
  };
  function encode(value,maxBytes=AI_LOG_PAYLOAD_BYTES){
    let truncated=false,nodes=0,remaining=maxBytes;
    const seen=new WeakSet();
    function visit(input,depth=0){
      if(++nodes>10000||depth>24||remaining<=0){truncated=true;return '[TRUNCATED]';}
      if(input===null||typeof input==='boolean')return input;
      if(typeof input==='number')return Number.isFinite(input)?input:null;
      if(typeof input==='string'){
        const safe=text(input),size=Buffer.byteLength(safe);
        if(size>remaining){truncated=true;const prefix=Buffer.from(safe).subarray(0,Math.max(0,remaining));remaining=0;return prefix.toString('utf8')+' [TRUNCATED]';}
        remaining-=size;return safe;
      }
      if(typeof input!=='object')return input===undefined?null:text(String(input));
      if(seen.has(input)){truncated=true;return '[CIRCULAR]';}seen.add(input);
      if(input instanceof Error)return visit({name:input.name,message:input.message,code:input.code},depth+1);
      if(Array.isArray(input)){
        const result=[];
        for(const item of input){if(result.length>=1000||remaining<=0){truncated=true;result.push('[TRUNCATED]');break;}result.push(visit(item,depth+1));}
        return result;
      }
      const result=Object.create(null);let entries=0;
      for(const [key,child] of Object.entries(input)){
        if(++entries>1000||remaining<=0){truncated=true;result.__truncated__=true;break;}
        const safeKey=text(key).slice(0,300);remaining-=Buffer.byteLength(safeKey);
        result[safeKey]=sensitive(key,child)?'[REDACTED]':visit(child,depth+1);
      }
      return result;
    }
    let safe=visit(value),json=JSON.stringify(safe);
    if(Buffer.byteLength(json)>maxBytes){
      truncated=true;let length=Math.min(json.length,maxBytes);
      do{length=Math.floor(length*.8);safe={truncated:true,preview:json.slice(0,length)};}while(Buffer.byteLength(JSON.stringify(safe))>maxBytes);
      json=JSON.stringify(safe);
    }
    return {json,truncated};
  }
  return {text,encode};
}

export function createAiLogStore({db,now=Date.now,secrets=[]}={}){
  if(!db?.prepare)throw new Error('A database is required for AI communication logs.');
  const sanitize=createAiLogSanitizer({secrets});
  const optionalText=(value,max)=>typeof value==='string'?sanitize.text(value).slice(0,max):null;
  return {async record(event={}){
    try{
      const {ownerId,businessId,runId,callId=null,taskKey=null,provider}=event;
      if(typeof ownerId!=='string'||!ownerId||ownerId.length>256||!identifier(businessId)||!identifier(runId)||callId!==null&&!identifier(callId)||taskKey!==null&&(typeof taskKey!=='string'||!/^[A-Za-z0-9_:.-]{1,200}$/.test(taskKey))||!providers.has(provider)||typeof event.event!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(event.event))throw logError();
      const id=randomUUID(),createdAt=count(event.createdAt)??now(),payload=sanitize.encode(event.payload),details=sanitize.encode(event.details||{},16*1024);
      const values=[id,ownerId,businessId,runId,callId,taskKey,provider,optionalText(event.model,200),event.event,createdAt,count(event.durationMs),Number.isInteger(event.httpStatus)&&event.httpStatus>=100&&event.httpStatus<=599?event.httpStatus:null,optionalText(event.reservationId,96),count(event.inputTokens),count(event.outputTokens),count(event.totalTokens),optionalText(event.endpoint,2000),details.json,payload.json,payload.truncated||details.truncated?1:0];
      const result=await db.prepare(`INSERT INTO ai_communication_logs(id,owner_id,business_id,run_id,call_id,task_key,provider,model,event,created_at,duration_ms,http_status,reservation_id,input_tokens,output_tokens,total_tokens,endpoint,details_json,payload_json,payload_truncated) SELECT ${values.map(()=>'?').join(',')} WHERE EXISTS(SELECT 1 FROM pmf_runs r WHERE r.id=? AND r.owner_id=? AND r.business_id=?) OR EXISTS(SELECT 1 FROM project_pitches p WHERE p.id=? AND p.owner_id=? AND p.business_id=?) OR EXISTS(SELECT 1 FROM sales_ai_jobs s WHERE s.id=? AND s.owner_id=? AND s.business_id=?) OR EXISTS(SELECT 1 FROM crm_ai_jobs c WHERE c.id=? AND c.owner_id=? AND c.business_id=?)`).bind(...values,runId,ownerId,businessId,runId,ownerId,businessId,runId,ownerId,businessId,runId,ownerId,businessId).run();
      return {id:result.meta?.changes?id:null,recorded:Boolean(result.meta?.changes)};
    }catch{throw logError();}
  }};
}
