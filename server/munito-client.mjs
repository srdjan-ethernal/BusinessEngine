import {createCommunicationEvents,readCommunicationJson,captureErrorResponse,recordCommunicationEvent,communicationLogError} from './communication-events.mjs';
// Server-only Munito Chat Completions over the fixed EU host. Public evidence
// comes from Tavily; generation never follows URLs or enables hosted search.
import {createHash} from 'node:crypto';
import {validateSchema,safeSourceUrl,throwIfAborted,OpenAIRequestError} from './openai-client.mjs';
import {normalizeMunitoKey,validMunitoModel} from './munito-key.mjs';
import {RESEARCH_EXTRACTION_INSTRUCTIONS,researchExtractionSchema,authoritativeResearchQueries} from './research-extraction.mjs';
export {validMunitoModel} from './munito-key.mjs';

export const DEFAULT_MUNITO_MODEL='qwen/qwen3.8-27b';
export const MUNITO_EU_BASE_URL='https://api.eu.munito.ai/inference/v1';
const API=MUNITO_EU_BASE_URL+'/chat/completions';
const validCount=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=(message,code='validation',status,reason)=>{throw new MunitoRequestError(message,code,status,reason);};
export class MunitoRequestError extends Error{
  constructor(message,code,status,reason){super(message);this.name='MunitoRequestError';this.code=code;this.status=status;if(reason)this.reason=reason;}
}
function validModel(model){
  if(!validMunitoModel(model))fail('Configure a valid Munito model ID on the server.','model_configuration');
}
function usageMetadata(value){
  // OpenAI-format completion_tokens already includes reasoning; cached tokens
  // are part of prompt_tokens. Never add either subset a second time.
  const prompt=value?.prompt_tokens,completion=value?.completion_tokens,total=value?.total_tokens;
  const thoughts=value?.completion_tokens_details?.reasoning_tokens??0,cached=value?.prompt_tokens_details?.cached_tokens??0;
  const known=[prompt,completion,total,thoughts,cached].every(validCount)&&total>=prompt+completion&&thoughts<=completion&&cached<=prompt;
  return {inputTokens:known?prompt:0,outputTokens:known?completion:0,totalTokens:known?total:0,thoughtTokens:known?thoughts:0,cachedInputTokens:known?cached:0,usageKnown:known};
}
function combineUsage(first,second){
  if(!first)return {...second,webSearchCalls:0};
  const result={usageKnown:first.usageKnown===true&&second.usageKnown===true,searchCredits:first.searchCredits||0};
  for(const key of ['inputTokens','outputTokens','totalTokens','thoughtTokens','cachedInputTokens','webSearchCalls'])result[key]=(first[key]||0)+(second[key]||0);
  return result;
}
function requestContent(input){
  if(typeof input==='string'&&input.trim())return [{role:'user',content:input}];
  if(!Array.isArray(input)||!input.length)fail('A Munito input prompt is required.','configuration');
  if(!input.some(message=>message?.role==='user'))fail('A Munito user prompt is required.','configuration');
  return input.map(message=>{
    if(!message||!['system','developer','user','assistant'].includes(message.role)||typeof message.content!=='string'||!message.content.trim())fail('The Munito input format is invalid.','configuration');
    return {role:message.role==='developer'?'system':message.role,content:message.content};
  });
}
async function readJson(response,events){
  return readCommunicationJson(response,{events,limit:8388608,makeError:reason=>new MunitoRequestError(reason==='empty'?'The Munito service returned an empty response.':reason==='size'?'The Munito response exceeded its size limit.':'The Munito service returned invalid JSON.','invalid_response')});
}
function answerText(response){
  if(response?.error)fail('The Munito service could not complete this request.','http');
  if(!Array.isArray(response?.choices)||response.choices.length!==1)fail('Munito returned no complete candidate.','incomplete');
  const candidate=response.choices[0];
  if(candidate.message?.refusal||candidate.finish_reason==='content_filter')fail('Munito could not complete this business research request.','refusal');
  if(candidate.finish_reason!=='stop'||candidate.message?.tool_calls?.length)fail('The Munito response did not finish. Resume this step to retry.','incomplete',undefined,candidate.finish_reason==='length'?'output_limit':undefined);
  const text=candidate.message?.content;
  if(typeof text!=='string'||!text.trim())fail('Munito returned no completed answer text.','incomplete');
  return text;
}
function validateSearchCheckpoint(value,model,query){
  // Search depends on the public query alone. Legacy v2 inputHash included
  // private prompt text and must not invalidate paid search when defaults or
  // formatting instructions are added. The runtime fences meaningful edits.
  if(![2,3].includes(value?.version)||value.provider!=='tavily'||value.requestedModel!==model||value.query!==query||value.queryHash!==hash(query)||value.model!=='tavily-basic'||!Number.isFinite(Date.parse(value.generatedAt))||!Array.isArray(value.sources)||!value.sources.length||value.sources.length>7||!Array.isArray(value.content)||value.content.length!==value.sources.length||!Array.isArray(value.queries)||value.queries.length!==1||value.queries[0]!==query)fail('The saved web research checkpoint is incompatible. Restart PMF to use current settings.','model_configuration');
  const urls=new Set();
  for(const source of value.sources){
    if(!safeSourceUrl(source?.url)||new URL(source.url).hostname.startsWith('[')||urls.has(source.url)||typeof source.title!=='string'||source.title.length>500||!Number.isFinite(Date.parse(source.retrievedAt)))fail('The saved web research source is invalid.','validation');
    urls.add(source.url);
  }
  if(value.content.some(item=>!urls.has(item?.url)||typeof item.snippet!=='string'||!item.snippet.trim()||item.snippet.length>4000)||new Set(value.content.map(item=>item.url)).size!==urls.size)fail('The saved web research snippets are invalid.','validation');
  if(value.usage?.usageKnown!==true||['inputTokens','outputTokens','totalTokens'].some(key=>value.usage[key]!==0)||value.usage.webSearchCalls!==1||value.usage.searchCredits!==1)fail('The saved web search usage is invalid.','validation');
  return value;
}
function structuredData(response,schema,search){
  let data;try{data=JSON.parse(answerText(response));}catch(error){if(error instanceof MunitoRequestError)throw error;fail('Munito returned invalid structured output.','validation',undefined,'invalid_json');}
  data=authoritativeResearchQueries(data,schema,search);
  try{validateSchema(data,schema);}catch(error){if(error?.code==='validation')error.reason='invalid_schema';throw error;}
  if(search){
    const urls=new Set(search.sources.map(source=>source.url));
    for(const finding of data.findings||[])if(!Array.isArray(finding.sourceUrls)||!finding.sourceUrls.length||finding.sourceUrls.some(url=>!urls.has(url)))fail('Munito cited a source URI that Tavily did not retrieve.','validation',undefined,'invalid_citation');
  }
  return data;
}

