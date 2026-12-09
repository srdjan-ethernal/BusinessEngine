import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {normalizeMunitoKey,validMunitoModel} from './munito-key.mjs';
import {DEFAULT_MUNITO_MODEL,MUNITO_EU_BASE_URL} from './munito-client.mjs';

export async function checkMunitoKey({apiKey,model=DEFAULT_MUNITO_MODEL,fetchImpl=globalThis.fetch}={}){
  apiKey=normalizeMunitoKey(apiKey);
  if(!apiKey)throw new Error('Enter a valid Munito API key copied from the Munito console. Paste only the key, without an assignment or embedded whitespace.');
  if(!validMunitoModel(model))throw new Error('Enter a Munito model ID, not a credential.');
  let response;
  try{
    // Read-only metadata: no generation, search, billing changes or quota test.
    response=await fetchImpl(MUNITO_EU_BASE_URL+'/models',{headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});
  }catch{throw new Error('The Munito service could not be reached. Existing configuration was kept.');}
  if(!response.ok){
    try{await response.body?.cancel();}catch{}
    if(response.status===401||response.status===403)throw new Error('The Munito API key was rejected or lacks model access. Existing configuration was kept.');
    if(response.status===429)throw new Error('The Munito account quota or rate limit was reached. Existing configuration was kept.');
    throw new Error('The configured Munito model is not available to this project. Existing configuration was kept.');
  }
  const region=response.headers?.get('munito-region');
  if(region&&!['EUROPE','EU_PROVIDER'].includes(region)){
    try{await response.body?.cancel();}catch{}
    throw new Error('Munito returned an unexpected processing region. Existing configuration was kept.');
  }
  let metadata;
  try{
    const reader=response.body?.getReader();if(!reader)throw new Error();
    const chunks=[];let size=0;
    try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1048576){await reader.cancel();throw new Error();}chunks.push(part.value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    metadata=JSON.parse(new TextDecoder().decode(bytes));
  }catch{throw new Error('The Munito service returned invalid model metadata. Existing configuration was kept.');}
  if(metadata?.object!=='list'||!Array.isArray(metadata.data)||metadata.data.some(item=>!item||typeof item.id!=='string'))throw new Error('The Munito service returned invalid model metadata. Existing configuration was kept.');
  if(!metadata.data.some(item=>item.id===model&&item.object==='model'))throw new Error('The configured Munito model is not available to this account in the EU region. Existing configuration was kept.');
  return {ready:true,model};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const chunks=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>8192)throw new Error('Configuration input is too large.');chunks.push(chunk);}
    let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('Configuration input is invalid.');}
    await checkMunitoKey(input);
    console.log('Munito key and EU model access verified. This read-only check does not verify generation quota, billing or Tavily search access.');
  }catch(error){console.error(error instanceof Error?error.message:'Could not verify Munito configuration.');process.exitCode=1;}
}
