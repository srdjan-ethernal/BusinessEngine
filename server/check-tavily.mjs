import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export async function checkTavilyKey({apiKey,fetchImpl=globalThis.fetch}={}){
  if(typeof apiKey!=='string'||!/^tvly-[A-Za-z0-9_-]{16,250}$/.test(apiKey))throw new Error('Enter a valid Tavily API key.');
  let response;
  try{
    // Read-only account metadata. Does not execute a search, consume search
    // credits, change billing, or enable pay-as-you-go.
    response=await fetchImpl('https://api.tavily.com/usage',{method:'GET',headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});
  }catch{throw new Error('Tavily could not be reached. Existing configuration was kept.');}
  try{await response.body?.cancel();}catch{}
  if(response.status===401||response.status===403)throw new Error('The Tavily API key was rejected. Existing configuration was kept.');
  if(response.status===429)throw new Error('The Tavily account rate limit was reached. Existing configuration was kept.');
  if(!response.ok)throw new Error('Tavily account access could not be verified. Existing configuration was kept.');
  return {ready:true,provider:'tavily'};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const chunks=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>4096)throw new Error('Configuration input is too large.');chunks.push(chunk);}
    let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('Configuration input is invalid.');}
    await checkTavilyKey(input);console.log('Tavily API key verified using read-only account access. No search credits were used and no billing setting was changed.');
  }catch(error){console.error(error instanceof Error?error.message:'Could not verify Tavily configuration.');process.exitCode=1;}
}
