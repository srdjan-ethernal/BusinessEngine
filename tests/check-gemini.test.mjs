import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkGeminiKey} from '../server/check-gemini.mjs';
const apiKey='AIza-test-only-never-a-real-key-0123456789';
const metadata=model=>new Response(JSON.stringify({name:'models/'+model,supportedGenerationMethods:['generateContent','countTokens']}));

test('Gemini setup checks read-only model access using a header credential and current model',async()=>{
  let calls=0;
  const value=await checkGeminiKey({apiKey,fetchImpl:async(url,options)=>{calls++;assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite');assert.equal(options.headers['x-goog-api-key'],apiKey);assert.equal(options.method,undefined);assert.equal(options.body,undefined);assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);assert.ok(!url.includes(apiKey));return metadata('gemini-3.5-flash-lite');}});
  assert.deepEqual(value,{ready:true,model:'gemini-3.5-flash-lite'});assert.equal(calls,1);
  const custom=await checkGeminiKey({apiKey,model:'gemini-3.8-flash',fetchImpl:async url=>{assert.ok(url.endsWith('/gemini-3.8-flash'));return metadata('gemini-3.8-flash');}});assert.equal(custom.model,'gemini-3.8-flash');
});

test('Gemini setup rejects unsafe credentials, model IDs and missing content-generation support',async()=>{
  let calls=0;
  for(const options of [{apiKey:''},{apiKey:'short'},{apiKey,model:apiKey},{apiKey,model:'https://attacker.example/model'},{apiKey,model:'gemini-test?key=secret'}])await assert.rejects(checkGeminiKey({...options,fetchImpl:async()=>{calls++;}}),/valid Gemini API key|model ID/);
  assert.equal(calls,0);
  for(const value of [{name:'models/gemini-3.5-flash-lite',supportedGenerationMethods:['embedContent']},{name:'models/other',supportedGenerationMethods:['generateContent']},{}])await assert.rejects(checkGeminiKey({apiKey,fetchImpl:async()=>new Response(JSON.stringify(value))}),/does not support/);
});

test('Gemini setup never exposes upstream errors or credentials',async()=>{
  for(const status of [400,401,403,404,429,500])await assert.rejects(checkGeminiKey({apiKey,fetchImpl:async()=>new Response(apiKey+' secret upstream details',{status})}),error=>!error.message.includes(apiKey)&&!error.message.includes('secret upstream details')&&/kept/.test(error.message));
  await assert.rejects(checkGeminiKey({apiKey,fetchImpl:async()=>{throw new Error(apiKey);}}),error=>!error.message.includes(apiKey)&&/could not be reached/.test(error.message));
  await assert.rejects(checkGeminiKey({apiKey,fetchImpl:async()=>new Response(apiKey)}),error=>!error.message.includes(apiKey)&&/invalid model metadata/.test(error.message));
});

test('Gemini CLI reads JSON stdin without exposing malformed configuration',()=>{
  const filename=fileURLToPath(new URL('../server/check-gemini.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[filename],{input:JSON.stringify({apiKey,model:apiKey}),encoding:'utf8'});
  assert.equal(result.status,1);assert.match(result.stderr,/model ID/);assert.ok(!result.stderr.includes(apiKey));assert.equal(result.stdout,'');
  const invalid=spawnSync(process.execPath,[filename],{input:'not-json '+apiKey,encoding:'utf8'});assert.equal(invalid.status,1);assert.match(invalid.stderr,/input is invalid/);assert.ok(!invalid.stderr.includes(apiKey));
});
