const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const clone=value=>JSON.parse(JSON.stringify(value));
const nextAttempt=Date.UTC(2026,11,9,12,30);

function fixture({staticDemo=false,fetchHandler}={}){
  const calls=[],nodes=new Map(),storage=new Map(),intervals=[];
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{insertAdjacentHTML(){},innerHTML:'',textContent:'',style:{},dataset:{},open:false,
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{...(staticDemo?{}:{BUSINESS_ENGINE_API:'/api'}),scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project/retry-project'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:(_fn,delay)=>{intervals.push(delay);return 0;},
    fetch:async(url,options)=>{calls.push({url,...options,body:options.body?JSON.parse(options.body):null});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
  run(fs.readFileSync(path.join(root,'app.js'),'utf8').split("\n$('#help-button').onclick=help;")[0]);
  run('window.actualRender=render;showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  const record=clone(run('window.DEMO_BUSINESSES[2]'));
  record.id='retry-project';record.revision=7;record.created=true;record.activeStep=1;record.results={};
  record.phases[0]={status:'paused',live:true,provider:'gemini',documentVersion:1,progress:40,error:'Tavily quota reached <script>',autoResume:{enabled:true,intervalMs:1200000,nextAttemptAt:nextAttempt}};
  const set=record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`);
  set(record);run('serverCapabilities={pmf:{provider:"gemini",displayName:"Gemini",ready:true,documentVersion:1,requestLimit:1000,tokenLimit:12000000}};');
  return {run,node,calls,record,set,intervals,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`))};
}
const response=record=>({ok:true,status:200,json:async()=>({business:record})});

test('paused real research shows the authoritative next server attempt and keeps manual resume',()=>{
  const app=fixture(),html=app.run('phaseView()');
  assert.match(html,/Automatic resume every 20 minutes/);assert.match(html,/Next server attempt/);
  assert.match(html,/datetime="2026-12-09T12:30:00\.000Z"/);assert.match(html,/09 Dec 2026/);
  assert.match(html,/browser is closed/);assert.match(html,/Request and token limits stay unchanged/);
  assert.match(html,/id="resume-phase"[^>]*>Resume real research/);assert.match(html,/id="pause-auto-resume"/);
  assert.match(html,/Tavily quota reached &lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
  assert.equal(app.calls.length,0);assert.deepEqual(app.intervals,[],'Rendering must not create a browser retry scheduler');
});

test('manual resume and pause-automatic-retries buttons invoke existing server actions',async()=>{
  let saved;
  const app=fixture({fetchHandler:async()=>response(saved)});
  app.run('window.actualRender()');
  saved=clone(app.record);saved.revision=8;saved.phases[0]={...saved.phases[0],status:'running',error:undefined,autoResume:{enabled:true,intervalMs:1200000,nextAttemptAt:null}};
  await app.node('#resume-phase').onclick();
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/retry-project/stages/1/start');
  assert.equal(app.calls[0].method,'POST');assert.equal(app.calls[0].body.expectedRevision,7);
  app.set(app.record);app.run('window.actualRender()');
  saved=clone(app.record);saved.revision=8;saved.phases[0].autoResume={enabled:false,intervalMs:1200000,nextAttemptAt:null};delete saved.phases[0].error;
  await app.node('#pause-auto-resume').onclick();
  assert.equal(app.calls.length,2);assert.equal(app.calls[1].url,'/api/businesses/retry-project/stages/1/pause');
  assert.equal(app.calls[1].method,'POST');assert.match(app.run('window.lastToast'),/automatic retries are paused/);
  assert.match(app.run('progressMarkup(0)'),/Automatic retries are paused/);assert.doesNotMatch(app.run('phaseActions(0)'),/pause-auto-resume/);
});

test('running research advertises failure recovery without scheduling an interruption',()=>{
  const app=fixture();app.run('state.phases[0].status="running";state.phases[0].autoResume.nextAttemptAt=null');
  const html=app.run('progressMarkup(0)');assert.match(html,/If research pauses after an error/);assert.doesNotMatch(html,/Next server attempt/);
  const buttons=app.run('phaseActions(0)');assert.match(buttons,/Pause research/);assert.doesNotMatch(buttons,/Resume real research|Pause automatic retries/);
  assert.equal(app.calls.length,0);assert.deepEqual(app.intervals,[]);
});

test('invalid scheduling metadata is never rendered as executable text or a fabricated date',()=>{
  const app=fixture();app.run('state.phases[0].autoResume.nextAttemptAt="<img src=x onerror=alert(1)>"');
  const html=app.run('progressMarkup(0)');assert.match(html,/scheduled on the server/);assert.doesNotMatch(html,/<img|Invalid Date|datetime=/);
  for(const code of ['state.phases[0].autoResume.enabled="true"','state.phases[0].autoResume.intervalMs=1']){
    app.set(app.record);app.run(code);assert.doesNotMatch(app.run('progressMarkup(0)'),/Automatic resume every/);
    assert.doesNotMatch(app.run('phaseActions(0)'),/pause-auto-resume/);
  }
});

test('completed, idle, simulated and legacy metadata-free work never claim automatic retries',()=>{
  const app=fixture();
  for(const status of ['complete','idle']){
    app.set(app.record);app.run(`state.phases[0].status=${JSON.stringify(status)}`);
    assert.doesNotMatch(app.run('progressMarkup(0)'),/Automatic resume every|Next server attempt/);
    assert.doesNotMatch(app.run('phaseActions(0)'),/pause-auto-resume/);
  }
  app.set(app.record);app.run('delete state.phases[0].autoResume');assert.doesNotMatch(app.run('progressMarkup(0)'),/Automatic resume every|Automatic retries are paused/);
  const demo=fixture({staticDemo:true});assert.doesNotMatch(demo.run('progressMarkup(0)'),/Automatic resume every|Next server attempt/);assert.doesNotMatch(demo.run('phaseActions(0)'),/pause-auto-resume/);
  app.set(app.record);app.run('state.phases[1]={status:"paused",autoResume:{enabled:true,intervalMs:1200000,nextAttemptAt:1}}');
  assert.doesNotMatch(app.run('progressMarkup(1)'),/Automatic resume every|Next server attempt/);assert.doesNotMatch(app.run('phaseActions(1)'),/pause-auto-resume/);
});

test('early research progress remains visible below one percent of the complete document workflow',()=>{
  const app=fixture();
  app.run('state.phases[0].progress=0;state.phases[0].stats={completed:3,total:749,researchCompleted:3};');
  const html=app.run('progressMarkup(0)');
  assert.match(html,/0\.4%/);assert.match(html,/Saved tasks: <strong>3 \/ 749/);
  assert.match(html,/aria-valuenow="0\.4"/);assert.match(html,/Overall progress includes research, writing and agent reviews/);
  assert.equal(app.run('progress(0)'),0,'The presentation does not rewrite authoritative server progress');
  for(const invalid of ['state.phases[0].stats.completed=-1','state.phases[0].stats.completed=750','state.phases[0].stats.completed="<script>"','state.phases[0].stats.total=0']){
    app.run('state.phases[0].stats={completed:3,total:749}');app.run(invalid);
    assert.doesNotMatch(app.run('progressMarkup(0)'),/Saved tasks:|<script>|NaN|Infinity/);
  }
});

test('paused research without an error does not claim an API request is still running',()=>{
  const app=fixture();
  app.run('delete state.phases[0].error;state.phases[0].message="research";state.phases[0].autoResume.enabled=false;');
  const html=app.run('liveLog(0)');assert.match(html,/Research is paused; completed work is saved/);
  assert.doesNotMatch(html,/Researching public sources|quota|API key/);
  assert.match(app.run('progressMarkup(0)'),/Automatic retries are paused/);
});

test('the last failed task stays visible after manual pause clears the scheduling error',()=>{
  const app=fixture();
  const failure={message:'Gemini returned an incomplete response <script>',taskLabel:'Research: Competitors <img>',occurredAt:nextAttempt,attempts:4,code:'incomplete',reason:'output_limit'};
  app.run(`state.phases[0].lastFailure=${JSON.stringify(failure)};delete state.phases[0].error;state.phases[0].autoResume.enabled=false;`);
  const html=app.run('progressMarkup(0)');
  assert.match(html,/Last failed attempt/);assert.match(html,/Gemini returned an incomplete response &lt;script&gt;/);
  assert.match(html,/Task: Research: Competitors &lt;img&gt;/);assert.match(html,/Failed attempts: 4/);
  assert.match(html,/datetime="2026-12-09T12:30:00\.000Z"/);assert.match(html,/Automatic retries are paused/);
  assert.doesNotMatch(html,/<script>|<img>|No failure details/);
  app.run(`state.phases[0].error=${JSON.stringify(failure.message)}`);
  assert.equal(app.run('progressMarkup(0)').split('Gemini returned an incomplete response').length,2,'The same failure is shown once');
  for(const status of ['idle','complete']){
    app.run(`state.phases[0].status=${JSON.stringify(status)}`);
    assert.doesNotMatch(app.run('progressMarkup(0)'),/Last failed attempt|Gemini returned an incomplete/);
  }
});

test('old pauses disclose missing failure details without inventing a quota diagnosis',()=>{
  const app=fixture();app.run('delete state.phases[0].error;delete state.phases[0].lastFailure;');
  const html=app.run('pmfFailureNotice(state.phases[0])');assert.match(html,/No failure details were saved for this pause/);
  assert.doesNotMatch(html,/quota|rate limit|rejected|API key/);
  app.run('state.phases[0].lastFailure={message:"Saved failure",occurredAt:"<script>",attempts:"<img>"};');
  assert.doesNotMatch(app.run('pmfFailureNotice(state.phases[0])'),/datetime=|Invalid Date|Failed attempts|<script>|<img>/);
});
