import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {normalizeGeminiKey} from '../server/gemini-key.mjs';
import {checkGeminiKey} from '../server/check-gemini.mjs';
import {createGeminiClient} from '../server/gemini-client.mjs';

const legacy='AIza-test-only-never-real-0123456789';
const auth='AQ.test-only-not-a-real-credential.'+'a0_-'.repeat(160)+'.end';
const metadata=()=>new Response(JSON.stringify({name:'models/gemini-3.5-flash-lite',supportedGenerationMethods:['generateContent']}));
test('opaque Gemini keys accept legacy, long authorization tokens and safe token characters',()=>{
  for(const key of [legacy,auth,'FutureFormat.'+'x'.repeat(30),'AQ.'+'a'.repeat(4093),'AQ.test_token~plus+slash/padding=='])assert.equal(normalizeGeminiKey(key),key);
  for(const wrap of [value=>' \t'+value+'\r\n',value=>' "'+value+'"\r',value=>"' "+value+" '\n"])assert.equal(normalizeGeminiKey(wrap(auth)),auth);
});
test('copy normalization rejects embedded whitespace, assignments and unsafe or oversized input',()=>{
  for(const value of [null,3,'','short',' '.repeat(30),'x'.repeat(4097),auth+'\ntrailing',auth+' internal',auth+'\0',auth+'"',"'"+auth,auth+';command',auth+'$(command)',auth+'`command`',auth+'\\',auth+'\u200b',...['GEMINI_API_KEY','GOOGLE_API_KEY','OPENAI_API_KEY','TAVILY_API_KEY','apiKey'].map(name=>name+'='+auth)])assert.equal(normalizeGeminiKey(value),null);
});
test('read-only model access sends the entire long authorization key only in its header',async()=>{
  let calls=0;
  const result=await checkGeminiKey({apiKey:' "'+auth+'"\r',fetchImpl:async(url,options)=>{calls++;assert.equal(options.headers['x-goog-api-key'],auth);assert.equal(options.body,undefined);assert.equal(url.includes(auth),false);return metadata();}});
  assert.equal(result.ready,true);assert.equal(calls,1);
  await assert.rejects(checkGeminiKey({apiKey:auth,fetchImpl:async()=>new Response(auth+' provider detail',{status:403})}),error=>!error.message.includes(auth)&&!error.message.includes('provider detail'));
});
test('Gemini generation uses the same normalized authorization key and rejects malformed headers',async()=>{
  let calls=0;
  const client=createGeminiClient({apiKey:'\t"'+auth+'"\r',fetchImpl:async(url,options)=>{
    calls++;assert.equal(options.headers['x-goog-api-key'],auth);assert.equal(options.body.includes(auth),false);assert.equal(url.includes(auth),false);
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'{"answer":"ok"}'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:10,candidatesTokenCount:5,totalTokenCount:15},modelVersion:'gemini-3.5-flash-lite'}));
  }});
  assert.equal(client.ready,true);const options={input:'A synthetic test',schema:{type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false},maxOutputTokens:100};
  assert.equal((await client.request(options)).data.answer,'ok');assert.equal(calls,1);
  const bad=createGeminiClient({apiKey:auth+'\r\nInjected-header',fetchImpl:async()=>{calls++;}});
  assert.equal(bad.ready,false);await assert.rejects(bad.request(options),error=>error.code==='configuration');assert.equal(calls,1);
});
test('setup CLI accepts long key input without putting credentials in output',()=>{
  const key='AQ.'+'x'.repeat(4093),filename=fileURLToPath(new URL('../server/check-gemini.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[filename],{input:JSON.stringify({apiKey:key,model:'invalid/model'}),encoding:'utf8'});
  assert.equal(result.status,1);assert.match(result.stderr,/model ID/);assert.equal(result.stdout,'');assert.equal(result.stderr.includes(key),false);
});
