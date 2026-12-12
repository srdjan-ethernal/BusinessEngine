import {randomUUID} from 'node:crypto';
import {MarketingError,publicMediaUrl} from './postiz-client.mjs';
const fail=(message,status=502,extra={})=>{throw Object.assign(new MarketingError(message,status),extra);};
export function createPostizGeneration({baseUrl,mcpUrl,fetchImpl=fetch,timeoutMs=600000}){
 const base=new URL(baseUrl),mcp=new URL(mcpUrl||(base.origin==='https://api.postiz.com'?'https://mcp.postiz.com/mcp':base.origin+'/mcp'));
 if(!['https:','http:'].includes(mcp.protocol)||mcp.username||mcp.password||mcp.search||mcp.hash)throw Error('Configure an operator-controlled Postiz MCP URL without credentials.');
 async function read(response,id){
  const sse=(response.headers.get('content-type')||'').includes('text/event-stream'),reader=response.body?.getReader();if(!reader)fail('Postiz returned no generation result.');
  const decoder=new TextDecoder();let bytes=0,text='';
  try{while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>1000000)fail('Postiz generation response exceeded its size allowance.');text+=decoder.decode(next.value,{stream:true});
   if(sse){text=text.replace(/\r\n/g,'\n');let boundary;while((boundary=text.indexOf('\n\n'))!==-1){const event=text.slice(0,boundary);text=text.slice(boundary+2);const data=event.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');if(!data)continue;let message;try{message=JSON.parse(data);}catch{continue;}if(message.id===id)return message;}}
  }
  if(sse)fail('Postiz ended the stream before confirming generation.');try{const value=JSON.parse(text+decoder.decode());if(id!==undefined&&value.id!==id)throw Error();return value;}catch{fail('Postiz returned an unreadable generation result.');}
  }finally{await reader.cancel().catch(()=>{});}
 }
 async function call(url,key,body,{signal,session,protocol,timeout=20000,bearer=false,notify=false}={}){
  const deadline=AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(timeout)]);let response;
  try{response=await fetchImpl(url,{method:'POST',headers:{Authorization:(bearer?'Bearer ':'')+key,'Content-Type':'application/json',Accept:bearer?'application/json, text/event-stream':'application/json',...(session?{'Mcp-Session-Id':session}:{}),...(protocol?{'MCP-Protocol-Version':protocol}:{})},body:JSON.stringify(body),redirect:'error',signal:deadline});}catch{fail('Postiz did not confirm generation. Check its media library before requesting another version.',503);}
  if(!response.ok){await response.body?.cancel().catch(()=>{});fail([401,403].includes(response.status)?'Postiz rejected the connection. Reconnect your account.':[402,406].includes(response.status)?'Postiz generation is unavailable for this plan or its credits are exhausted. Check Postiz billing.':response.status===429?'Postiz rate limit reached. Request another version later.':'Postiz could not confirm generation. Check its media library before trying again.',502,{httpStatus:response.status,confirmed:response.status>=400&&response.status<500});}
  if(notify){await response.body?.cancel().catch(()=>{});return {};}
  try{return {data:await read(response,body.id),session:response.headers.get('mcp-session-id')};}catch(error){if(error instanceof MarketingError)throw error;fail('Postiz did not confirm the generation result. Check its media library before trying again.',503);}
 }
 function media(value){if(!value||typeof value.id!=='string'||!value.id||value.id.length>200||!publicMediaUrl(value.path))fail('Postiz returned an unrecognized media result. Check its media library before generating again.');return {id:value.id,url:publicMediaUrl(value.path)};}
 return {generationScope:base.href+'\0'+mcp.href,
  async generateImage(key,{prompt},signal,beforeGenerate){
   const init=await call(mcp.href,key,{jsonrpc:'2.0',id:randomUUID(),method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'BusinessEngine',version:'1.0'}}},{signal,bearer:true});
   if(init.data.error||!init.data.result?.protocolVersion)fail('Postiz MCP initialization failed.',502,{confirmed:true});
   const options={signal,bearer:true,session:init.session,protocol:init.data.result.protocolVersion};
   try{
    await call(mcp.href,key,{jsonrpc:'2.0',method:'notifications/initialized'}, {...options,notify:true});
    const list=await call(mcp.href,key,{jsonrpc:'2.0',id:randomUUID(),method:'tools/list',params:{}},options);
    if(!list.data.result?.tools?.some(tool=>tool.name==='generateImageTool'))fail('Image generation is not available on this Postiz instance.',422,{confirmed:true});
    await beforeGenerate?.();
    const result=await call(mcp.href,key,{jsonrpc:'2.0',id:randomUUID(),method:'tools/call',params:{name:'generateImageTool',arguments:{prompt}}},{...options,timeout:timeoutMs});
    const output=result.data.result;let value=output?.structuredContent;
    if(!value)for(const item of output?.content||[]){if(item.type==='text')try{value=JSON.parse(item.text);break;}catch{}}
    if(result.data.error||output?.isError||value?.error)fail('Postiz image generation failed or has no available credits. Check the Postiz media library and plan before requesting another version.',422,{confirmed:true});
    return media(value);
   }finally{if(init.session)try{const closed=await fetchImpl(mcp.href,{method:'DELETE',headers:{Authorization:'Bearer '+key,'Mcp-Session-Id':init.session,'MCP-Protocol-Version':options.protocol},redirect:'error',signal:AbortSignal.timeout(3000)});await closed.body?.cancel();}catch{}}
  },
  async generateVideo(key,{prompt,orientation},signal,beforeGenerate){
   await beforeGenerate?.();
   const result=await call(base.href.replace(/\/$/,'')+'/generate-video',key,{type:'veo3',output:orientation,customParams:{prompt,images:[]}},{signal,timeout:timeoutMs});
   if(!Array.isArray(result.data)||result.data.length!==1)fail('Postiz did not return one completed video. Check its media library before generating again.');return media(result.data[0]);
  }
 };
}
