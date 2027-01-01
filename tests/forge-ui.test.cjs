const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const tick=()=>new Promise(r=>setImmediate(r));
function ui(){const nodes=new Map(),actions=[],node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',isConnected:true,querySelector:node,querySelectorAll:sel=>sel==='[data-forge-action]'?actions:[],addEventListener(event,fn){this['on'+event]=fn;},close(){}});return nodes.get(s);};const c=vm.createContext({window:{},document:{querySelector:()=>null},Date,Intl,crypto:require('node:crypto').webcrypto,structuredClone});vm.runInContext(fs.readFileSync(path.join(__dirname,'../forge-workspace.js'),'utf8'),c);return {ui:c.window.ForgeWorkspace,node,actions,context:c};}
async function data(){const {forgeBlueprint}=await import('./fixtures/forge.mjs');return {project:{id:'p',name:'<img src=x onerror=alert(1)>',adopted:true,archived:false},revision:1,blueprint:{id:'b',version:1,savedAt:1,data:{candidateId:null,...forgeBlueprint()}},modelReady:true,notice:'No automatic payment or transfer.',candidates:[],partners:[],pilots:[],salesReady:false};}
function create(f,server,extra={}){return f.ui.create({root:f.node('root'),server,getBusiness:()=>({id:'p',revision:1,params:{name:'Original',startStep:5,businessPlanId:'private-old-plan',gtmDocumentId:'private-old-gtm'}}),isCurrent:()=>true,enabled:true,showDialog(){},download(){},toast(){},...extra});}
test('operating-model view displays all seven rules, escapes submitted text and distinguishes actual evidence from plans',async()=>{
 const f=ui(),d=await data();create(f,{forge:async()=>d}).open();await tick();const html=f.node('root').innerHTML;assert.match(html,/B2B only/);assert.match(html,/Three annual subscription tiers/);assert.match(html,/50% gross pilot/);assert.match(html,/paid-pilot entry enabled/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img src=x/);assert.match(html,/base model; RAG does not imply ownership/);
});

test('pilot deep links show the exact owned pilot before the long registry and keep it rendered once',async()=>{
 const f=ui(),d=await data(),v=d.blueprint.data.venture,pilot=(id,company)=>({id,status:'refund_due',data:{buyerCompany:company,buyerName:'Synthetic buyer',buyerEmail:'buyer@example.test',grossCents:100001,assessmentDeadline:'2026-12-05',scope:'Synthetic frozen scope',criteria:v.paidPilot.criteria,annualTiers:v.annualTiers,agreementReference:'Synthetic agreement'},commission:{eligible:false,paid:false}});
 d.pilots=[pilot('first','Synthetic first company'),pilot('selected','<img src=x onerror=bad>')];
 create(f,{forge:async()=>d},{initialPilot:'selected'}).open();await tick();const html=f.node('root').innerHTML;
 assert.match(html,/aria-label="Selected paid pilot"/);assert.ok(html.indexOf('data-forge-pilot="selected"')<html.indexOf('data-forge-editor'));assert.equal(html.split('data-forge-pilot="selected"').length-1,1);assert.match(html,/data-forge-pilot="first"/);assert.match(html,/data-forge-action="refund" data-pilot="selected"/);assert.match(html,/&lt;img src=x/);assert.doesNotMatch(html,/<img src=x/);
});

test('an unavailable pilot link stays inside the owned project and makes no additional record request',async()=>{
 const f=ui(),d=await data(),paths=[];create(f,{forge:async(id,path)=>{paths.push([id,path]);return d;}},{initialPilot:'foreign-pilot'}).open();await tick();assert.match(f.node('root').innerHTML,/not available in the current project/);assert.match(f.node('root').innerHTML,/href="#forge\/p"/);assert.deepEqual(paths,[['p','']]);
});
test('public demo makes no company request and a closed route ignores a late operating-model response',async()=>{
 const f=ui();let calls=0;create(f,{forge:async()=>{calls++;return data();}},{enabled:false}).open();assert.equal(calls,0);assert.match(f.node('root').innerHTML,/Public demo/);
 let resolve;const c=create(f,{forge:()=>new Promise(r=>resolve=r)});c.open();const before=f.node('root').innerHTML;c.close();resolve(await data());await tick();assert.equal(f.node('root').innerHTML,before);
});
test('legacy adoption creates a separate project without copying uploads or changing the original record',async()=>{
 const f=ui(),d=await data();d.project.adopted=false;const adopt={dataset:{forgeAction:'adopt',pilot:''}};f.actions.push(adopt);let saved,newId;const original={id:'p',revision:5,created:true,params:{name:'Original venture',startStep:5,businessPlanId:'old-plan',gtmDocumentId:'old-gtm',website:'https://original.example'}};
 create(f,{forge:async()=>d,save:async record=>{saved=record;}},{getBusiness:()=>original,onCreated:async id=>{newId=id;}}).open();await tick();await adopt.onclick();assert.notEqual(saved.id,'p');assert.equal(newId,saved.id);assert.equal(saved.params.forgePolicyVersion,1);assert.equal(saved.params.startStep,2);assert.equal(saved.params.businessPlanId,'');assert.equal(saved.params.gtmDocumentId,'');assert.equal(original.params.businessPlanId,'old-plan');assert.equal(original.params.startStep,5);assert.equal(original.revision,5);
});

test('public pilot walkthrough persists synthetic steps, isolates refund eligibility and never calls the company API',async()=>{
 const f=ui(),{forgeBlueprint}=await import('./fixtures/forge.mjs');f.context.window.ForgeDemo={venture:()=>forgeBlueprint('planned').venture};const business={id:'p',params:{name:'Synthetic B2B demo'},meta:{}};let calls=0,saves=0;const options={enabled:false,getBusiness:()=>business,onDemoChange:next=>{business.meta.forgeDemo=next;saves++;}};
 const controller=create(f,{forge:async()=>{calls++;throw Error('Unexpected company API');}},options);controller.open();for(let i=0;i<7;i++)f.node('[data-forge-demo-next]').onclick();assert.equal(business.meta.forgeDemo.step,7);assert.match(f.node('root').innerHTML,/Annual offer prepared/);assert.match(f.node('root').innerHTML,/500.01/);assert.equal(calls,0);
 f.node('[data-forge-demo-reset]').onclick();for(let i=0;i<3;i++)f.node('[data-forge-demo-next]').onclick();f.node('[data-forge-demo-refund]').onclick();assert.equal(business.meta.forgeDemo.refund,true);assert.match(f.node('root').innerHTML,/Annual conversion blocked/);assert.match(f.node('root').innerHTML,/Referral: €0/);const prior=saves;controller.close();f.node('[data-forge-demo-next]').onclick();assert.equal(saves,prior);create(f,{forge:async()=>{calls++;}},options).open();assert.match(f.node('root').innerHTML,/Refund scenario/);assert.equal(calls,0);
});
