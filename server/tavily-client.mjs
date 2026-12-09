import {createCommunicationEvents,readCommunicationJson,captureErrorResponse} from './communication-events.mjs';
import {createHash} from 'node:crypto';
import {safeSourceUrl,throwIfAborted} from './openai-client.mjs';

const ENDPOINT='https://api.tavily.com/search';
export class TavilyRequestError extends Error{
  constructor(message,code,status){super(message);this.name='TavilyRequestError';this.code=code;this.status=status;this.provider='tavily';}
}
const fail=(message,code='validation',status)=>{throw new TavilyRequestError(message,code,status);};
const usage=()=>({inputTokens:0,outputTokens:0,totalTokens:0,usageKnown:true,webSearchCalls:1,searchCredits:1});

async function readJson(response,events){
  return readCommunicationJson(response,{events,limit:2097152,makeError:reason=>new TavilyRequestError(reason==='empty'?'Tavily returned an empty response.':reason==='size'?'The Tavily response exceeded its size limit.':'Tavily returned invalid JSON.','invalid_response')});
}

export function createTavilyClient({apiKey,fetchImpl=globalThis.fetch,timeoutMs=30000}={}){
  if(typeof fetchImpl!=='function')throw new Error('A fetch implementation is required');
  const ready=typeof apiKey==='string'&&apiKey.trim().length>0;
  return {ready,
    async search({query,signal,beforeRequest,onUsage,onEvent}={}){
      throwIfAborted(signal);
      if(!ready)fail('Configure TAVILY_API_KEY on the server for web research.','search_configuration');
      if(typeof query!=='string'||!query.trim()||query.length>400)fail('A search query of 1 to 400 characters is required.','validation');
      const body={query,search_depth:'basic',auto_parameters:false,max_results:7,include_answer:false,include_raw_content:false,include_images:false,include_usage:true};
      const reservationId=await beforeRequest?.({model:'tavily-basic',kind:'web_search',estimatedInputTokens:0,maxOutputTokens:0,webSearch:false,attempt:1});
      throwIfAborted(signal);
      const events=createCommunicationEvents(onEvent,{provider:'tavily',model:'tavily-basic',kind:'web_search',endpoint:ENDPOINT,attempt:1,reservationId});
      await events.start(body,signal);throwIfAborted(signal);
      const controller=new AbortController(),stop=()=>controller.abort(signal.reason||new DOMException('The operation was aborted.','AbortError'));
      signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
      const timer=setTimeout(()=>controller.abort(new DOMException('Tavily request timed out.','TimeoutError')),timeoutMs);let accounting=false;
      try{
        const response=await fetchImpl(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:controller.signal});
        if(!response.ok){
          await captureErrorResponse(response,events);
          if([429,432,433].includes(response.status))fail('The Tavily search quota or rate limit was reached. Completed work is saved; resume later.','rate_limit',response.status);
          if([401,403].includes(response.status))fail('The Tavily API key was rejected or lacks search access. Update the server configuration.','search_configuration',response.status);
          fail('Tavily could not complete this search. Resume when the service is available.','http',response.status);
        }
        const parsed=await readJson(response,events);clearTimeout(timer);
        // Basic Search is fixed at one credit. Account for a completed search
        // before validating sources; invalid content cannot undo that request.
        const recordedUsage={...usage(),provider:'tavily',model:'tavily-basic',responseId:typeof parsed?.request_id==='string'?parsed.request_id:null,reservationId};
        accounting=true;await onUsage?.(recordedUsage);accounting=false;await events.usage(recordedUsage);
        throwIfAborted(signal);
        if(!parsed||typeof parsed!=='object'||!Array.isArray(parsed.results)||!parsed.results.length||parsed.results.length>30)fail('Tavily returned no usable search results.','missing_sources');
        const generatedAt=new Date().toISOString(),sources=new Map(),content=[];
        for(const result of parsed.results.slice(0,7)){
          const url=result?.url;
          if(!safeSourceUrl(url)||new URL(url).hostname.startsWith('[')||typeof result.content!=='string'||!result.content.trim()||sources.has(url))continue;
          const title=typeof result.title==='string'&&result.title.trim()?result.title.slice(0,500):new URL(url).hostname;
          sources.set(url,{url,title,retrievedAt:generatedAt});content.push({url,title,snippet:result.content.slice(0,4000)});
        }
        if(!sources.size)fail('Tavily returned no attributable public source snippets.','missing_sources');
        await events.validated({sourceCount:sources.size});
        return {...(events.finish()?{communicationLogFailed:true}:{}),provider:'tavily',query,queries:[query],queryHash:createHash('sha256').update(query).digest('hex'),sources:[...sources.values()],content,generatedAt,usage:usage(),model:'tavily-basic',responseId:typeof parsed.request_id==='string'?parsed.request_id:null};
      }catch(error){
        let failure=error;
        if(signal?.aborted)failure=signal.reason||new DOMException('The operation was aborted.','AbortError');
        else if(!accounting&&!(error instanceof TavilyRequestError)&&error?.code!=='communication_log')failure=controller.signal.aborted?new TavilyRequestError('The Tavily search timed out. Resume this step to retry.','timeout'):new TavilyRequestError('Tavily is unreachable. Resume when the connection is restored.','network');
        await events.failed(failure);throw failure;
      }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
    }
  };
}