export function createMunitoClient({apiKey,model=DEFAULT_MUNITO_MODEL,fetchImpl=globalThis.fetch,timeoutMs=180000,searchClient}={}){
  if(typeof fetchImpl!=='function')throw new Error('A fetch implementation is required');
  apiKey=normalizeMunitoKey(apiKey);
  const ready=Boolean(apiKey);
  async function generate({chosenModel,body,signal,beforeRequest,onUsage,onEvent,kind,maxOutputTokens}){
    throwIfAborted(signal);const encoded=JSON.stringify(body);
    const reservationId=await beforeRequest?.({model:chosenModel,kind,maxOutputTokens,estimatedInputTokens:Math.ceil(new TextEncoder().encode(encoded).byteLength/3),attempt:1,webSearch:false});
    throwIfAborted(signal);
    const events=createCommunicationEvents(onEvent,{provider:'munito',model:chosenModel,kind,endpoint:API,attempt:1,reservationId});
    await events.start(body,signal);throwIfAborted(signal);
    const controller=new AbortController(),stop=()=>controller.abort(signal.reason||new DOMException('The operation was aborted.','AbortError'));
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
    const timer=setTimeout(()=>controller.abort(new DOMException('Munito request timed out.','TimeoutError')),timeoutMs);let accounting=false;
    try{
      const response=await fetchImpl(API,{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','munito-overflow':'off'},body:encoded,redirect:'error',signal:controller.signal});
      if(!response.ok){
        await captureErrorResponse(response,events);
        if(response.status===429)fail('The Munito quota or rate limit was reached. Completed work is saved; resume later.','rate_limit',429);
        if(response.status===503)fail('Munito has no available capacity. Completed work is saved; resume later.','capacity',503);
        if(response.status===421)fail('The Munito account or model is not available in the EU region. Check server settings.','model_configuration',421);
        if(response.status===404||response.status===400)fail('The configured Munito model or output settings are unavailable. Check server settings.','model_configuration',response.status);
        fail(response.status===401||response.status===403?'The Munito API key was rejected or lacks access. Update it on the server.':'The Munito service could not complete this request.','http',response.status);
      }
      const parsed=await readJson(response,events);clearTimeout(timer);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('The Munito service returned an invalid response object.','invalid_response');
      const usage={...usageMetadata(parsed.usage),webSearchCalls:0,responseId:parsed.id||null,model:parsed.model||chosenModel,reservationId};
      accounting=true;if(usage.usageKnown)await onUsage?.(usage);accounting=false;await events.usage(usage);throwIfAborted(signal);
      const region=response.headers?.get('munito-region');
      if(region&&!['EUROPE','EU_PROVIDER'].includes(region))fail('Munito returned an unexpected processing region. Check server settings before resuming.','model_configuration');
      return {parsed,events};
    }catch(error){
      let failure=error;
      if(signal?.aborted)failure=signal.reason||new DOMException('The operation was aborted.','AbortError');
      else if(!accounting&&!(error instanceof MunitoRequestError)&&!(error instanceof OpenAIRequestError)&&error?.code!=='communication_log')failure=controller.signal.aborted?new MunitoRequestError('The Munito request timed out. Resume this step to retry.','timeout'):new MunitoRequestError('The Munito service is unreachable. Resume when the connection is restored.','network');
      await events.failed(failure);throw failure;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
  }
  return {ready,
    async request({model:chosenModel=model,input,schema,name,webSearch=false,searchQuery,maxOutputTokens=6000,signal,beforeRequest,onUsage,kind='generation',searchCheckpoint,onEvent}={}){
      throwIfAborted(signal);if(!ready)fail('Configure MUNITO_API_KEY on the server to run Munito.','configuration');validModel(chosenModel);
      if(!schema||typeof schema!=='object')fail('A structured schema is required.','configuration');
      if(!Number.isInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>65536)fail('Configure a valid Munito output token limit.','configuration');
      const content=requestContent(input);let search=null;
      if(webSearch){
        if(!searchClient?.ready||typeof searchClient.search!=='function')fail('Configure TAVILY_API_KEY on the server for public web research.','search_configuration');
        if(typeof searchQuery!=='string'||!searchQuery.trim()||searchQuery.length>400)fail('A deterministic web research query is required.','configuration');
        if(searchCheckpoint&&(typeof searchCheckpoint.load!=='function'||typeof searchCheckpoint.save!=='function'))fail('Both durable search checkpoint callbacks are required.','configuration');
        search=await searchCheckpoint?.load();throwIfAborted(signal);
        if(search!=null){validateSearchCheckpoint(search,chosenModel,searchQuery);await recordCommunicationEvent(onEvent,{provider:'tavily',model:'tavily-basic',event:'search_checkpoint_reused',endpoint:'https://api.tavily.com/search',details:{kind:'web_search',sourceCount:search.sources.length,checkpointVersion:search.version}});}
        else{
          const {communicationLogFailed,...retrieved}=await searchClient.search({query:searchQuery,signal,beforeRequest,onUsage,onEvent});
          search={...retrieved,version:3,requestedModel:chosenModel};
          validateSearchCheckpoint(search,chosenModel,searchQuery);throwIfAborted(signal);await searchCheckpoint?.save(search);
          await recordCommunicationEvent(onEvent,{provider:'tavily',model:'tavily-basic',event:'search_checkpoint_saved',endpoint:'https://api.tavily.com/search',details:{kind:'web_search',sourceCount:search.sources.length,checkpointVersion:search.version}});
          if(communicationLogFailed)throw communicationLogError();
        }
      }
      const messages=search?[{role:'system',content:RESEARCH_EXTRACTION_INSTRUCTIONS},{role:'user',content:JSON.stringify({originalInput:input,citationUriRegistry:search.sources,retrievedSnippets:search.content,executedQueries:search.queries})}]:content;
      // Qwen reasons before answering. Its documented low setting leaves more
      // of the bounded output allowance for JSON. Other models keep their own
      // defaults rather than receiving a parameter they may not support.
      const reasoning=chosenModel.replace(/@eu-provider$/,'')===DEFAULT_MUNITO_MODEL?{reasoning_effort:'low'}:{};
      const {parsed,events}=await generate({chosenModel,body:{model:chosenModel,messages,max_tokens:maxOutputTokens,stream:false,store:false,...reasoning,response_format:{type:'json_schema',json_schema:{name:typeof name==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(name)?name:'business_output',strict:true,schema:researchExtractionSchema(schema,search)}}},signal,beforeRequest,onUsage,onEvent,kind:search?kind+'_extraction':kind,maxOutputTokens});
      try{
      const data=structuredData(parsed,schema,search);await events.validated({sourceCount:search?.sources.length||0});
      return {data,...(events.finish()?{communicationLogFailed:true}:{}),sources:search?.sources||[],usage:combineUsage(search?.usage,{...usageMetadata(parsed.usage),webSearchCalls:0}),model:typeof parsed.model==='string'?parsed.model:chosenModel,responseId:typeof parsed.id==='string'?parsed.id:null,
        ...(search?{researchProvenance:{provider:'tavily',model:search.model,responseId:search.responseId,generatedAt:search.generatedAt,queries:search.queries}}:{})};
      }catch(error){await events.failed(error);throw error;}
    }
  };
}
