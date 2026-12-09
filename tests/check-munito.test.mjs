import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkMunitoKey} from '../server/check-munito.mjs';
import {normalizeMunitoKey,validMunitoModel} from '../server/munito-key.mjs';
const apiKey='munitoai_test_only_never_a_real_key_0123456789';
const metadata=(model='qwen/qwen3.8-27b')=>new Response(JSON.stringify({object:'list',data:[{id:model,object:'model',owned_by:'qwen'}]}));

test('Munito setup checks EU model access without a generation or billing request',async()=>{
  let calls=0;
  const value=await checkMunitoKey({apiKey,fetchImpl:async(url,options)=>{calls++;assert.equal(url,'https://api.eu.munito.ai/inference/v1/models');assert.equal(options.headers.Authorization,'Bearer '+apiKey);assert.equal(options.method,undefined);assert.equal(options.body,undefined);assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);assert.ok(!url.includes(apiKey));return metadata();}});
  assert.deepEqual(value,{ready:true,model:'qwen/qwen3.8-27b'});assert.equal(calls,1);
  const custom=await checkMunitoKey({apiKey,model:'deepseek-ai/deepseek-v4-flash@eu-provider',fetchImpl:async()=>metadata('deepseek-ai/deepseek-v4-flash@eu-provider')});assert.equal(custom.model,'deepseek-ai/deepseek-v4-flash@eu-provider');
});

test('Munito setup normalizes opaque keys and rejects credentials used as model IDs',async()=>{
  assert.equal(normalizeMunitoKey(' \r\n"'+apiKey+'" \r\n'),apiKey);
  for(const value of ['short','MUNITO_API_KEY='+apiKey,'OPENAI_API_KEY='+apiKey,apiKey+'\nsecret',apiKey+';x'])assert.equal(normalizeMunitoKey(value),null);
  for(const model of ['qwen/qwen3.8-27b','custom-model','deepseek-ai/deepseek-v4-flash@eu-provider'])assert.equal(validMunitoModel(model),true);
  let calls=0;
  for(const options of [{apiKey:''},{apiKey:'short'},{apiKey,model:apiKey},{apiKey,model:'sk-secret-key'},{apiKey,model:'https://attacker.example/model'},{apiKey,model:'qwen/../../x'},{apiKey,model:'qwen/model@us'}])await assert.rejects(checkMunitoKey({...options,fetchImpl:async()=>{calls++;}}),/valid Munito API key|model ID/);
  assert.equal(calls,0);
});

test('Munito setup validates the model list and sanitizes upstream failures',async()=>{
  for(const value of [{},{object:'list',data:null},{object:'list',data:[{id:8}]},{object:'list',data:[]}])await assert.rejects(checkMunitoKey({apiKey,fetchImpl:async()=>new Response(JSON.stringify(value))}),/invalid model metadata|not available/);
  for(const status of [400,401,403,404,421,429,500,503])await assert.rejects(checkMunitoKey({apiKey,fetchImpl:async()=>new Response(apiKey+' private upstream details',{status})}),error=>!error.message.includes(apiKey)&&!error.message.includes('private upstream details')&&/kept/.test(error.message));
  await assert.rejects(checkMunitoKey({apiKey,fetchImpl:async()=>{throw new Error(apiKey);}}),error=>!error.message.includes(apiKey)&&/could not be reached/.test(error.message));
  await assert.rejects(checkMunitoKey({apiKey,fetchImpl:async()=>new Response(apiKey)}),error=>!error.message.includes(apiKey)&&/invalid model metadata/.test(error.message));
  for(const region of ['US','GLOBAL'])await assert.rejects(checkMunitoKey({apiKey,fetchImpl:async()=>{const response=metadata();response.headers.set('munito-region',region);return response;}}),/unexpected processing region/);
});

test('Munito CLI reads JSON stdin and keeps malformed configuration secret',()=>{
  const filename=fileURLToPath(new URL('../server/check-munito.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[filename],{input:JSON.stringify({apiKey,model:apiKey}),encoding:'utf8'});
  assert.equal(result.status,1);assert.match(result.stderr,/model ID/);assert.ok(!result.stderr.includes(apiKey));assert.equal(result.stdout,'');
  const invalid=spawnSync(process.execPath,[filename],{input:'not-json '+apiKey,encoding:'utf8'});assert.equal(invalid.status,1);assert.match(invalid.stderr,/input is invalid/);assert.ok(!invalid.stderr.includes(apiKey));
});
