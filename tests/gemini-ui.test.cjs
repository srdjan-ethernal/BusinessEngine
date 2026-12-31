const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture({provider='gemini',searchProvider='tavily',ready=true,reason='',staticDemo=false,fetchHandler}={}){
  const calls=[],nodes=new Map(),storage=new Map();
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{insertAdjacentHTML(){},innerHTML:'',textContent:'',style:{},dataset:{},open:false,
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{...(staticDemo?{}:{BUSINESS_ENGINE_API:'/api'}),scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project/gemini-business'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{calls.push({url,body:options.body?JSON.parse(options.body):null});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
  run(fs.readFileSync(path.join(root,'app.js'),'utf8').split("\n$('#help-button').onclick=help;")[0]);
  run('window.actualRender=render;showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  // This fixture represents a saved legacy 100-plan run; new FORGE defaults have separate coverage.
  const business=clone(run('window.LEGACY_DEMO_TRANSLATIONS[2]'));
  business.id='gemini-business';business.revision=7;business.activeStep=1;business.results={};business.created=true;
  const capability={pmf:{provider,displayName:({gemini:'Gemini',openai:'OpenAI',munito:'Munito (EU)'})[provider]||'Unavailable provider',keyEnv:({gemini:'GEMINI_API_KEY',munito:'MUNITO_API_KEY',openai:'OPENAI_API_KEY'})[provider],ready,reason,searchProvider:['gemini','munito'].includes(provider)?searchProvider:null,searchKeyEnv:['gemini','munito'].includes(provider)?'TAVILY_API_KEY':null,searchNotice:provider==='munito'?'Munito inference uses its EU endpoint. Tavily is a separate search service. Account settings determine billing. <details>':'Gemini and Tavily have limited free quotas. Your provider account settings determine billing. <details>',requestLimit:provider==='gemini'?320:300,tokenLimit:8000000,models:{planning:provider+'-configured-model'}}};
  const set=record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`);
  set(business);run(`serverCapabilities=${JSON.stringify(capability)};`);
  return {run,node,calls,business,capability,set,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`))};
}

const research={sources:[{id:'S001',url:'https://example.org/robots',title:'Robotics source <img>'},{id:'S002',url:'javascript:alert(1)',title:'Unsafe source'}],coverageLimit:'Only retrieved public sources.'};
function savedIdea(provider){return {id:1,name:'Saved robot plan',score:78.5,price:1000,investment:3000,monthlyCash:0,provider,model:provider+'-saved-model',plan:{executiveSummary:'Specific saved proposal <script>',problem:'Saved buyer problem',solution:'Saved proposed solution',targetCustomer:'Manufacturers',businessModel:'Cell installation plus service',financials:{paybackMonths:null,assumptions:['Unverified sales volume']},sourceIds:['S001','S002'],dataGaps:['Customer demand'],provenance:{provider,model:provider+'-saved-model',generatedAt:'2026-12-08'}}};}
function complete(app,provider){const record=clone(app.business),idea=savedIdea(provider);record.phases[0]={status:'complete',live:true,provider,progress:100};record.results={1:{provider,ideas:[idea],selectedIds:[1],research}};app.set(record);return {record,idea};}

test('Gemini starts real PMF with Tavily research notice and revision fencing',async()=>{
  let saved;
  const app=fixture({fetchHandler:async()=>({ok:true,status:200,json:async()=>({business:saved})})});
  const html=app.run('phaseView()');
  assert.match(html,/Gemini API execution/);assert.match(html,/Gemini and Tavily have limited free quotas/);assert.match(html,/account settings determine billing/);
  assert.match(html,/&lt;details&gt;/);assert.doesNotMatch(html,/<details>|OpenAI|Google Search|This demo completes/);
  assert.match(html,/320 API requests/);assert.doesNotMatch(html,/id="run-phase" disabled|type="password"/);
  saved=clone(app.business);saved.revision=8;saved.phases[0]={status:'running',live:true,provider:'gemini',progress:0};
  await app.run('runPhase(0)');
  assert.equal(app.calls[0].url,'/api/businesses/gemini-business/stages/1/start');assert.equal(app.calls[0].body.expectedRevision,7);
});

