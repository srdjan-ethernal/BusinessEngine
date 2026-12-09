import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const candidates=process.platform==='win32'?['C:/Program Files/Git/bin/bash.exe','C:/Program Files/Git/usr/bin/bash.exe']:['/bin/bash','/usr/bin/bash'];
const bash=candidates.find(existsSync);
const filename=fileURLToPath(new URL('../deploy/configure-ai.sh',import.meta.url)).replaceAll('\\','/');
const legacy='AIza-test-only-never-a-real-key-0123456789';
const auth='AQ.'+'syntheticTestOnly'.repeat(40);
const harness=String.raw`
source "$1"
IFS= read -r -d '' key
IFS= read -r -d '' expected
normalize_api_key key
if [[ "$key" != "$expected" ]];then printf 'Normalization mismatch.\n' >&2;exit 3;fi
if valid_gemini_key "$key";then printf 'valid\n';else printf 'invalid\n';fi
`;

function run(t,input,expected,valid){
  if(!bash){t.skip('Bash is unavailable; configuration helper tests require Bash.');return;}
  const result=spawnSync(bash,['--noprofile','--norc','-c',harness,'key-helper-test',filename],{input:input+'\0'+expected+'\0',encoding:'utf8',timeout:10000});
  assert.equal(result.error,undefined,'The isolated Bash helper process must start.');
  assert.equal(result.status,0,'The helper must normalize safely without running deployment.');
  assert.equal(result.stderr,'','Synthetic credentials must never be logged to stderr.');
  assert.equal(result.stdout,valid?'valid\n':'invalid\n','Only a validation result may be printed.');
  assert.ok(!result.stdout.includes(legacy)&&!result.stdout.includes(auth));
}

test('configuration helper sourcing is inert and accepts legacy Gemini keys',t=>run(t,legacy,legacy,true));

test('configuration helper accepts long AQ auth keys without a legacy prefix assumption',t=>{
  assert.ok(auth.length>255);
  run(t,auth,auth,true);
});

test('hidden-prompt copy artifacts normalize only around the credential',t=>{
  for(const input of [' \t'+auth+'\r\n', '"'+auth+'"', "'"+auth+"'", ' \t"  '+auth+' \r\n" \t\r\n'])run(t,input,auth,true);
});

test('safe token punctuation remains intact during validation',t=>{
  const key='AQ.test_ONLY~with+base64/value=and-padding-0123456789';
  run(t,key,key,true);
});

test('embedded whitespace and control characters cannot be normalized into an accepted key',t=>{
  for(const separator of [' ','\t','\r','\n']){
    const key='AQ.synthetic'+separator+'test-only-key-0123456789';
    run(t,key,key,false);
  }
});

test('unmatched wrappers and shell or JSON metacharacters are rejected without logging',t=>{
  const fixtures=['"'+auth,auth+"'",'`'+auth+'`',auth+'"injected',auth+"'injected",auth+'\\injected',auth+'$(echo injected)',auth+';echo-injected',auth+'|injected',auth+'&injected',auth+'<injected',auth+'ž'];
  for(const key of fixtures)run(t,key,key,false);
});

test('credential length bounds reject empty, short and oversized input',t=>{
  for(const key of ['', 'short', 'AQ.'+'x'.repeat(4094)])run(t,key,key,false);
  run(t,' \t\r\n\v\f','',false);
  run(t,'AQ.'+'x'.repeat(4093),'AQ.'+'x'.repeat(4093),true);
});

test('pasted environment assignments are not mistaken for opaque credentials',t=>{
  for(const prefix of ['GEMINI_API_KEY=','GOOGLE_API_KEY=','OPENAI_API_KEY=','TAVILY_API_KEY=']){
    const key=prefix+auth;
    run(t,key,key,false);
  }
});

test('model arguments reject credential prefixes instead of exposing them as model names',t=>{
  if(!bash){t.skip('Bash is unavailable; configuration helper tests require Bash.');return;}
  const command=String.raw`
source "$1"
IFS= read -r -d '' model
if valid_model_id "$model";then printf 'valid\n';else printf 'invalid\n';fi
`;
  for(const [model,valid] of [['gemini-3.5-flash-lite',true],['gpt-6.1-terra',true],[legacy,false],[auth,false],['AQ.synthetic-key-0123456789',false],['aq.synthetic-key-0123456789',false],['tvly-test-only-0123456789',false],['sk-test-only-0123456789',false],['munitoai_synthetic-test-only-0123456789',false]]){
    const result=spawnSync(bash,['--noprofile','--norc','-c',command,'model-helper-test',filename],{input:model+'\0',encoding:'utf8',timeout:10000});
    assert.equal(result.error,undefined);
    assert.equal(result.status,0);
    assert.equal(result.stderr,'');
    assert.equal(result.stdout,valid?'valid\n':'invalid\n');
  }
});
