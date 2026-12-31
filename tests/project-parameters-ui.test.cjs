const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));

function fixture({stored={},server=false,fetchHandler}={}){
  const calls=[],nodes=new Map();
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',style:{},dataset:{},open:false,values:{},
      classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},reportValidity:()=>true,close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  class FormValues {constructor(form){this.values=form.values;}getAll(key){const value=this.values[key];return value===undefined||value===''?[]:String(value).split(',');}[Symbol.iterator](){return Object.entries(this.values)[Symbol.iterator]();}}
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,FormData:FormValues,
    window:{...(server?{BUSINESS_ENGINE_API:'/api'}:{}),scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project'},
    localStorage:{getItem:key=>stored[key]||null,setItem:(key,value)=>{stored[key]=value;}},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{calls.push({url,body:options.body?JSON.parse(options.body):null});if(!fetchHandler)throw new Error('Unexpected API call');return fetchHandler(url,options);}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','business.js','evaluations.js','server-client.js'])run(read(file));
  run(read('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('showDialog=html=>window.dialog=html;toast=message=>window.lastToast=message;render=()=>{};serverReady=true;route="project";');
  const json=expression=>JSON.parse(run(`JSON.stringify(${expression})`));
  const set=record=>run(`state=normalizeRecord(${JSON.stringify(record)});portfolio.businesses=[state];portfolio.activeId=state.id;`);
  const fill=values=>{values={...values,agentIds:values.agentIds===undefined?json('selectedReviewAgents().map(agent=>agent.id)'):values.agentIds};node('#project-form').values=Object.fromEntries(Object.entries(values).map(([key,value])=>[key,String(value??'')]));};
  return {run,node,calls,stored,json,set,fill};
}
function project(app,params={}){const record=app.json('window.DEMO_BUSINESSES[2]');record.id='custom-project';record.params={...record.params,name:'Textile lab',industry:'Sustainable fashion',region:'Japan',...params};return record;}

test('new projects default to Europe while legacy and custom markets keep their meaning',()=>{
  const app=fixture();assert.equal(app.run('freshState().params.region'),'Europe');
  assert.equal(app.run('freshState().params.innovationLevel'),'standard');assert.equal(app.run('freshState().params.ideaDiversity'),'balanced');
  for(const [before,after] of [['Srbija i DACH','Serbia and DACH'],['Serbia and DACH','Serbia and DACH'],['Japan and Korea','Japan and Korea']]){
    const record=project(app,{region:before});delete record.params.innovationLevel;delete record.params.ideaDiversity;app.set(record);
    assert.equal(app.run('state.params.region'),after);
    assert.equal(app.run('state.params.innovationLevel'),'standard');assert.equal(app.run('state.params.ideaDiversity'),'balanced');
  }
  app.set(project(app,{innovationLevel:'breakthrough',ideaDiversity:'focused'}));
  assert.equal(app.run('state.params.innovationLevel'),'breakthrough');assert.equal(app.run('state.params.ideaDiversity'),'focused');
});

test('industry is escaped free text and both choice controls expose the exact options',()=>{
  const app=fixture();app.set(project(app,{industry:'Circular fashion & "repair" <script>',innovationLevel:'disruptive',ideaDiversity:'wide'}));
  const html=app.run('setup()');
  assert.match(html,/<input name="industry" type="text" value="Circular fashion &amp; &quot;repair&quot; &lt;script&gt;" required maxlength="120"/);
  assert.doesNotMatch(html,/<select name="industry"|<script>/);
  const innovation=html.match(/<select name="innovationLevel"[\s\S]*?<\/select>/)[0],diversity=html.match(/<select name="ideaDiversity"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...innovation.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].map(match=>[match[1],match[2]]),[['standard','Standard business'],['incremental','Incremental innovation'],['innovative','Innovative business'],['disruptive','Market disruption'],['breakthrough','Breakthrough innovation'],['new_category','Entirely new idea']]);
  assert.deepEqual([...diversity.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].map(match=>[match[1],match[2]]),[['concentrated','Concentrated'],['focused','Moderately concentrated'],['balanced','Balanced'],['broad','Broad'],['wide','Very broad']]);
  assert.match(innovation,/value="disruptive" selected/);assert.match(diversity,/value="wide" selected/);
  assert.match(html,/whether the requested ideas stay close to one another/);
});

test('the checkbox multiselect lists22 available roles, saves only checked roles and rejects an empty panel',async()=>{
  const {generateStage}=await import('../server/engine.mjs');
  const stored={},app=fixture({stored});app.run('newBusiness()');const picker=app.run('reviewAgentPicker()');
  assert.equal([...picker.matchAll(/type="checkbox" name="agentIds"/g)].length,22);assert.equal([...picker.matchAll(/ checked/g)].length,22);
  assert.match(picker,/22 of 22 selected/);assert.match(picker,/Select all/);assert.match(picker,/Clear selection/);assert.doesNotMatch(picker,/value="robotics"|value="government"/);
  const base={...app.json('state.params'),name:'My warehouse idea',advantages:'Delivery team',planCount:7};
  for(const agentIds of [[],['outside'],['finance','finance']]){app.fill({...base,agentIds});assert.equal(app.run('readForm()'),null);}
  app.fill({...base,agentIds:['legal','finance']});app.run('commitForm(true)');assert.deepEqual(app.json('state.params.agentIds'),['finance','legal']);
  assert.equal(app.run('configuredAgentCount()'),2);assert.equal(app.run('configuredAssessments()'),14);assert.equal(app.run('stageAgentCount(1)'),2);
  const after=app.run('reviewAgentPicker()');assert.equal([...after.matchAll(/ checked/g)].length,2);assert.match(after,/2 of 22 selected/);
  const id=app.run('state.id'),reopened=fixture({stored});reopened.run(`selectBusiness(${JSON.stringify(id)})`);assert.deepEqual(reopened.json('state.params.agentIds'),['finance','legal']);assert.match(reopened.run('window.BusinessViews.detail(state)'),/Financial analyst, Legal expert/);
  const record=app.json('state');let selected=generateStage(record,1);
  for(let stage=1;stage<=4;stage++){
    if(stage>1)selected=generateStage(record,stage);record.results??={};record.results[stage]=selected;
    for(const idea of selected.ideas){assert.deepEqual(selected.evaluations[idea.id].map(rating=>rating.id),['finance','legal']);const field=['score','gtmScore','marketingAgentScore','salesScore'][stage-1];assert.equal(idea[field],Math.round(selected.evaluations[idea.id].reduce((sum,rating)=>sum+rating.score,0)/2*10)/10);}
  }
  const browserIdea=app.json('allIdeas()[0]'),serverIdea=generateStage(app.json('state'),1).ideas.find(idea=>idea.id===browserIdea.id);assert.equal(browserIdea.score,serverIdea.score);
  app.run('state.phases[0].status="complete"');assert.deepEqual(app.json(`evaluationPayload(1,${browserIdea.id}).ratings.map(rating=>rating.id)`),['finance','legal']);
});

test('changing the selected review panel uses the existing reset confirmation; order alone is not a change',()=>{
  const app=fixture(),record=project(app,{agentIds:['finance','legal']});record.phases[0].status='complete';app.set(record);
  assert.equal(app.run(`sameParams(state.params,{...state.params,agentIds:['legal','finance']})`),true);
  app.fill({...app.json('state.params'),agentIds:['finance']});app.run('commitForm(false)');assert.match(app.run('window.dialog'),/Restart the evaluation/);assert.equal(app.run('state.phases[0].status'),'complete');
  app.node('#confirm-reset').onclick();assert.deepEqual(app.json('state.params.agentIds'),['finance']);assert.ok(app.json('state.phases').every(phase=>phase.status==='idle'));
});

test('plan count is saved, validates whole numbers and preserves a single founder idea',async()=>{
  const {generateStage}=await import('../server/engine.mjs');
  const stored={},app=fixture({stored});app.run('newBusiness()');assert.equal(app.run('state.params.planCount'),10);
  assert.match(app.run('setup()'),/name="planCount" type="number"[^>]*min="1" max="10" step="1"/);
  const base={...app.json('state.params'),name:'My exoskeleton idea',advantages:'Engineering team',notes:'Wearable support for warehouse workers.'};
  for(const planCount of ['0','11','101','1.5','']){app.fill({...base,planCount});assert.equal(app.run('readForm()'),null);}
  app.fill({...base,planCount:'1'});app.run('commitForm(true)');assert.equal(app.run('state.params.planCount'),1);
  assert.equal(app.run('allIdeas()[0].name'),'My exoskeleton idea');const id=app.run('state.id'),reopened=fixture({stored});reopened.run(`selectBusiness(${JSON.stringify(id)})`);assert.equal(reopened.run('state.params.planCount'),1);
  assert.match(reopened.run('window.BusinessViews.detail(state)'),/Number of business plans/);
  for(const count of [1,2,3,7,13,100]){
    app.set(project(app,{name:'My own business idea',planCount:count,forgePolicyVersion:undefined}));const record=app.json('state');let input=count;
    for(let stage=1;stage<=4;stage++){
      const output=generateStage(record,stage);assert.equal(output.ideas.length,input);
      const kept=stage===4?input:Math.max(1,Math.ceil(input/2));assert.equal(output.selectedIds.length,kept);
      assert.equal(app.run(`rankedIdeas(${stage},true).length`),input);assert.equal(app.run(`rankedIdeas(${stage}).length`),kept);
      assert.deepEqual(output.ideas,app.json(`rankedIdeas(${stage},true)`));input=kept;
    }
  }
});

test('real research notices and stage counts use the project count rather than server defaults',()=>{
  const app=fixture({server:true});app.set(project(app,{planCount:1}));
  app.run('serverCapabilities={pmf:{provider:"gemini",ready:true,agentCount:22,assessments:2200,plans:100,documentVersion:1}};state.phases[0]={status:"idle",live:true,provider:"gemini"};');
  assert.match(app.run('pmfSetupNotice()'),/writes 1 detailed analysis/);assert.equal(app.run('configuredAssessments()'),22);
  assert.match(app.run('phaseView()'),/From evidence to 1 detailed business analysis/);
  assert.match(app.run('taskMarkup(0)'),/Business plans written<\/span><strong>0 \/ 1/);
  app.run('state.params.planCount=7');assert.match(app.run('stepper()'),/7 → 5 ideas/);assert.match(app.run('stepper()'),/5 → 3 ideas/);assert.match(app.run('stepper()'),/3 → 2 ideas/);
});

test('form save and browser reopen preserve the new settings and show their labels in details',()=>{
  const stored={},app=fixture({stored});app.run('newBusiness()');
  app.fill({...app.json('state.params'),name:'Circular textiles',industry:'  Textile repair  ',advantages:'Local specialists',region:'Northern Europe',innovationLevel:'innovative',ideaDiversity:'broad'});
  app.run('commitForm(true)');const id=app.run('state.id');
  assert.equal(app.run('state.params.industry'),'Textile repair');assert.equal(app.run('state.params.innovationLevel'),'innovative');assert.equal(app.run('state.params.ideaDiversity'),'broad');
  const reopened=fixture({stored});reopened.run(`selectBusiness(${JSON.stringify(id)})`);
  assert.equal(reopened.run('state.params.region'),'Northern Europe');assert.equal(reopened.run('state.params.innovationLevel'),'innovative');assert.equal(reopened.run('state.params.ideaDiversity'),'broad');
  const detail=reopened.run('window.BusinessViews.detail(state)');assert.match(detail,/Innovative business/);assert.match(detail,/>Broad<\/dd>/);assert.match(detail,/Textile repair/);
});

test('default-only normalization preserves old results and meaningful changes clear them after confirmation',()=>{
  const app=fixture(),record=project(app);record.created=true;record.phases[0].status='complete';record.results={1:{provider:'simulation',agentCount:24,ideas:[{id:1,name:'Stored old result'}],selectedIds:[1]}};
  delete record.params.innovationLevel;delete record.params.ideaDiversity;app.set(record);
  assert.equal(app.run(`sameParams(${JSON.stringify(record.params)},state.params)`),true);
  app.fill(app.json('state.params'));app.run('commitForm(false)');
  assert.equal(app.run('state.phases[0].status'),'complete');assert.equal(app.run('state.results[1].ideas[0].name'),'Stored old result');assert.equal(app.run('window.dialog'),undefined);
  app.fill({...app.json('state.params'),innovationLevel:'new_category',ideaDiversity:'concentrated'});app.run('commitForm(false)');
  assert.match(app.run('window.dialog'),/Restart the evaluation/);assert.equal(app.run('state.phases[0].status'),'complete');
  app.node('#confirm-reset').onclick();assert.equal(app.run('state.params.innovationLevel'),'new_category');
  assert.ok(app.json('state.phases').every(phase=>phase.status==='idle'));assert.deepEqual(app.json('state.results'),{});
});

test('required industry length and choice allowlists reject invalid form values',()=>{
  const app=fixture();app.set(project(app));const base=app.json('state.params');
  for(const change of [{industry:'  '},{industry:'x'.repeat(121)},{innovationLevel:'unrecognized'},{ideaDiversity:'outside_the_industry'}]){
    app.fill({...base,...change});assert.equal(app.run('readForm()'),null);
  }
  app.fill({...base,industry:'A'.repeat(120),innovationLevel:'incremental',ideaDiversity:'focused'});assert.equal(app.run('readForm().industry.length'),120);
});

test('server saves include the chosen controls and preserve the entered market',async()=>{
  let saved;
  const app=fixture({server:true,fetchHandler:async(_url,options)=>{const body=JSON.parse(options.body);saved={...body.record,revision:8};return {ok:true,status:200,json:async()=>({business:saved})};}});
  const record=project(app,{region:'Canada'});record.revision=7;app.set(record);
  app.fill({...app.json('state.params'),innovationLevel:'breakthrough',ideaDiversity:'wide'});
  await app.run('applyParams(readForm(),true,false)');
  assert.equal(app.calls[0].url,'/api/businesses/custom-project');assert.equal(app.calls[0].body.expectedRevision,7);
  assert.equal(app.calls[0].body.record.params.innovationLevel,'breakthrough');assert.equal(app.calls[0].body.record.params.ideaDiversity,'wide');
  assert.equal(app.run('state.params.region'),'Canada');assert.equal(app.run('state.params.innovationLevel'),'breakthrough');
});

test('custom industries stay neutral and the full choice range keeps100 distinct simulated ideas',()=>{
  const app=fixture();app.set(project(app,{industry:'Textile repair <script>',forgePolicyVersion:undefined,innovationLevel:'breakthrough',ideaDiversity:'wide'}));
  assert.equal(app.run('ideaContext().kind'),'custom');assert.equal(app.run('businessKind("ROBOTICS AND AUTOMATION")'),'robot');assert.equal(app.run('businessKind("DROPShipping")'),'dropshipping');assert.equal(app.run('businessKind("AFFILIATE Marketing")'),'affiliate');
  for(const innovationLevel of app.json('INNOVATION_LEVELS.map(option=>option[0])'))for(const ideaDiversity of app.json('IDEA_DIVERSITIES.map(option=>option[0])')){
    const names=app.run(`Array.from({length:100},(_,index)=>simulationProposal(ideaContext(),index,{innovationLevel:${JSON.stringify(innovationLevel)},ideaDiversity:${JSON.stringify(ideaDiversity)}}).name)`);
    assert.equal(new Set(names).size,100,innovationLevel+'/'+ideaDiversity);
  }
  const ideas=app.json('allIdeas()');assert.ok(ideas.every(idea=>idea.name.startsWith('Advanced concept for ')));assert.match(ideas[0].ideaScope,/chosen industry value chain/);
  assert.doesNotMatch(JSON.stringify(ideas),/Cobot|Robotic welding|AMR warehouse/);
  app.run('state.created=true;state.phases[0].status="complete";demoShowIdea(1,1)');assert.doesNotMatch(app.run('window.dialog'),/robotic pilot|modular robotic solution|<script>/);
  const detail=app.run('window.BusinessViews.detail(state)');assert.match(detail,/Textile repair &lt;script&gt;/);assert.doesNotMatch(detail,/Modular robotic cells/);
  const evaluation=app.run('window.AgentEvaluations.render(evaluationPayload(1,1))');assert.doesNotMatch(evaluation,/a robotic pilot, integration and service/);
});

test('simulation defaults preserve old scores and custom proposals match the server',async()=>{
  const {generateStage}=await import('../server/engine.mjs');
  const app=fixture();const record=project(app,{industry:'Robotics and automation',innovationLevel:'standard',ideaDiversity:'balanced'});app.set(record);
  const withDefaults=app.json('allIdeas()');app.run('delete state.params.innovationLevel;delete state.params.ideaDiversity');
  assert.deepEqual(app.json('allIdeas()'),withDefaults);
  for(const params of [{industry:'Robotics and automation',innovationLevel:'standard',ideaDiversity:'balanced'},{industry:'Textile repair',innovationLevel:'innovative',ideaDiversity:'concentrated'},{industry:'Textile repair',innovationLevel:'new_category',ideaDiversity:'wide'}]){
    app.set(project(app,params));const state=app.json('state'),output=generateStage(state,1);
    assert.deepEqual(output.ideas,app.json('rankedIdeas(1,true)'));
    const first=output.ideas[0];assert.deepEqual(output.evaluations[first.id].map(rating=>rating.score),app.json(`window.AgentEvaluations.scores(simulationParams(state.params),${first.id},1).map(rating=>rating.score)`));
  }
});
