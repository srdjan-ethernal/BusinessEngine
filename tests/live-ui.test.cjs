const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture({ready=true,fetchHandler}={}) {
  const calls=[],nodes=new Map(),storage=new Map();
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',style:{},dataset:{},open:false,
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{BUSINESS_ENGINE_API:'/api',scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project/live-business'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{calls.push({url,body:options.body?JSON.parse(options.body):null});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(read(file));
  run(read('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  // This fixture represents a saved legacy 100-plan run; new FORGE defaults have separate coverage.
  const business=clone(run('window.LEGACY_DEMO_TRANSLATIONS[2]'));
  business.id='live-business';business.revision=7;business.activeStep=1;business.results={};business.created=true;
  const capability={pmf:{provider:'openai',ready,reason:ready?'':'Configure the server API key <required>.',requestLimit:300,tokenLimit:3000000,models:{planning:'test-model'}}};
  run(`portfolio.businesses=[normalizeRecord(${JSON.stringify(business)})];state=portfolio.businesses[0];state.activeStep=1;portfolio.activeId=state.id;serverCapabilities=${JSON.stringify(capability)};`);
  return {run,node,calls,context,business,capability,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`)),set:record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`)};
}

function liveIdea(){return {id:1,name:'Factory plan <img src=x onerror=alert(1)>',score:76.5,price:2500,investment:20000,monthlyCash:0,provider:'openai',model:'test-model',generatedAt:'2026-12-08T10:00:00Z',
  plan:{executiveSummary:'A specific saved executive summary <script>alert(1)</script>',problem:'Saved customer problem',solution:'Saved solution',targetCustomer:'Regional manufacturers',marketOpportunity:'Source-based market hypothesis',businessModel:'Installation plus service <script>',competition:'Known alternatives',technology:'A pilot cell',goToMarket:'Interview buyers first',
    implementation:[{milestone:'Pilot <img>',weeks:4,owner:'Engineering lead'}],raci:[{activity:'Pilot',responsible:'Engineering',accountable:'Founder',consulted:'Customer',informed:'Team'}],
    financials:{initialInvestment:20000,price:2500,variableCostPerUnit:1000,monthlyFixedCosts:1500,expectedMonthlyUnits:1,monthlyRevenueEstimate:2500,monthlyOperatingProfit:0,paybackMonths:null,assumptions:['Sales are unvalidated']},
    risks:[{risk:'Demand risk',mitigation:'Customer interviews'}],validationExperiments:[{hypothesis:'Factories need a smaller cell',test:'Run a supervised pilot',successCriterion:'Measured cycle time'}],dataGaps:['Buyer willingness to pay'],sourceIds:['S001','S002'],provenance:{model:'test-model',generatedAt:'2026-12-08T10:00:00Z'}}};}
const research={sources:[{id:'S001',url:'https://example.org/report',title:'Industry report <img>'},{id:'S002',url:'javascript:alert(1)',title:'Unsafe link'}],queries:['robots in target region <script>'],coverageLimit:'Retrieved public sources only, not every available source.'};

test('missing API setup disables real PMF and never starts a simulated replacement',async()=>{
  const app=fixture({ready:false});
  const html=app.run('phaseView()');
  assert.match(html,/Real PMF needs server setup/);assert.match(html,/id="run-phase" disabled/);
  assert.match(html,/&lt;required&gt;/);assert.doesNotMatch(html,/Start demo stage|This demo completes/);
  await app.run('runPhase(0)');assert.equal(app.calls.length,0);assert.equal(app.run('state.phases[0].status'),'idle');
});

test('starting paid PMF uses the displayed project revision',async()=>{
  let responseRecord;
  const app=fixture({fetchHandler:async()=>({ok:true,status:200,json:async()=>({business:responseRecord})})});
  responseRecord=clone(app.business);responseRecord.revision=8;
  responseRecord.phases[0]={status:'running',live:true,provider:'openai',started:0,elapsed:0,progress:0};
  await app.run('runPhase(0)');
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/live-business/stages/1/start');
  assert.equal(app.calls[0].body.expectedRevision,7);assert.equal(app.run('state.phases[0].status'),'running');
});

test('live task counts and progress come from saved work rather than the demo clock',()=>{
  const app=fixture();
  app.run('state.phases[0]={status:"running",live:true,provider:"openai",elapsed:999999999,started:0,progress:17,message:"Reviewing plans",stats:{researchCompleted:8,plansCompleted:40,evaluationsCompleted:700},usage:{requests:70,tokens:80000}}');
  assert.equal(app.run('progress(0)'),17);
  const html=app.run('phaseView()');assert.match(html,/40 \/ 100/);assert.match(html,/700 \/ 2200/);assert.match(html,/17%/);assert.doesNotMatch(html,/This demo completes|18 s/);
  const next=app.json('state');next.phases[0].progress=18;next.phases[0].stats.evaluationsCompleted=710;
  assert.equal(app.run(`mergeServerWorkspace({businesses:[${JSON.stringify(next)}]})`),true,'a progress-only update must be visible without a revision change');
  assert.equal(app.run('progress(0)'),18);
});

test('saved full plans and research render safely with financial uncertainty preserved',()=>{
  const app=fixture(),idea=liveIdea(),record=clone(app.business);
  record.phases[0].status='complete';record.results={1:{provider:'openai',ideas:[idea],selectedIds:[1],research}};app.set(record);
  app.run('showIdea(1,1)');const html=app.run('window.dialog');
  assert.match(html,/Saved customer problem/);assert.match(html,/RACI/);assert.match(html,/Measured cycle time/);
  assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<img|<script|href="javascript:/);
  assert.match(html,/href="https:\/\/example.org\/report"/);assert.match(html,/Payback: Not established/);
  assert.match(html,/forecasts and assumptions/);assert.doesNotMatch(html,/Demo ICP|DEMO BUSINESS PLAN/);
  const results=app.run('resultsTable(1)');assert.match(results,/Installation plus service &lt;script&gt;/);assert.match(results,/Retrieved research sources/);assert.doesNotMatch(results,/href="javascript:/);
});

test('real AI evaluation pages use persisted model summaries and retrieved source links',()=>{
  const app=fixture(),idea=liveIdea();
  const ratings=app.json('window.AGENTS').map(agent=>({...agent,score:76.5,reasoning:'Saved AI assessment <script>',evidence:['A source-informed observation <img>'],sourceIds:['S001','S002'],next:'Interview target buyers',provider:'openai',model:'test-model',generatedAt:'2026-12-08'}));
  const html=app.run(`window.AgentEvaluations.render(${JSON.stringify({business:app.business,idea,stage:1,persisted:true,provider:'openai',ratings,research})})`);
  assert.match(html,new RegExp('not reviews by '+ratings.length+' people'));assert.match(html,/test-model/);assert.match(html,/Saved AI assessment &lt;script&gt;/);
  assert.match(html,/href="https:\/\/example.org\/report"/);assert.doesNotMatch(html,/href="javascript:|<script>|<img>|provider is simulated/);
});

test('restarting live research requires confirmation and sends the current revision',async()=>{
  let responseRecord;
  const app=fixture({fetchHandler:async()=>({ok:true,status:200,json:async()=>({business:responseRecord})})});
  const record=clone(app.business);record.phases[0].status='complete';record.results={1:{provider:'simulation',ideas:[],selectedIds:[]}};app.set(record);
  responseRecord=clone(record);responseRecord.revision=8;responseRecord.results={};responseRecord.phases[0]={status:'running',live:true,provider:'openai',started:0,elapsed:0,progress:0};
  app.run('restartPmf()');assert.equal(app.calls.length,0);assert.match(app.run('window.dialog'),/all later-stage validation results will be reset/);
  await app.node('#confirm-live-pmf').onclick();
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/live-business/stages/1/restart');assert.equal(app.calls[0].body.expectedRevision,7);
  assert.equal(app.run('state.phases[0].status'),'running');
});

test('later stages retain explicit simulation labels and their own saved scores',()=>{
  const app=fixture(),record=clone(app.business),idea=liveIdea();
  record.phases[0].status='complete';record.phases[1].status='complete';record.results={1:{provider:'openai',ideas:[idea],selectedIds:[1],research},2:{provider:'simulation',ideas:[{...idea,gtmScore:91}],selectedIds:[1]}};app.set(record);
  assert.match(app.run('resultsTable(2)'),/Go-To-Market is still a simulation/);
  assert.match(app.run('ideaScoreSummary(allIdeas()[0],2)'),/91\/100 · simulation/);
  assert.match(app.run('serverView("body")'),/Sales remains simulated/);
});

test('recorded Sales opens its workspace and exports the completed snapshot without invented financials',()=>{
 const app=fixture(),record=clone(app.business);record.activeStep=4;record.phases.forEach(p=>p.status='complete');record.phases[3].status='paused';
 record.results={1:{provider:'uploaded',provided:true,ideas:[{id:1,name:'Supplied idea'}],selectedIds:[1]},2:{provider:'uploaded',provided:true,ideas:[{id:1,name:'Supplied idea'}],selectedIds:[1]},3:{provider:'uploaded',provided:true,ideas:[{id:1,name:'Supplied idea'}],selectedIds:[1]},4:{provider:'sales',salesWorkspaceId:'workspace',ideas:[{id:1,name:'Sold pilot'}],selectedIds:[]}};app.set(record);app.run('window.BusinessSales={};serverCapabilities.sales={enabled:true};');
 assert.match(app.run('phaseView()'),/id="sales-root"/);assert.match(app.run('serverView("body")'),/owner-recorded opportunities/);assert.doesNotMatch(app.run('resultsView()'),/Saved Sales validation/);
 record.phases[3].status='complete';record.results[4].selectedIds=[1];record.results[4].ideas[0].salesMetrics={wonDeals:1,lostDeals:0,acceptedValueCents:500000,receivedCents:200000};app.set(record);const html=app.run('resultsView()');assert.match(html,/Saved Sales validation/);assert.match(html,/€2,000/);assert.doesNotMatch(html,/Demo preorders|NaN|Preorder value/);
 app.run('download=content=>window.exported=JSON.parse(content);exportProject();');const exported=app.json('window.exported');assert.match(exported.dataType,/OWNER-RECORDED SALES/);const last=exported.results[3];assert.equal(last.provider,'sales');assert.equal(last.ideas[0].salesMetrics.receivedCents,200000);assert.equal(last.ideas[0].financialModel,undefined);
});

test('business views report Sales receipts and exclude pre-existing sample revenue and profit',()=>{
 const app=fixture(),record=clone(app.business);record.meta.earned=999999;record.meta.profit=888888;record.salesSummary={source:'owner-recorded',receivedCents:200000,wonDeals:1,workspaces:1};app.set(record);app.run(read('business.js'));
 const detail=app.run('window.BusinessViews.detail(state)'),home=app.run('window.BusinessViews.home(portfolio)');for(const html of [detail,home]){assert.match(html,/Recorded receipts/);assert.match(html,/€2,000/);assert.match(html,/Won deals/);assert.doesNotMatch(html,/€999,999|€888,888/);}assert.match(detail,/Profit<\/small><strong>Not recorded/);assert.match(detail,/#sales\/live-business/);
 assert.match(home,/Sales records · Receipts and buyer decisions are entered by the owner/);assert.doesNotMatch(home,/Demo portfolio/);
});
