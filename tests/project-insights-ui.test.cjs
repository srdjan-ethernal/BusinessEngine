const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function fixture(){
  const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{isConnected:true,innerHTML:'',textContent:'',querySelector:node,querySelectorAll:()=>[],close(){this.closed=true;}});return nodes.get(s);};
  const context=vm.createContext({window:{},document:{querySelector:node,querySelectorAll:()=>[]},Intl,Date,console,setInterval:()=>0,clearInterval(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../project-insights.js'),'utf8'),context);
  return {ui:context.window.ProjectInsights,node};
}
const record=()=>({id:'project / one',created:true,params:{name:'Pilot'},phases:Array.from({length:4},()=>({status:'idle'})),results:{}});

test('next action distinguishes brief, running, paused, review, Sales and archive without offering external actions',()=>{
  const {ui}=fixture(),r=record();r.created=false;assert.equal(ui.nextAction(r).stage,0);
  r.created=true;r.phases[0].status='running';assert.match(ui.nextAction(r).title,/in progress/);assert.equal(ui.nextAction(r).href,'#project/project%20%2F%20one/1');
  r.phases[0]={status:'paused',error:'Provider temporarily unavailable'};assert.equal(ui.nextAction(r).text,r.phases[0].error);
  r.phases[0].status=r.phases[1].status='complete';r.phases[2]={status:'paused',prepared:true};r.results[3]={marketingPrepared:true};assert.match(ui.nextAction(r).title,/Review and measure/);
  r.results[3].marketingValidated=true;r.phases[2].status='complete';assert.equal(ui.nextAction(r).stage,4);
  r.phases[3].status='paused';r.results[4]={provider:'sales',salesWorkspaceId:'workspace-one'};assert.match(ui.nextAction(r).title,/Sales pipeline/);assert.equal(ui.nextAction(r).href,'#sales/project%20%2F%20one');
  r.phases[3].status='complete';r.results[4]={provider:'sales'};assert.equal(ui.nextAction(r).href,'#sales/project%20%2F%20one');
  r.archivedAt=123;assert.match(ui.nextAction(r).title,/Archived/);assert.match(ui.nextAction(r).href,/^#results\//);assert.doesNotMatch(ui.summary(r),/Resume real research|Publish|Send email/);
});

test('evidence labels preserve simulation, mixed data and owner-entered outcomes and escape model content',()=>{
  const {ui}=fixture(),r=record();assert.match(ui.summary(r,{demo:true}),/Simulated example/);r.results[1]={provider:'simulation'};assert.equal(ui.evidence(r).label,'Simulated example');
  r.results[2]={provider:'gemini'};assert.equal(ui.evidence(r).label,'Mixed research and simulation');
  delete r.results[1];r.results[4]={provider:'sales'};assert.match(ui.evidence(r).label,/Owner-recorded/);
  r.phases[0]={status:'paused',error:'<img src=x onerror=alert(1)>'};assert.doesNotMatch(ui.summary(r),/<img/);
  const preview=ui.renderSaved({title:'<script>bad()</script>',source:'javascript:alert(1)'});assert.match(preview,/&lt;script&gt;/);assert.doesNotMatch(preview,/<script|href=/);
});

test('activity uses saved records and a cautious inactivity warning with separate retry timing',()=>{
  const {ui}=fixture(),r=record();r.phases[0]={status:'running',autoResume:{enabled:true,nextAttemptAt:Date.now()+1200000}};
  const html=ui.activityMarkup(r,[{stage:1,lastActivityAt:Date.now()-700000,recordedTask:'Market research',lastCheckpoint:{label:'Research area 1',savedAt:Date.now()-700000}}]);
  assert.match(html,/Last accepted checkpoint/);assert.match(html,/may still be running/);assert.match(html,/every 20 minutes/);assert.doesNotMatch(html,/100%|API key|raw response/);
});

test('a pilot dialog survives background panel rerenders and preserves its idempotency ID on retry',async()=>{
  const {ui,node}=fixture(),root=node('root'),r=record();let callbacks=[],sent=[],fail=true,active=true;
  const elements={kind:{value:'useful_result'},usage:{value:'internal_pilot'},stage:{value:'1'},minutes:{value:'0'},note:{value:'Useful finding'}};
  const form=node('#pilot-observation');form.elements=elements;
  const server={async projectInsights(){return {activity:[],pilot:{source:'ai-research',manualHelpMinutes:0,manualInterventions:0,decisions:0,completedExperiments:0}};},async recordPilotObservation(id,body){sent.push(body);if(fail)throw Error('Temporary failure');return {pilot:{}};}};
  const controller=ui.mount({root,record:r,enabled:true,server,isCurrent:()=>active,openStep(){},showDialog(){},download(){},toast:message=>callbacks.push(message)});
  node('[data-pilot-record]').onclick();controller.close();root.isConnected=false;
  await form.onsubmit({preventDefault(){}});assert.equal(form.querySelector('#pilot-error').textContent,'Temporary failure');
  fail=false;await form.onsubmit({preventDefault(){}});assert.equal(sent.length,2);assert.equal(sent[0].id,sent[1].id);assert.equal(sent[0].usage,'internal_pilot');assert.equal(node('#detail-dialog').closed,true);assert.ok(callbacks.includes('Pilot observation saved.'));
  // A response for another project must not replace its dialog.
  active=false;node('#detail-dialog').closed=false;await form.onsubmit({preventDefault(){}});assert.equal(node('#detail-dialog').closed,false);assert.equal(sent.length,2);
});

test('browser demo disables server-only checkpoint and measurement controls',()=>{
  const {ui,node}=fixture();let requests=0;
  const disabled=['[data-saved-work]','[data-pilot-record]','[data-pilot-export]'].map(node),root=node('root');root.querySelectorAll=selector=>selector.includes('[data-saved-work]')?disabled:[];
  const controller=ui.mount({root,record:record(),enabled:false,server:{projectInsights(){requests++;}},openStep(){},showDialog(){},download(){},toast(){}});
  assert.equal(requests,0);assert.ok(disabled.every(b=>b.disabled));assert.match(node('[data-insight-status]').textContent,/demo remains a simulation/);controller.close();
});

test('saved-work browser opens from the overview and does not reopen a dialog closed during its read',async()=>{
  const {ui,node}=fixture(),root=node('root');let resolveRead,reads=0,html='',active=true;
  const server={async projectInsights(){return {activity:[],pilot:{}};},savedWork(){reads++;return new Promise(resolve=>resolveRead=resolve);}};
  const controller=ui.mount({root,record:record(),server,enabled:true,isCurrent:()=>active,openStep(){},showDialog:value=>{html=value;node('#detail-dialog').open=true;},download(){},toast(){}});
  const reading=node('[data-saved-work]').onclick();assert.match(html,/Loading saved work/);assert.equal(reads,1);
  resolveRead({items:[],total:0,nextOffset:null});await reading;assert.match(html,/No accepted research checkpoints/);
  const pending=node('[data-saved-work]').onclick();node('#detail-dialog').open=false;resolveRead({items:[],total:0,nextOffset:null});await pending;assert.match(html,/Loading saved work/);assert.equal(node('#detail-dialog').open,false);
  active=false;await node('[data-saved-work]').onclick();assert.equal(reads,2);controller.close();
});
