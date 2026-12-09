const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
function fixture(){
  const nodes=new Map(),node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',open:false,classList:{toggle(){},remove(){},add(){}},querySelectorAll:()=>[],setAttribute(){},close(){},showModal(){}});return nodes.get(selector);};
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,window:{BUSINESS_ENGINE_API:'/api',scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:''},localStorage:{getItem:()=>null,setItem(){}},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0});
  const run=source=>vm.runInContext(source,context),read=file=>fs.readFileSync(path.join(root,file),'utf8');
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(read(file));
  run(read('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('showDialog=html=>window.dialog=html;render=()=>{};serverReady=true;route="project";state=normalizeRecord(window.DEMO_BUSINESSES[2]);state.id="gtm-ui";state.revision=7;state.activeStep=2;state.params.planCount=1;state.params.agentIds=["finance","gtm"];state.phases[0]={status:"complete",live:true};state.phases[1]={status:"idle",live:true,workTotal:4,agentCount:2,stats:{}};serverCapabilities={pmf:{provider:"openai",ready:true,requestLimit:900},gtm:{enabled:true}};state.results={1:{provider:"openai",ideas:[{id:1,name:"Robot pilot",score:80,plan:{businessModel:"Pilot installations"}}],selectedIds:[1]}};');
  return {run,node};
}
test('real GTM screen uses saved counters, chosen agents and real start controls',()=>{
  const app=fixture(),html=app.run('phaseView()');assert.match(html,/Research-backed launch strategies for 1 selected PMF plan/);assert.match(html,/Start GTM research/);assert.match(html,/average of 2 selected agents/);assert.match(html,/Website, email and social content are saved as drafts/);assert.doesNotMatch(html,/Start demo|This demo completes/);
  app.run('state.phases[1].progress=25;state.phases[1].elapsed=999999;state.phases[1].status="running";state.phases[1].stats={completed:1,researchCompleted:1,plansCompleted:0}');
  assert.equal(app.run('progress(1)'),25);assert.match(app.run('taskMarkup(1)'),/1 \/ 1/);assert.match(app.run('phaseActions(1)'),/Pause GTM research/);
});
test('GTM pause displays errors, 20-minute retries and manual resume',()=>{
  const app=fixture();app.run('state.phases[1]={live:true,status:"paused",error:"Provider capacity",autoResume:{enabled:true,intervalMs:1200000,nextAttemptAt:Date.now()+1200000}}');
  const html=app.run('phaseView()');assert.match(html,/Provider capacity/);assert.match(html,/Automatic resume every 20 minutes/);assert.match(html,/Resume real research/);assert.match(html,/Pause automatic retries/);
});
test('GTM start sends the displayed project revision and stage-two endpoint',async()=>{
  const app=fixture();app.run('serverMutation=async operation=>operation();window.BusinessServer.stage=async(...args)=>window.sent=args;');await app.run('runPhase(1)');assert.equal(app.run('JSON.stringify(window.sent)'),JSON.stringify(['gtm-ui',2,'start',7]));
});
test('saved GTM table links to stage-two scores and opens a complete escaped strategy',async()=>{
  const {strategy}=await import('./fixtures/gtm.mjs'),app=fixture(),g=strategy();g.website.headline='<img src=x onerror=alert(1)>';g.research={sources:[{id:'G001S01',url:'https://example.org/evidence',title:'Public evidence'}]};g.provenance={provider:'openai',model:'test-model',generatedAt:'2026-12-09T12:00:00Z'};
  app.run('state.phases[1].status="complete";state.results[2]={provider:"openai",agentCount:2,ideas:[{id:1,name:"Robot pilot",gtmScore:75,plan:state.results[1].ideas[0].plan,gtm:'+JSON.stringify(g)+'}],selectedIds:[1]};');
  const table=app.run('resultsTable(2)');assert.match(table,/Open GTM strategy/);assert.match(table,/#evaluations\/gtm-ui\/2\/1/);assert.doesNotMatch(table,/still a simulation/);
  app.run('showIdea(1,2)');const dialog=app.run('window.dialog');for(const label of ['Ideal customer profile','Product catalogue','Website draft','Email sequence','Social content','90-day roadmap','Saved agent assessments'])assert.ok(dialog.includes(label));assert.match(dialog,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(dialog,/<img src=x/);
  app.run('download=(...args)=>window.downloadArgs=args;');app.node('#download-gtm').onclick();assert.equal(app.run('window.downloadArgs[1]'),'BusinessEngine-GTM-1.json');assert.equal(JSON.parse(app.run('window.downloadArgs[0]')).region,'Europe');
});
test('GTM restart confirms preservation of PMF before calling stage-two restart',async()=>{
  const app=fixture();app.run('restartGtm()');assert.match(app.run('window.dialog'),/PMF plans, scores and PDFs are preserved/);app.run('serverMutation=async operation=>operation();window.BusinessServer.stage=async(...args)=>window.sent=args;');await app.node('#confirm-gtm').onclick();assert.equal(app.run('JSON.stringify(window.sent)'),JSON.stringify(['gtm-ui',2,'restart',7]));
});
test('historical simulated GTM keeps its simulation label',()=>{
  const app=fixture();app.run('state.phases[1]={status:"complete",live:false};state.results[2]={provider:"simulation",ideas:[],selectedIds:[]};');assert.equal(app.run('isLiveGtm()'),false);assert.match(app.run('resultsTable(2)'),/still a simulation/);
});
