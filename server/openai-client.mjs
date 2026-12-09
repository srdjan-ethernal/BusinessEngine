import {createCommunicationEvents,readCommunicationJson,captureErrorResponse,communicationLogError} from './communication-events.mjs';
// Server-only Responses API adapter. No key, prompt, or provider error body is logged.
const ENDPOINT = 'https://api.openai.com/v1/responses';
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export class OpenAIRequestError extends Error {
  constructor(message, code, status) { super(message); this.name = 'OpenAIRequestError'; this.code = code; this.status = status; }
}

export function validateSchema(value, schema, path = '$') {
  const invalid = detail => { throw new OpenAIRequestError(`The model returned invalid structured data (${path}: ${detail}).`, 'validation'); };
  if (schema.enum && !schema.enum.some(item => Object.is(item, value))) invalid('unsupported value');
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('object required');
    for (const key of schema.required || []) if (!Object.hasOwn(value, key)) invalid('missing required property');
    for (const key of Object.keys(value)) {
      if (['__proto__','constructor','prototype'].includes(key)) invalid('unsafe property');
      if (!Object.hasOwn(schema.properties || {}, key)) { if (schema.additionalProperties === false) invalid('unexpected property'); }
      else validateSchema(value[key], schema.properties[key], `${path}.${key}`);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) invalid('array required');
    if (value.length < (schema.minItems || 0) || value.length > (schema.maxItems ?? Infinity)) invalid('wrong item count');
    value.forEach((item, index) => validateSchema(item, schema.items, `${path}[${index}]`));
  } else if (schema.type === 'string') {
    if (typeof value !== 'string' || value.trim().length < (schema.minLength || 0) || value.length > (schema.maxLength ?? Infinity)) invalid('invalid text length');
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value))) invalid('finite number required');
    if (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) invalid('number outside bounds');
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') invalid('boolean required');
  return value;
}

export function safeSourceUrl(value) {
  if (typeof value !== 'string' || value.length > 4000) return null;
  try {
    const url = new URL(value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host === '[::1]') return null;
    const octets = host.split('.').map(Number);
    if (octets.length === 4 && octets.every(Number.isInteger) && (octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || octets[0] >= 224 || octets[0] === 169 && octets[1] === 254 || octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31 || octets[0] === 192 && octets[1] === 168)) return null;
    url.hash = '';
    return url.href.length<=4000?url.href:null;
  } catch { return null; }
}

function tokenUsage(usage) {
  const valid=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
  const known=!!usage&&valid(usage.input_tokens)&&valid(usage.output_tokens)&&valid(usage.total_tokens)&&usage.total_tokens>=usage.input_tokens+usage.output_tokens;
  return {inputTokens:known?usage.input_tokens:0,outputTokens:known?usage.output_tokens:0,totalTokens:known?usage.total_tokens:0,usageKnown:known};
}

function abortError() { return new DOMException('The operation was aborted.', 'AbortError'); }
export function throwIfAborted(signal) { if (signal?.aborted) throw signal.reason || abortError(); }
function delay(ms, signal) {
  throwIfAborted(signal);
  return new Promise((resolve,reject) => {
    const cleanup = () => signal?.removeEventListener('abort', stop);
    const timer = setTimeout(() => {cleanup();resolve();}, ms);
    const stop = () => {clearTimeout(timer);cleanup();reject(signal.reason || abortError());};
    signal?.addEventListener('abort', stop, {once:true});
  });
}

async function readJson(response,events){
  return readCommunicationJson(response,{events,limit:MAX_RESPONSE_BYTES,makeError:reason=>new OpenAIRequestError(reason==='empty'?'The model service returned an empty response.':reason==='size'?'The model response exceeded its size limit.':'The model service returned invalid JSON.','invalid_response')});
}

function extract(response, schema, requireSearch, model) {
  if (response.status !== 'completed') throw new OpenAIRequestError('The model response did not finish. Resume this step to retry.', 'incomplete');
  const output = Array.isArray(response.output) ? response.output : [];
  const searchCalls = output.filter(item => item.type === 'web_search_call' && item.status === 'completed');
  if (requireSearch && !searchCalls.length) throw new OpenAIRequestError('The research response did not execute web search.', 'missing_search');
  const texts = [], sources = new Map();
  const addSource = source => {
    const url = safeSourceUrl(source?.url); if (!url || sources.size >= 80) return;
    if (!sources.has(url)) sources.set(url, {url,title:typeof source.title === 'string' ? source.title.slice(0,500) : new URL(url).hostname});
  };
  for (const item of searchCalls) for (const source of item.action?.sources || []) addSource(source);
  for (const message of output.filter(item => item.type === 'message')) for (const content of message.content || []) {
    if (content.type === 'refusal') throw new OpenAIRequestError('The model could not complete this business research request.', 'refusal');
    if (content.type === 'output_text' && typeof content.text === 'string') texts.push(content.text);
    for (const annotation of content.annotations || []) if (annotation.type === 'url_citation') addSource(annotation);
  }
  let data;
  try {data = JSON.parse(texts.join(''));} catch {throw new OpenAIRequestError('The model returned invalid structured output.', 'validation');}
  validateSchema(data, schema);
  if (requireSearch && !sources.size) throw new OpenAIRequestError('The research response did not contain usable source URLs.', 'missing_sources');
  return {data,sources:[...sources.values()],usage:{...tokenUsage(response.usage),webSearchCalls:searchCalls.length},model:response.model || model,responseId:response.id || null};
}

