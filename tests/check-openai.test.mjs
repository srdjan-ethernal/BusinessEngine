import test from 'node:test';
import assert from 'node:assert/strict';
import {checkOpenAIKey} from '../server/check-openai.mjs';

test('key setup checks model access without generation or leaked provider errors',async()=>{
  const apiKey='sk-test-only-012345678901234567890';let calls=0;
  const value=await checkOpenAIKey({apiKey,fetchImpl:async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/models/gpt-6.1-terra');assert.equal(options.headers.Authorization,'Bearer '+apiKey);assert.equal(options.method,undefined);return new Response('{}');}});
  assert.equal(value.ready,true);assert.equal(calls,1);
  await assert.rejects(checkOpenAIKey({apiKey,fetchImpl:async()=>new Response(apiKey,{status:401})}),error=>!error.message.includes(apiKey)&&/rejected/.test(error.message));
  await assert.rejects(checkOpenAIKey({apiKey,model:apiKey,fetchImpl:async()=>{throw new Error('must not call');}}),/model ID/);
  for(const model of ['AIzaTest_private_key_12345678901234567890','AQ.test_private_credential_1234567890','tvly-test_private_key_12345678901234567890','munitoai_test_private_key_12345678901234567890'])await assert.rejects(checkOpenAIKey({apiKey,model,fetchImpl:async()=>{throw new Error('must not call');}}),/model ID/);
});
