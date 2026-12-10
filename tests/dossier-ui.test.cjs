const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture({staticDemo=false,api='/api',fetchHandler}={}){
  const calls=[],nodes=new Map(),storage=new Map();
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',style:{},dataset:{},open:false,
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{...(staticDemo?{}:{BUSINESS_ENGINE_API:api}),scrollTo(){}},document:{querySelector:node,querySelectorAll:selector=>selector==='[data-open-dossier]'?[node('[data-open-dossier]')]:[]},location:{hash:'#project/dossier-project'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{calls.push({url,...options});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
  run(fs.readFileSync(path.join(root,'app.js'),'utf8').split("\n$('#help-button').onclick=help;")[0]);
  run('showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  const record=clone(run('window.DEMO_BUSINESSES[2]'));
  record.id='dossier-project';record.revision=7;record.created=true;record.activeStep=1;
  record.phases[0]={status:'complete',live:true,provider:'openai',documentVersion:1,stats:{reportsCompleted:100,reportsTotal:100}};
  record.results={1:{provider:'openai',ideas:[{id:1,name:'Sustainable textiles <script>',score:78,provider:'openai',model:'saved-model',report:{status:'ready',pageCount:24,pdfUrl:'https://evil.example/report.pdf'},plan:{executiveSummary:'Saved summary',businessModel:'Repair services',financials:{assumptions:[]},sourceIds:[],provenance:{provider:'openai',model:'saved-model'}}}],selectedIds:[1]}};
  const set=record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`);
  set(record);run('serverCapabilities={pmf:{provider:"openai",displayName:"OpenAI",ready:true,documentVersion:1,reportPages:24,requestLimit:900,tokenLimit:12000000}};');
  return {run,node,calls,record,set,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`))};
}

function report(){return {version:1,ideaId:1,title:'Textile analysis <script>',pageCount:24,provider:'openai',model:'saved-model',generatedAt:'2026-12-08T10:00:00Z',
  sections:Array.from({length:22},(_,index)=>({id:'section-'+index,title:index===0?'TAM / SAM / SOM':index===1?'Risk and mitigation':'Work package '+index,body:'Source-based assumptions <img src=x>.\n\nA measurable validation test.',sourceIds:['S001','S002'],table:index===0?{columns:['Metric','Value'],rows:[['TAM','Estimate <script>'],['SOM','Needs validation']]}:{columns:[],rows:[]}})),
  sources:[{id:'S001',title:'Public evidence <img>',url:'https://example.org/evidence'},{id:'S002',title:'Unsafe evidence',url:'javascript:alert(1)'}]};}
const response=value=>({ok:true,status:200,json:async()=>value});

test('saved PDFs use computed same-origin download URLs and ignore descriptor URLs',()=>{
  const app=fixture();app.run('showIdea(1,1)');const html=app.run('window.dialog');
  assert.match(html,/View detailed analysis/);assert.match(html,/24 pages · saved PDF/);
  assert.match(html,/href="\/api\/businesses\/dossier-project\/plans\/1\/pdf" download/);
  assert.doesNotMatch(html,/evil\.example|<script>/);assert.equal(app.calls.length,0);
  assert.match(app.run('resultsTable(1)'),/24-page PDF saved/);
  assert.equal(app.run('window.BusinessServer.reportUrl("project/with?name",100,"pdf")'),'/api/businesses/project%2Fwith%3Fname/plans/100/pdf');
  for(const expression of ['window.BusinessServer.reportUrl("id",0,"pdf")','window.BusinessServer.reportUrl("id",101,"pdf")','window.BusinessServer.reportUrl("id",1,"https://evil.example")'])assert.throws(()=>app.run(expression),/Choose a saved/);
  const unsafe=fixture({api:'https://evil.example/api'});assert.throws(()=>unsafe.run('window.BusinessServer.reportUrl("id",1,"pdf")'),/own origin/);
});

