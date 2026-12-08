import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {normalizeGeminiKey} from './gemini-key.mjs';

export async function checkGeminiKey({apiKey,model='gemini-3.5-flash-lite',fetchImpl=globalThis.fetch}={}){
  apiKey=normalizeGeminiKey(apiKey);
  if(!apiKey)throw new Error('Enter a valid Gemini API key copied from AI Studio. Paste only the key, without an assignment or embedded whitespace.');
  if(typeof model!=='string'||!/^gemini-[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/.test(model))throw new Error('Enter a Gemini model ID, not a credential.');
  let response;
  try{
    // Read-only metadata: no generation, search, billing changes or quota test.
    response=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model),{headers:{'x-goog-api-key':apiKey,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});
  }catch{throw new Error('The Gemini service could not be reached. Existing configuration was kept.');}
  if(!response.ok){
    try{await response.body?.cancel();}catch{}
    if(response.status===401||response.status===403)throw new Error('The Gemini API key was rejected or lacks model access. Existing configuration was kept.');
    if(response.status===429)throw new Error('The Gemini account quota or rate limit was reached. Existing configuration was kept.');
    throw new Error('The configured Gemini model is not available to this project. Existing configuration was kept.');
  }
  let metadata;
  try{
    const reader=response.body?.getReader();if(!reader)throw new Error();
    const chunks=[];let size=0;
    try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1048576){await reader.cancel();throw new Error();}chunks.push(part.value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    metadata=JSON.parse(new TextDecoder().decode(bytes));
  }catch{throw new Error('The Gemini service returned invalid model metadata. Existing configuration was kept.');}
  if(metadata?.name!=='models/'+model||!Array.isArray(metadata.supportedGenerationMethods)||!metadata.supportedGenerationMethods.includes('generateContent'))throw new Error('The configured Gemini model does not support content generation. Existing configuration was kept.');
  return {ready:true,model};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const chunks=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>8192)throw new Error('Configuration input is too large.');chunks.push(chunk);}
    let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('Configuration input is invalid.');}
    await checkGeminiKey(input);
    console.log('Gemini key and model access verified. This read-only check does not verify generation quota, billing or Tavily search access.');
  }catch(error){console.error(error instanceof Error?error.message:'Could not verify Gemini configuration.');process.exitCode=1;}
}
