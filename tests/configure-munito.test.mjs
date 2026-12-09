import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validMunitoModel} from '../server/munito-key.mjs';

const bash=(process.platform==='win32'?['C:/Program Files/Git/bin/bash.exe','C:/Program Files/Git/usr/bin/bash.exe']:['/bin/bash','/usr/bin/bash']).find(existsSync);
const source=readFileSync(new URL('../deploy/configure-ai.sh',import.meta.url),'utf8');
const syntheticKey='munitoai_synthetic_test_only_0123456789';
const tavily='tvly-synthetic-test-only-0123456789';

function isolated(t,script,environment={}){
  if(!bash){t.skip('Bash is unavailable; configuration tests require Bash.');return;}
  const directory=mkdtempSync(join(tmpdir(),'businessengine-munito-config-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const root=directory.replaceAll('\\','/');
  mkdirSync(join(directory,'app'));mkdirSync(join(directory,'config'));
  writeFileSync(join(directory,'app','compose.yaml'),'services: {}\n');
  writeFileSync(join(directory,'config','.env'),"BUSINESS_ENGINE_MODE='ip'\n");
  const saved=`BUSINESS_ENGINE_PMF_PROVIDER=munito\nMUNITO_API_KEY='${syntheticKey}'\nTAVILY_API_KEY='${tavily}'\nMUNITO_PMF_MODEL='qwen/qwen3.8-27b'\nMUNITO_PLANNING_MODEL='qwen/qwen3.8-27b'\nMUNITO_PMF_MAX_REQUESTS=1234\nMUNITO_PMF_MAX_TOKENS=15000000\nMUNITO_PMF_CONCURRENCY=2\nMUNITO_SEARCH_PROVIDER=tavily\n`;
  writeFileSync(join(directory,'config','ai.env'),saved);
  const prepared=source.replace('local app_dir=/opt/businessengine config_dir=/etc/businessengine ai_file=/etc/businessengine/ai.env',`local app_dir='${root}/app' config_dir='${root}/config' ai_file='${root}/config/ai.env'`).replace('exec 9>/run/lock/businessengine-deploy.lock',`exec 9>'${root}/deploy.lock'`);
  const filename=join(directory,'configure-ai.sh');writeFileSync(filename,prepared);
  const result=spawnSync(bash,['--noprofile','--norc','-c',script,'isolated-config',filename.replaceAll('\\','/'),root],{env:{...process.env,FAIL_CHECK:'0',FAIL_RESTART:'0',...environment},encoding:'utf8',timeout:15000});
  assert.equal(result.error,undefined);
  assert.ok(!result.stdout.includes(syntheticKey)&&!result.stderr.includes(syntheticKey));
  assert.ok(!result.stdout.includes(tavily)&&!result.stderr.includes(tavily));
  return {result,filename,directory,saved,config:()=>readFileSync(join(directory,'config','ai.env'),'utf8')};
}

const mockSetup=String.raw`
source "$1"
fixture=$2
uname(){ printf 'Linux\n'; }
id(){ printf '0\n'; }
flock(){ return 0; }
compose_attempt=0
docker(){
  if [[ "$1" == image ]];then return 0;fi
  if [[ "$1" == run ]];then
    local payload
    IFS= read -r payload || true
    case "$*" in
      *server/check-munito.mjs)
        [[ "$payload" == *'"apiKey":"munitoai_synthetic_test_only_0123456789"'* && "$payload" == *'"model":"qwen/qwen3.8-27b"'* ]]||return 7
        printf 'munito-readonly\n' >> "$fixture/checks"
        [[ "$FAIL_CHECK" == 0 ]]||return 9;;
      *server/check-tavily.mjs)
        [[ "$payload" == '{"apiKey":"tvly-synthetic-test-only-0123456789"}' ]]||return 8
        printf 'tavily-readonly\n' >> "$fixture/checks";;
      *) return 6;;
    esac
    return 0
  fi
  if [[ "$1" == compose ]];then
    ((compose_attempt+=1))
    printf 'restart\n' >> "$fixture/checks"
    if [[ "$FAIL_RESTART" == 1 && "$compose_attempt" == 1 ]];then return 12;fi
    return 0
  fi
  return 5
}
main --keep-key --max-tokens 16000000
`;

test('Munito helper retains hidden keys and role settings with slash IDs while changing a limit',t=>{
  const fixture=isolated(t,mockSetup);if(!fixture)return;
  assert.equal(fixture.result.status,0,fixture.result.stderr);
  const updated=fixture.config();
  assert.match(updated,/BUSINESS_ENGINE_PMF_PROVIDER=munito/);
  assert.ok(updated.includes(`MUNITO_API_KEY='${syntheticKey}'`));assert.ok(updated.includes(`TAVILY_API_KEY='${tavily}'`));
  assert.match(updated,/MUNITO_PMF_MODEL='qwen\/qwen3\.8-27b'/);assert.match(updated,/MUNITO_PLANNING_MODEL='qwen\/qwen3\.8-27b'/);
  assert.match(updated,/MUNITO_PMF_MAX_REQUESTS=1234/);assert.match(updated,/MUNITO_PMF_CONCURRENCY=2/);
  assert.match(updated,/MUNITO_PMF_MAX_TOKENS=16000000/);assert.match(updated,/MUNITO_SEARCH_PROVIDER=tavily/);
  assert.equal(readFileSync(join(fixture.directory,'checks'),'utf8'),'munito-readonly\ntavily-readonly\nrestart\n');
  assert.equal(readFileSync(join(fixture.directory,'config','ai.env.previous'),'utf8'),fixture.saved);
});

test('a rejected Munito key leaves settings unchanged and never restarts the app',t=>{
  const fixture=isolated(t,mockSetup,{FAIL_CHECK:'1'});if(!fixture)return;
  assert.notEqual(fixture.result.status,0);assert.equal(fixture.config(),fixture.saved);
  assert.equal(readFileSync(join(fixture.directory,'checks'),'utf8'),'munito-readonly\n');
  assert.equal(existsSync(join(fixture.directory,'config','ai.env.previous')),false);
});

test('a failed Munito app restart restores the previous configuration',t=>{
  const fixture=isolated(t,mockSetup,{FAIL_RESTART:'1'});if(!fixture)return;
  assert.notEqual(fixture.result.status,0);assert.equal(fixture.config(),fixture.saved);
  assert.match(fixture.result.stderr,/previous AI settings were restored/);
  assert.equal(readFileSync(join(fixture.directory,'checks'),'utf8'),'munito-readonly\ntavily-readonly\nrestart\nrestart\n');
});

test('Munito shell model validation matches client IDs and rejects credentials and URL redirection',t=>{
  const models=['qwen/qwen3.8-27b','zai-org/glm-5.3-flash','qwen/qwen3.8-27b@eu-provider','simple-model','qwen/model@us','qwen/../model','https://other.example/model','qwen//model','/model','qwen/model/path','munitoai_synthetic_credential','sk-synthetic-credential','AQ.synthetic-credential','tvly-synthetic-credential','q'.repeat(161)];
  const code=String.raw`
source "$1"
for model in `+models.map(value=>"'"+value+"'").join(' ')+String.raw`;do
  if valid_model_id "$model" munito;then printf 'valid\n';else printf 'invalid\n';fi
done
`;
  const fixture=isolated(t,code);if(!fixture)return;
  assert.equal(fixture.result.status,0,fixture.result.stderr);
  assert.deepEqual(fixture.result.stdout.trim().split('\n'),models.map(model=>validMunitoModel(model)?'valid':'invalid'));
});