export function createOpenAIClient({apiKey, fetchImpl = globalThis.fetch, timeoutMs = 180000, maxAttempts = 2, retryDelayMs = 1000, model = 'gpt-6.1-terra'} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required');
  const ready = typeof apiKey === 'string' && apiKey.trim().length > 0;
  return {
    ready,
    async request({model:chosenModel=model,input,schema,name='business_output',webSearch=false,maxOutputTokens=6000,signal,beforeRequest,onUsage,onEvent,kind='generation'}) {
      if (!ready) throw new OpenAIRequestError('Configure OPENAI_API_KEY on the server to run real research.', 'configuration');
      if (!schema || !input) throw new Error('A structured schema and input are required');
      const body = {model:chosenModel,input,store:false,max_output_tokens:maxOutputTokens,reasoning:{effort:'low'},text:{format:{type:'json_schema',name,strict:true,schema}}};
      if (webSearch) Object.assign(body,{tools:[{type:'web_search',search_context_size:'medium',external_web_access:true}],tool_choice:'required',max_tool_calls:2,include:['web_search_call.action.sources']});
      const encoded = JSON.stringify(body);
      const attempts = Math.min(3,Math.max(1,Number(maxAttempts)||1));
      for (let attempt = 1; attempt <= attempts; attempt++) {
        throwIfAborted(signal);
        const reservationId=await beforeRequest?.({model:chosenModel,kind,maxOutputTokens,estimatedInputTokens:Math.ceil(new TextEncoder().encode(encoded).byteLength / 3),attempt,webSearch});
        throwIfAborted(signal);
        const events=createCommunicationEvents(onEvent,{provider:'openai',model:chosenModel,kind,endpoint:ENDPOINT,attempt,reservationId});
        await events.start(body,signal);throwIfAborted(signal);
        const controller = new AbortController();
        const stop = () => controller.abort(signal.reason || abortError());
        signal?.addEventListener('abort',stop,{once:true});
        if (signal?.aborted) stop();
        const timer = setTimeout(() => controller.abort(new DOMException('Model request timed out','TimeoutError')),timeoutMs);
        let response, parsed, accounting = false,failedLogged=false;
        try {
          response = await fetchImpl(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:encoded,signal:controller.signal,redirect:'error'});
          if (!response.ok) {
            await captureErrorResponse(response,events);
            const retryable = response.status === 429 || response.status >= 500;
            const failure=new OpenAIRequestError(response.status === 401 ? 'The model API key was rejected. Update it on the server.' : response.status === 429 ? 'The model service rate limit or account quota was reached. Resume later.' : 'The model service could not complete this request.',response.status === 429 ? 'rate_limit' : 'http',response.status);
            await events.failed(failure,{retryPlanned:retryable&&attempt<attempts});failedLogged=true;
            if(events.finish())throw communicationLogError();
            if (retryable && attempt < attempts) {
              const seconds = Number(response.headers.get('retry-after'));
              clearTimeout(timer);signal?.removeEventListener('abort',stop);
              await delay(Number.isFinite(seconds) && seconds > 0 ? Math.min(20000,seconds*1000) : retryDelayMs*attempt,signal);
              continue;
            }
            throw failure;
          }
          parsed = await readJson(response,events);
          // Account for billed usage even when content validation subsequently fails.
          const usage={...tokenUsage(parsed.usage),webSearchCalls:(parsed.output||[]).filter(item=>item.type==='web_search_call').length,responseId:parsed.id||null,model:parsed.model||chosenModel,reservationId};
          accounting = true;
          // Missing/invalid usage must retain the durable conservative reservation.
          if(usage.usageKnown)await onUsage?.(usage);
          accounting = false;await events.usage(usage);
          const result=extract(parsed,schema,webSearch,chosenModel);await events.validated({sourceCount:result.sources.length});
          return {...result,...(events.finish()?{communicationLogFailed:true}:{})};
        } catch (error) {
          let failure=error;
          const retryable=!signal?.aborted&&!accounting&&!controller.signal.aborted&&error instanceof TypeError&&attempt<attempts;
          if(signal?.aborted)failure=signal.reason||abortError();
          else if(!accounting&&!(error instanceof OpenAIRequestError)&&error?.code!=='communication_log')failure=controller.signal.aborted?new OpenAIRequestError('The model request timed out. Resume this step to retry.','timeout'):new OpenAIRequestError('The model service is unreachable. Resume this step when the connection is restored.','network');
          if(!failedLogged)await events.failed(failure,{retryPlanned:retryable});
          if(retryable){
            if(events.finish())throw communicationLogError();
            clearTimeout(timer);signal?.removeEventListener('abort',stop);
            await delay(retryDelayMs*attempt,signal);continue;
          }
          throw failure;
        } finally {clearTimeout(timer);signal?.removeEventListener('abort',stop);}
      }
      throw new OpenAIRequestError('The model request could not finish.', 'network');
    }
  };
}
