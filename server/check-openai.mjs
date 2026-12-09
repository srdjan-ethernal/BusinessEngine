import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export async function checkOpenAIKey({apiKey,model='gpt-6.1-terra',fetchImpl=globalThis.fetch}={}) {
  if(typeof apiKey!=='string'||!/^sk-[A-Za-z0-9_-]{16,1000}$/.test(apiKey))throw new Error('Enter a valid OpenAI API key.');
  if(typeof model!=='string'||/^(?:sk-|AIza|AQ[._-]|tvly-|munitoai_)/i.test(model)||!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,100}$/.test(model))throw new Error('Enter a model ID, not a credential.');
  let response;
  try {
    // Read-only model access check. It does not start generation or verify billing credit.
    response=await fetchImpl('https://api.openai.com/v1/models/'+encodeURIComponent(model),{headers:{Authorization:'Bearer '+apiKey},signal:AbortSignal.timeout(15000),redirect:'error'});
  } catch {throw new Error('The OpenAI service could not be reached. Existing configuration was kept.');}
  try {await response.body?.cancel();} catch {} // Never surface provider body errors.
  if(response.status===401||response.status===403)throw new Error('The API key was rejected or lacks model access. Existing configuration was kept.');
  if(!response.ok)throw new Error('The configured model is not available to this project. Existing configuration was kept.');
  return {ready:true,model};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const chunks=[];let size=0;
    for await(const chunk of process.stdin){size+=chunk.length;if(size>4096)throw new Error('Configuration input is too large.');chunks.push(chunk);}
    let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('Configuration input is invalid.');}
    await checkOpenAIKey(input);
    console.log('OpenAI key and model access verified. Account billing is checked when a live run starts.');
  } catch(error) {console.error(error instanceof Error?error.message:'Could not verify AI configuration.');process.exitCode=1;}
}