test('missing Gemini or Tavily keys and unknown providers never fall back to simulation',async()=>{
  for(const options of [{ready:false,reason:'Configure GEMINI_API_KEY on the server.'},{ready:false,reason:'Configure TAVILY_API_KEY on the server for public-source research.'},{searchProvider:'unavailable',ready:false,reason:'Configure Tavily as the search provider on the server.'},{provider:'unavailable',ready:false,reason:'Unsupported PMF provider.'}]){
    const app=fixture(options),html=app.run('phaseView()');
    assert.match(html,/Real PMF needs server setup/);assert.match(html,/id="run-phase" disabled/);
    assert.ok(html.includes(options.reason),'the setup reason must identify the missing provider key');
    assert.doesNotMatch(html,/Start demo stage|This demo completes/);
    await app.run('runPhase(0)');assert.equal(app.calls.length,0);assert.equal(app.run('state.phases[0].status'),'idle');
  }
  const app=fixture({ready:false});assert.match(app.run('pmfSetupNotice()'),/GEMINI_API_KEY/);
});

test('saved Gemini and OpenAI plans retain actual provider and model after configuration switches',()=>{
  for(const [configured,saved] of [['openai','gemini'],['gemini','openai']]){
    const app=fixture({provider:configured});complete(app,saved);
    const table=app.run('resultsTable(1)'),name=saved==='gemini'?'Gemini':'OpenAI';
    assert.match(table,new RegExp('Saved '+name+' assessments'));assert.match(table,new RegExp(saved+'-saved-model'));
    assert.match(table,/Cell installation plus service/);assert.match(table,/Retrieved research sources/);
    assert.doesNotMatch(table,/href="javascript:|<img>|<script>/);
    app.run('showIdea(1,1)');const plan=app.run('window.dialog');
    assert.match(plan,new RegExp(name+' · '+saved+'-saved-model'));assert.match(plan,/Specific saved proposal &lt;script&gt;/);
    assert.match(plan,/href="https:\/\/example.org\/robots"/);assert.match(plan,/Payback: Not established/);
    assert.equal(app.run('projectDataType()'),'AI RESEARCH');
  }
});

test('Gemini evaluations display saved model responses, reasoning and validated citations',()=>{
  const app=fixture({provider:'openai'}),{idea}=complete(app,'gemini');
  const ratings=app.json('window.AGENTS').map(agent=>({...agent,score:78.5,reasoning:'Saved Gemini reasoning <script>',evidence:['Saved evidence'],next:'Test customer demand',provider:'gemini',model:'gemini-saved-model',generatedAt:'2026-12-08',sourceIds:['S001','S002']}));
  const html=app.run(`window.AgentEvaluations.render(${JSON.stringify({business:app.business,idea,stage:1,persisted:true,provider:'gemini',ratings,research})})`);
  assert.match(html,/saved Gemini responses/);assert.match(html,/Gemini · gemini-saved-model/);assert.match(html,new RegExp('not reviews by '+ratings.length+' people'));
  assert.match(html,/Saved Gemini reasoning &lt;script&gt;/);assert.match(html,/href="https:\/\/example.org\/robots"/);
  assert.doesNotMatch(html,/OpenAI|provider is simulated|href="javascript:|<script>/);
});

test('Tavily quota pauses preserve Gemini progress and offer resume or explicit restart',()=>{
  const app=fixture(),record=clone(app.business);
  record.phases[0]={status:'paused',live:true,provider:'gemini',progress:28,elapsed:999999999,stats:{researchCompleted:8,plansCompleted:55,evaluationsCompleted:300},error:'Tavily quota limit reached. Resume later.'};app.set(record);
  const html=app.run('phaseView()');
  assert.equal(app.run('progress(0)'),28);assert.match(html,/55 \/ 100/);assert.match(html,/300 \/ 2200/);
  assert.match(html,/Tavily quota limit reached/);assert.match(html,/Gemini API execution/);assert.match(html,/Resume real research/);assert.match(html,/id="restart-pmf"/);
  assert.doesNotMatch(html,/id="resume-phase" disabled|This demo completes|Start demo stage/);
  app.run('window.actualRender()');assert.equal(typeof app.node('#restart-pmf').onclick,'function');
  app.node('#restart-pmf').onclick();assert.match(app.run('window.dialog'),/Replace the current validation results/);
});

test('cross-provider resume is blocked while an explicit new run uses the configured provider',async()=>{
  const app=fixture(),record=clone(app.business);
  record.phases[0]={status:'paused',live:true,provider:'openai',progress:42};app.set(record);
  const html=app.run('phaseView()');assert.match(html,/OpenAI API execution/);assert.match(html,/saved run uses OpenAI/);
  assert.match(html,/id="resume-phase" disabled/);assert.match(html,/id="restart-pmf" /);
  await app.run('runPhase(0)');assert.equal(app.calls.length,0);
  app.run('restartPmf()');assert.match(app.run('window.dialog'),/starts Gemini API research/);
  assert.match(app.run('window.dialog'),/all later-stage validation results will be reset/);assert.equal(app.calls.length,0);
});

test('Gemini PMF results keep later stages labeled as simulation',()=>{
  const app=fixture(),{record,idea}=complete(app,'gemini');
  record.phases[1].status='complete';record.results[2]={provider:'simulation',ideas:[{...idea,gtmScore:91}],selectedIds:[1]};app.set(record);
  assert.match(app.run('resultsTable(2)'),/Go-To-Market is still a simulation/);
  assert.match(app.run('ideaScoreSummary(allIdeas()[0],2)'),/91\/100 · simulation/);
  assert.equal(app.run('projectDataType()'),'MIXED AI RESEARCH AND SIMULATION');
});

test('static GitHub demo keeps local simulation controls without provider setup',()=>{
  const app=fixture({staticDemo:true});assert.equal(app.run('serverConfigured'),false);
  assert.equal(app.run('pmfSetupNotice()'),'');assert.match(app.run('phaseView()'),/Start demo stage/);
  assert.equal(app.calls.length,0);
});

test('Munito starts real research through the existing saved-job API and explains separate Tavily search',async()=>{
  let saved;
  const app=fixture({provider:'munito',fetchHandler:async()=>({ok:true,status:200,json:async()=>({business:saved})})});
  const html=app.run('phaseView()');
  assert.match(html,/Munito \(EU\) API execution/);assert.match(html,/Munito inference uses its EU endpoint/);
  assert.match(html,/Tavily is a separate search service/);assert.match(html,/&lt;details&gt;/);
  assert.doesNotMatch(html,/OpenAI|Gemini|Start demo stage|type="password"|<details>/);
  assert.equal(app.run('pmfDefaultRequests()'),1000);
  saved=clone(app.business);saved.revision=8;saved.phases[0]={status:'running',live:true,provider:'munito',progress:0};
  await app.run('runPhase(0)');
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/gemini-business/stages/1/start');
  assert.equal(app.calls[0].body.expectedRevision,7);
  const unavailable=fixture({provider:'munito',ready:false});
  assert.match(unavailable.run('pmfSetupNotice()'),/MUNITO_API_KEY/);
  await unavailable.run('runPhase(0)');assert.equal(unavailable.calls.length,0);
});

test('saved Munito plans and agent reasoning retain provider identity after switching configuration',async()=>{
  const app=fixture({provider:'gemini'}),{idea,record}=complete(app,'munito');
  assert.match(app.run('resultsTable(1)'),/Saved Munito \(EU\) assessments/);
  app.run('showIdea(1,1)');assert.match(app.run('window.dialog'),/Munito \(EU\) · munito-saved-model/);
  assert.equal(app.run('projectDataType()'),'AI RESEARCH');
  const ratings=app.json('window.AGENTS').map(agent=>({...agent,score:78.5,reasoning:'Saved Munito reasoning <script>',evidence:['Saved evidence'],next:'Validate buyers',provider:'munito',model:'qwen/qwen3.8-27b',sourceIds:['S001','S002']}));
  const html=app.run(`window.AgentEvaluations.render(${JSON.stringify({business:app.business,idea,stage:1,persisted:true,provider:'munito',ratings,research})})`);
  assert.match(html,/saved Munito \(EU\) responses/);assert.match(html,/Munito \(EU\) · qwen\/qwen3\.8-27b/);
  assert.match(html,/Saved Munito reasoning &lt;script&gt;/);assert.match(html,/href="https:\/\/example.org\/robots"/);
  assert.doesNotMatch(html,/Gemini|href="javascript:|<script>/);
  record.phases[0]={status:'paused',live:true,provider:'munito',progress:42};app.set(record);
  assert.match(app.run('phaseView()'),/saved run uses Munito \(EU\)/);
  assert.match(app.run('phaseView()'),/id="resume-phase" disabled/);
  await app.run('runPhase(0)');assert.equal(app.calls.length,0);
});