test('saved Munito PDF analyses remain readable after switching to another provider',async()=>{
  const saved={...report(),provider:'munito',model:'qwen/qwen3.8-27b'};
  const app=fixture({fetchHandler:async()=>response({report:saved,metadata:{pageCount:24}})});
  app.run('state.results[1].provider="munito";state.phases[0].provider="munito";state.results[1].ideas[0].provider="munito";state.results[1].ideas[0].plan.provenance.provider="munito"');
  app.run('showIdea(1,1)');assert.match(app.run('window.dialog'),/Munito \(EU\)/);
  assert.match(app.run('window.dialog'),/View detailed analysis/);
  await app.run('showDossier(1)');
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].method,'GET');
  assert.match(app.run('window.dialog'),/Munito \(EU\) · qwen\/qwen3\.8-27b/);
  assert.match(app.run('window.dialog'),/Download saved PDF/);
});

test('opening a detailed analysis reads saved JSON, displays all sections and safely renders tables and citations',async()=>{
  const app=fixture({fetchHandler:async()=>response({report:report(),metadata:{pageCount:24}})});
  app.run('showIdea(1,1)');await app.node('[data-open-dossier]').onclick();
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/dossier-project/plans/1/report');
  assert.equal(app.calls[0].method,'GET');assert.equal(app.calls[0].credentials,'same-origin');assert.equal(app.calls[0].cache,'no-store');assert.equal(app.calls[0].body,undefined);
  const html=app.run('window.dialog');assert.equal((html.match(/class="dossier-section"/g)||[]).length,22);
  assert.match(html,/TAM \/ SAM \/ SOM/);assert.match(html,/Risk and mitigation/);assert.match(html,/Work package 21/);assert.match(html,/Estimate &lt;script&gt;/);
  assert.match(html,/href="https:\/\/example.org\/evidence"/);assert.doesNotMatch(html,/href="javascript:|<script>|<img|window\.print/);
  assert.match(html,/Download saved PDF/);app.node('#back-to-plan').onclick();assert.match(app.run('window.dialog'),/Saved summary/);
});

test('missing or malformed saved reports show a recoverable read error without generation',async()=>{
  const app=fixture({fetchHandler:async()=>({ok:false,status:404,json:async()=>({error:'No saved PDF <script>'})})});
  await app.run('showDossier(1)');assert.match(app.run('window.dialog'),/document could not be opened/);assert.match(app.run('window.dialog'),/No saved PDF &lt;script&gt;/);
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].method,'GET');app.node('#back-to-plan').onclick();assert.match(app.run('window.dialog'),/Saved summary/);
  const malformed=fixture({fetchHandler:async()=>response({report:{...report(),ideaId:2}})});await malformed.run('showDossier(1)');assert.match(malformed.run('window.dialog'),/could not be read/);
});

test('a delayed report cannot replace another plan dialog or a changed/deleted project',async()=>{
  for(const change of ['showIdea(1,1)','state.revision++','serverWorkspaceEpoch++']){
    let release;
    const app=fixture({fetchHandler:()=>new Promise(resolve=>release=()=>resolve(response({report:report(),metadata:{pageCount:24}})))});
    const loading=app.run('showDossier(1)');assert.match(app.run('window.dialog'),/Opening detailed analysis/);
    app.run(change);const current=app.run('window.dialog');release();await loading;assert.equal(app.run('window.dialog'),current);
  }
});

