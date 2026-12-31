const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture({server=false,fetchHandler}={}){
  const calls=[],nodes=new Map(),storage=new Map();
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{insertAdjacentHTML(){},innerHTML:'',textContent:'',style:{},dataset:{},open:false,
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{...(server?{BUSINESS_ENGINE_API:'/api'}:{}),scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project/roster-business'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{calls.push({url,options});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(read(file));
  run(read('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('window.actualRender=render;showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  // This fixture represents a saved legacy 100-plan run; new FORGE defaults have separate coverage.
  const business=clone(run('window.LEGACY_DEMO_TRANSLATIONS[2]'));
  business.id='roster-business';business.revision=7;business.activeStep=1;business.results={};business.created=true;
  const set=record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`);
  set(business);
  run('serverCapabilities={pmf:{provider:"gemini",displayName:"Gemini",ready:true,agentCount:22,assessments:2200,workTotal:249,requestLimit:320,tokenLimit:8000000}};');
  return {run,node,calls,business,set,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`))};
}

function historicalRatings(app){
  const ratings=app.json('window.AGENTS');
  ratings.push({id:'robotics',name:'Robotics expert',role:'Robots and applications',category:'Product',code:'A02'},
    {id:'government',name:'Public funding expert',role:'Grants and support',category:'Capital',code:'A11'});
  return ratings.sort((a,b)=>Number(a.code.slice(1))-Number(b.code.slice(1))).map((agent,index)=>({...agent,score:65+index,reasoning:'Original saved '+agent.id+' reasoning',evidence:['Saved evidence'],next:'Saved next step',provider:'gemini',model:'historical-model'}));
}

test('suggested panels require explicit application and never mutate the saved reviewer selection',()=>{
  const app=fixture(),before=app.json('state.params.agentIds'),catalog=app.json('window.AGENTS');
  const markup=app.run('reviewAgentPicker()');assert.match(markup,/Customer discovery/);assert.match(markup,/Go-to-market/);assert.match(markup,/Delivery and risk/);
  const panels=app.json('REVIEW_PANELS');for(const panel of Object.values(panels)){assert.equal(panel.ids.length,6);assert.equal(new Set(panel.ids).size,6);assert.ok(panel.ids.every(id=>catalog.some(a=>a.id===id)));}
  app.run('window.reviewBoxes=window.AGENTS.map(a=>({value:a.id,checked:true}));document.querySelectorAll=()=>window.reviewBoxes;bindReviewAgentPicker();');
  app.node('#review-panel-preset').value='discovery';
  assert.equal(app.run('window.reviewBoxes.filter(b=>b.checked).length'),22);
  app.node('#apply-review-panel').onclick();
  assert.deepEqual(app.json('window.reviewBoxes.filter(b=>b.checked).map(b=>b.value)'),catalog.filter(a=>panels.discovery.ids.includes(a.id)).map(a=>a.id));
  assert.deepEqual(app.json('state.params.agentIds'),before);
  assert.equal(app.node('#selected-agent-count').textContent,'6 of 22 selected');
  app.node('#select-all-agents').onclick();assert.equal(app.run('window.reviewBoxes.filter(b=>b.checked).length'),22);
  app.node('#review-panel-preset').value='unknown';app.node('#apply-review-panel').onclick();assert.equal(app.run('window.reviewBoxes.filter(b=>b.checked).length'),22);
});
function completedRecord(app,count=24,provider='gemini'){
  const record=clone(app.business);
  record.phases[0]={status:'complete',live:provider!=='simulation',provider,agentCount:count,assessments:count*100,workTotal:count===24?269:249,progress:100,stats:{researchCompleted:8,plansCompleted:100,evaluationsCompleted:count*100,evaluationsTotal:count*100}};
  record.results={1:{provider,agentCount:count,ideas:[{id:1,name:'Saved plan',score:76.5,plan:{businessModel:'Saved business model'}}],selectedIds:[1]}};
  return record;
}

test('active team removes only the requested roles and retains existing role codes',()=>{
  const app=fixture(),agents=app.json('window.AGENTS');
  assert.equal(agents.length,22);
  assert.ok(!agents.some(agent=>['robotics','government'].includes(agent.id)));
  assert.deepEqual(agents.map(agent=>agent.code),Array.from({length:24},(_,index)=>'A'+String(index+1).padStart(2,'0')).filter(code=>!['A02','A11'].includes(code)));
  const html=app.run('agentsView()');assert.equal((html.match(/class="agent-card"/g)||[]).length,22);
  assert.match(html,/22 agents\. One clearer decision/);assert.match(html,/All agents · 22/);
  assert.doesNotMatch(html,/Robotics expert|Public funding expert/);
  app.run('sidebar()');assert.equal(app.node('[data-nav="agents"] .nav-count').textContent,'22');
});

test('remaining simulation scores retain their original pre-removal seed positions',()=>{
  const app=fixture(),agents=app.json('window.AGENTS');
  const legacyHash=value=>{let result=0;for(const character of value)result=(result*31+character.charCodeAt(0))>>>0;return result;};
  for(const params of [{name:'Stable old project',capital:150000,industry:'Robotics'},{name:'Another business',capital:5000,region:'Europe'}]){
    for(const stage of [1,2,3,4]){
      const actual=app.run(`window.AgentEvaluations.scores(${JSON.stringify(params)},17,${stage})`);
      assert.equal(actual.length,22);
      for(const rating of actual){
        const oldPosition=Number(agents.find(agent=>agent.id===rating.id).code.slice(1))-1;
        const expected=62+(legacyHash(legacyHash(JSON.stringify(params))+'|16|'+stage+'|'+oldPosition)%370)/10;
        assert.equal(rating.score,expected,rating.id+' must retain its previous individual score');
      }
    }
  }
});

test('new PMF work uses the current 22 roles and 2200 assessments',()=>{
  const app=fixture({server:true}),record=clone(app.business);
  record.phases[0]={status:'running',live:true,provider:'gemini',agentCount:22,assessments:2200,workTotal:249,progress:55,stats:{researchCompleted:8,plansCompleted:100,evaluationsCompleted:600,evaluationsTotal:2200}};app.set(record);
  assert.match(app.run('pmfSetupNotice()'),/2,200 assessments from 22 specialized AI roles/);
  const html=app.run('phaseView()');assert.match(html,/22 specialized AI role reviews per plan/);assert.match(html,/600 \/ 2200/);
  assert.match(html,/22 AI roles use the configured model/);assert.doesNotMatch(html,/2,400|2400|24 specialized/);
});

test('historical 24-role API snapshots retain removed roles, scores and actual counts',async()=>{
  let ratings;
  const app=fixture({server:true,fetchHandler:async()=>({ok:true,status:200,json:async()=>({provider:'gemini',ratings,generatedAt:'2026-12-08'})})});
  ratings=historicalRatings(app);app.set(completedRecord(app));
  await app.run('window.BusinessServer.loadEvaluation(state,1,1)');
  assert.equal(app.run('evaluationPayload(1,1).ratings.length'),24);
  const html=app.run('window.AgentEvaluations.render(evaluationPayload(1,1))');
  assert.equal((html.match(/class="evaluation-card"/g)||[]).length,24);
  assert.match(html,/24 \/ 24/);assert.match(html,/responses from 24 specialized AI roles/);
  assert.match(html,/Robotics expert/);assert.match(html,/Public funding expert/);assert.match(html,/Original saved robotics reasoning/);assert.match(html,/Original saved government reasoning/);
  assert.equal(app.run('evaluationPayload(1,1).average'),76.5);
});

test('completed historical counts remain 24 while a replacement research run uses 22',()=>{
  const app=fixture({server:true});app.set(completedRecord(app));
  const table=app.run('resultsTable(1)');assert.match(table,/assessments from 24 specialized roles/);
  const phase=app.run('phaseView()');assert.match(phase,/24 specialized AI role reviews per plan/);assert.match(phase,/2400 \/ 2400/);
  app.run('restartPmf()');assert.match(app.run('window.dialog'),/100 plans and 22 AI role reviews per plan/);
  const record=completedRecord(app,24,'simulation');app.set(record);
  assert.match(app.run('resultsTable(1)'),/Average of 24 independent agent scores/);
  assert.match(app.run('demoLiveLog(0)'),/24 \/ 24 evaluations complete/);
  assert.match(app.run('demoTaskMarkup(0)'),/Independent evaluation by 24 expert agents/);
  assert.match(app.run('demoPhaseView()'),/<strong>24 expert agents<\/strong>/);
});

test('legacy paused rosters require restart without discarding saved work on resume',async()=>{
  const app=fixture({server:true}),record=clone(app.business);
  record.phases[0]={status:'paused',live:true,provider:'gemini',agentCount:24,assessments:2400,workTotal:269,rosterChanged:true,progress:43,stats:{researchCompleted:8,plansCompleted:60,evaluationsCompleted:300,evaluationsTotal:2400}};app.set(record);
  const html=app.run('phaseView()');assert.match(html,/agent team changed/);assert.match(html,/saved run uses 24 roles/);assert.match(html,/current 22 roles/);
  assert.match(html,/id="resume-phase" disabled/);assert.match(html,/id="restart-pmf" /);
  await app.run('runPhase(0)');assert.equal(app.calls.length,0);assert.equal(app.run('state.phases[0].progress'),43);
  app.run('window.actualRender()');app.node('#restart-pmf').onclick();
  assert.match(app.run('window.dialog'),/Replace the current validation results/);assert.equal(app.calls.length,0);
});

test('public copy and new demo evaluations show 22 without changing simulation timers',()=>{
  const app=fixture(),ratings=app.run('window.AgentEvaluations.scores(state.params,1,1)');
  const html=app.run(`window.AgentEvaluations.render({business:state,idea:{id:1,name:'New idea'},stage:1,ratings:${JSON.stringify(ratings)}})`);
  assert.match(html,/22 \/ 22/);assert.equal((html.match(/class="evaluation-card"/g)||[]).length,22);
  assert.match(read('index.html'),/nav-count">22</);assert.match(read('marketing.html'),/22 AI review roles/);
  assert.match(read('investment.html'),/from 22 simulated agent perspectives/);assert.match(read('marketing.html'),/https:\/\/5\.222\.85\.53\/login/);
  assert.deepEqual(app.json('PHASES.map(phase=>phase.demo)'),[18000,20000,24000,22000]);
  assert.match(app.run('setup()'),/22 selected agents/);app.run('help()');assert.match(app.run('window.dialog'),/The 22 AI experts/);
});
