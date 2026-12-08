import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkTavilyKey} from '../server/check-tavily.mjs';
const apiKey='tvly-test-only-not-a-real-key-0123456789';

test('Tavily key setup checks only read-only usage access without running search or changing billing',async()=>{
  let calls=0;
  const value=await checkTavilyKey({apiKey,fetchImpl:async(url,options)=>{calls++;assert.equal(url,'https://api.tavily.com/usage');assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer '+apiKey);assert.equal(options.body,undefined);assert.equal(options.redirect,'error');assert.ok(!url.includes(apiKey));return new Response('{"account":{"paygo_limit":0}}');}});
  assert.deepEqual(value,{ready:true,provider:'tavily'});assert.equal(calls,1);
});

test('Tavily setup rejects invalid keys and safely reports authentication, quota and network failures',async()=>{
  let calls=0;for(const apiKey of ['', 'AIza-not-a-tavily-key','tvly-short','tvly-unsafe\nheader'])await assert.rejects(checkTavilyKey({apiKey,fetchImpl:async()=>calls++}),/valid Tavily/);assert.equal(calls,0);
  for(const status of [401,403,429,500])await assert.rejects(checkTavilyKey({apiKey,fetchImpl:async()=>new Response(apiKey+' account details',{status})}),error=>!error.message.includes(apiKey)&&!error.message.includes('account details')&&/kept/.test(error.message));
  await assert.rejects(checkTavilyKey({apiKey,fetchImpl:async()=>{throw new Error(apiKey);}}),error=>!error.message.includes(apiKey)&&/could not be reached/.test(error.message));
});

test('Tavily checker CLI reads stdin and never echoes malformed or oversized key input',()=>{
  const filename=fileURLToPath(new URL('../server/check-tavily.mjs',import.meta.url));
  for(const input of ['bad-json '+apiKey,JSON.stringify({apiKey:'AIza-not-a-tavily-key'}),'x'.repeat(5000)+apiKey]){const value=spawnSync(process.execPath,[filename],{input,encoding:'utf8'});assert.equal(value.status,1);assert.equal(value.stdout,'');assert.ok(!value.stderr.includes(apiKey));}
});