test('older completed plans and simulated plans do not claim to contain detailed PDFs',async()=>{
  const app=fixture(),legacy=clone(app.record);delete legacy.results[1].ideas[0].report;legacy.phases[0]={status:'complete',live:true,provider:'openai',documentVersion:0};app.set(legacy);
  app.run('showIdea(1,1)');const html=app.run('window.dialog');assert.match(html,/contains a compact plan/);assert.match(html,/existing results are kept as originally generated/);assert.doesNotMatch(html,/Download PDF|View detailed analysis/);
  await app.run('showDossier(1)');assert.equal(app.calls.length,0);assert.match(app.run('window.lastToast'),/not available/);
  const demo=fixture({staticDemo:true});demo.run('state=freshState();state.params.name="Demo";demoShowIdea(1,1)');assert.match(demo.run('window.dialog'),/illustrative demo plan/);assert.doesNotMatch(demo.run('window.dialog'),/href="[^\"]*\/pdf/);assert.equal(demo.calls.length,0);
});

test('new progress includes targeted research and saved PDFs while old paused work keeps its original task view',()=>{
  const app=fixture();app.run('state.phases[0]={status:"running",live:true,provider:"openai",documentVersion:1,progress:35,message:"writing_analyses",stats:{researchCompleted:8,plansCompleted:100,planResearchCompleted:41,planResearchTotal:100,chaptersCompleted:885,chaptersTotal:2200,reportsCompleted:40,reportsTotal:100,evaluationsCompleted:0,evaluationsTotal:2200}}');
  const html=app.run('phaseView()');assert.match(html,/Proposal-specific market research/);assert.match(html,/41 \/ 100/);assert.match(html,/Detailed analyses and saved PDFs/);assert.match(html,/Detailed chapters validated and saved/);assert.match(html,/885 \/ 2200/);assert.match(html,/40 \/ 100/);assert.match(html,/35%/);assert.match(html,/hours or longer/);
  assert.match(app.run('liveLog(0)'),/40 \/ 100 PDF analyses/);
  app.run('state.phases[0]={status:"paused",live:true,provider:"openai",documentVersion:0,progress:40,workTotal:249,stats:{researchCompleted:8,plansCompleted:100,evaluationsCompleted:1000,reportsCompleted:0,reportsTotal:0,planResearchCompleted:0,planResearchTotal:0,documentVersion:0}}');
  const old=app.run('phaseView()');assert.doesNotMatch(app.run('taskMarkup(0)'),/Detailed analyses|Proposal-specific/);assert.match(old,/original compact-plan format/);assert.match(old,/Start a new real PMF run/);
});

test('agent evaluation views resolve targeted citations from their saved response rather than workspace summaries',async()=>{
  const source={id:'P001S01',url:'https://proposal.example/competitor-evidence',title:'Proposal-specific competitor evidence <img>'};
  const app=fixture({fetchHandler:async()=>response({ratings:[{id:'technical',score:80,reasoning:'A saved model assessment with a plan-specific evidence source.',evidence:['A retrieved public competitor offer.'],sourceIds:['P001S01'],next:'Validate the pilot with buyers.',provider:'openai',model:'saved-model'}],provider:'openai',generatedAt:'2026-12-08T10:00:00Z',research:{sources:[source],coverageLimit:'Saved proposal sources.'}})});
  app.run('state.results[1].research={sources:[{id:"S001",url:"https://shared.example/industry",title:"Shared industry evidence"}]}');
  await app.run('window.BusinessServer.loadEvaluation(state,1,1)');
  const payload=app.json('evaluationPayload(1,1)');assert.deepEqual(payload.research.sources,[source]);
  const html=app.run('window.AgentEvaluations.render(evaluationPayload(1,1))');
  assert.match(html,/href="https:\/\/proposal.example\/competitor-evidence"/);assert.match(html,/Proposal-specific competitor evidence &lt;img&gt;/);assert.doesNotMatch(html,/<img/);
  assert.equal(app.calls.length,1);assert.equal(app.calls[0].method,'GET');
});

test('saved PDFs with content-driven page counts remain available in the browser',()=>{
 const app=fixture();app.run('state.results[1].ideas[0].report.pageCount=37');app.run('showIdea(1,1)');assert.match(app.run('window.dialog'),/37 pages · saved PDF/);assert.match(app.run('window.dialog'),/Download PDF/);assert.match(app.run('resultsTable(1)'),/37-page PDF saved/);
});
