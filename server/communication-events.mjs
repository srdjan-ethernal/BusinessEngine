import {randomUUID} from 'node:crypto';

const logError=()=>Object.assign(new Error('AI communication logging is unavailable. Completed usage is preserved; check server storage before resuming.'),{code:'communication_log'});

// Recording the request is mandatory before contacting a paid service. Once a
// response exists, defer a logging failure until accounting and validation have
// finished; it must never enter a provider's automatic network retry path.
export function createCommunicationEvents(onEvent,metadata){
  const started=Date.now(),base={...metadata,callId:randomUUID()},enabled=typeof onEvent==='function';
  let failure=null,httpStatus=null;
  async function emit(event,values={},required=false){
    if(!enabled)return;
    try{const recorded=await onEvent({...base,event,createdAt:Date.now(),durationMs:Math.max(0,Date.now()-started),httpStatus,...values,details:{kind:base.kind,attempt:base.attempt,...values.details}});if(required&&(recorded===false||recorded?.recorded===false))throw logError();}
    catch{failure=logError();if(required)throw failure;}
  }
  return {
    async start(payload,signal){
      await emit('request_started',{payload},true);
      if(signal?.aborted){await emit('request_failed',{details:{errorCode:'aborted',errorMessage:'The request was cancelled before it was sent.'}});throw signal.reason||new DOMException('The operation was aborted.','AbortError');}
    },
    async received(response,payload,details={}){httpStatus=response.status;await emit('response_received',{payload,details:{contentType:response.headers?.get('content-type')||null,...details}});},
    usage:usage=>emit('usage_recorded',{inputTokens:usage.usageKnown?usage.inputTokens:null,outputTokens:usage.usageKnown?usage.outputTokens:null,totalTokens:usage.usageKnown?usage.totalTokens:null,details:{usageKnown:usage.usageKnown===true,responseId:usage.responseId||null,actualModel:usage.model||null,webSearchCalls:usage.webSearchCalls||0,searchCredits:usage.searchCredits||0}}),
    validated:details=>emit('response_validated',{details:{...details,validationScope:'provider_response_schema'}}),
    async failed(error,details={}){
      const known=['OpenAIRequestError','GeminiRequestError','MunitoRequestError','TavilyRequestError'].includes(error?.name);
      await emit('request_failed',{details:{errorCode:typeof error?.code==='string'&&/^[a-z_]{1,40}$/.test(error.code)?error.code:error?.name==='AbortError'?'aborted':'unknown',errorReason:typeof error?.reason==='string'&&/^[a-z_]{1,40}$/.test(error.reason)?error.reason:null,errorMessage:known?error.message.slice(0,1000):'The request could not be completed.',...details}});
    },
    finish(){return Boolean(failure);}
  };
}

// Error bodies can explain invalid credentials, quota or schema settings. Read
// them once and within a small bound; secrets are removed by the durable store.
export async function captureErrorResponse(response,events){
  if(!events)return;
  const reader=response.body?.getReader();
  if(!reader){await events.received(response,null,{empty:true});return;}
  const chunks=[];let size=0,truncated=false,readFailed=false;
  try{
    while(true){const item=await reader.read();if(item.done)break;if(size+item.value.byteLength>8*1024*1024){truncated=true;await reader.cancel();break;}chunks.push(item.value);size+=item.value.byteLength;}
  }catch{readFailed=true;}finally{reader.releaseLock();}
  // Never persist a transport-truncated secret fragment. The store redacts a
  // complete bounded body before making its smaller display/storage preview.
  if(truncated||readFailed){await events.received(response,{omitted:true,reason:truncated?'response_size_limit':'response_read_failed'},{truncated,readFailed});return;}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const text=new TextDecoder().decode(bytes);let payload=text;
  if(!truncated)try{payload=JSON.parse(text);}catch{}
  await events.received(response,payload,{truncated,readFailed});
}

export async function readCommunicationJson(response,{events,limit,makeError}){
  const reader=response.body?.getReader();
  if(!reader){await events?.received(response,null,{empty:true});throw makeError('empty');}
  const chunks=[];let size=0,reported=false;
  try{
    while(true){
      const item=await reader.read();if(item.done)break;
      size+=item.value.byteLength;
      if(size>limit){await reader.cancel();reported=true;await events?.received(response,{omitted:true,reason:'response_size_limit'},{truncated:true});throw makeError('size');}
      chunks.push(item.value);
    }
  }catch(error){if(!reported)await events?.received(response,{omitted:true,reason:'response_read_failed'},{readFailed:true});throw error;}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const text=new TextDecoder().decode(bytes);let parsed;
  try{parsed=JSON.parse(text);}catch{await events?.received(response,text,{invalidJson:true});throw makeError('json');}
  await events?.received(response,parsed);return parsed;
}

export async function recordCommunicationEvent(onEvent,event){
  if(typeof onEvent!=='function')return;
  try{await onEvent({...event,createdAt:Date.now(),callId:null});}catch{throw logError();}
}

export const communicationLogError=logError;
