const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const tick=()=>new Promise(r=>setImmediate(r));
const ids=['scope','access','data_rights','evaluation','handover'];
function sample(){return {revision:7,today:'2026-12-06',pilot:{buyerCompany:'Synthetic buyer'},annualOffer:{available:true,reference:'ANNUAL-1',state:'accepted_paid',workspaceRevision:4},items:ids.map(id=>({id,title:id,status:'done',dueOn:'',evidence:'Synthetic completed evidence.'})),completedCount:5,blockedCount:0,financialReady:true,canEdit:true,canReopen:false,canHandover:true,handover:null,notice:'Owner-recorded internal onboarding.'};}
function fixture(){
 const controls=Object.fromEntries(['reviewed','compared','handedOverOn',...ids.flatMap((_,i)=>['status-'+i,'due-'+i,'evidence-'+i])].map(k=>[k,{value:'',checked:false}])),nodes=new Map();
 const node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',value:'',disabled:false,isConnected:true,elements:controls,querySelector:node,querySelectorAll:selector=>selector==='[data-onboarding-entry]'?ids.flatMap((_,i)=>['status-'+i,'due-'+i,'evidence-'+i].map(k=>controls[k])):selector==='[data-onboarding-review]'?[controls.reviewed,controls.handedOverOn,controls.compared]:[],addEventListener(e,fn){this['on'+e]=fn;}});return nodes.get(s);};
 const context=vm.createContext({window:{},crypto:require('node:crypto').webcrypto});vm.runInContext(fs.readFileSync(path.join(__dirname,'../annual-onboarding.js'),'utf8'),context);return {api:context.window.ForgeAnnualOnboarding,node,controls};
}
const create=(f,server,extra={})=>f.api.create({root:f.node('root'),server,businessId:'p1',pilotId:'pilot',current:()=>true,...extra});
const submit=f=>f.node('[data-onboarding-form]').onsubmit({preventDefault(){}});

test('onboarding renders escaped evidence, financial blockers, historical handover and comparison content',()=>{
 const f=fixture(),s=sample();s.pilot.buyerCompany='<img src=x>';s.items[0].evidence='<script>secret</script>';s.financialReady=false;s.handoverNeedsReview=true;s.handover={handedOverOn:'2026-12-06',actorId:'<svg onload=bad>'};s.canReopen=true;
 const html=f.api.render(s,s.items,{rebase:true});assert.match(html,/&lt;img/);assert.match(html,/&lt;script/);assert.match(html,/&lt;svg/);assert.doesNotMatch(html,/<img|<script|<svg/);assert.match(html,/Annual financial records changed/);assert.match(html,/full recorded payment/);assert.match(html,/Reopen onboarding/);assert.match(html,/latest saved checklist/);
});

test('typing makes no request; failed saves preserve entries and retries use the same request identity',async()=>{
 const f=fixture(),calls=[];let fail=true;const c=create(f,{forge:async(id,p,body)=>{calls.push({p,body});if(body&&fail){fail=false;throw Error('Temporary save failure');}return sample();}});await c.open();f.controls['evidence-0'].value='My retained customer evidence.';f.controls['evidence-0'].oninput();assert.equal(calls.length,1);await submit(f);assert.equal(f.controls['evidence-0'].value,'My retained customer evidence.');assert.match(f.node('[data-onboarding-status]').textContent,/entries are preserved/);await submit(f);const writes=calls.filter(c=>c.body);assert.equal(writes[0].body.requestId,writes[1].body.requestId);assert.equal(writes[0].body.expectedSalesRevision,4);c.close();
});

test('refresh preserves local edits and requires comparing newer saved checklist before saving',async()=>{
 const f=fixture();let reads=0,writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}const s=sample();if(reads++){s.revision=8;s.items[0].evidence='Another reviewer saved this evidence.';}return s;}});await c.open();f.controls['evidence-0'].value='My local work.';f.controls['evidence-0'].oninput();await f.node('[data-onboarding-refresh]').onclick();assert.equal(f.controls['evidence-0'].value,'My local work.');assert.match(f.node('root').innerHTML,/Another reviewer saved/);await submit(f);assert.equal(writes,0);f.controls.compared.checked=true;f.controls.compared.onchange();await submit(f);assert.equal(writes,1);c.close();
});

test('handover needs saved steps, a date and explicit review; edits invalidate the review',async()=>{
 const f=fixture(),calls=[];const c=create(f,{forge:async(id,p,b)=>{if(b)calls.push({p,b});return sample();}});await c.open();assert.equal(f.node('[data-onboarding-handover]').disabled,true);f.controls.handedOverOn.value='2026-12-06';f.controls.reviewed.checked=true;f.controls.reviewed.onchange();assert.equal(f.node('[data-onboarding-handover]').disabled,false);f.controls['evidence-0'].oninput();assert.equal(f.controls.reviewed.checked,false);await f.node('[data-onboarding-handover]').onclick();assert.equal(calls.length,0);await submit(f);f.controls.handedOverOn.value='2026-12-06';f.controls.reviewed.checked=true;f.controls.reviewed.onchange();await f.node('[data-onboarding-handover]').onclick();assert.equal(calls.at(-1).p,'pilots/pilot/onboarding-handover');assert.equal(calls.at(-1).b.reviewed,true);c.close();
});

test('reopening sends an explicit correction reason and saved-but-refresh-failed is reported honestly',async()=>{
 const f=fixture();let reads=0,saved=0,payload;const c=create(f,{forge:async(id,p,b)=>{if(b){payload=b;return {};}if(reads++)throw Error('Read unavailable');const s=sample();s.canEdit=false;s.canReopen=true;s.handover={handedOverOn:'2026-12-06',actorId:'Owner'};return s;}},{onSaved:()=>saved++});await c.open();f.node('[data-onboarding-reason]').value='Correct the recorded handover evidence.';await f.node('[data-onboarding-reopen]').onclick();assert.equal(saved,1);assert.equal(payload.reason,'Correct the recorded handover evidence.');assert.match(f.node('[data-onboarding-status]').textContent,/change was saved, but the refreshed context is unavailable/);c.close();
});

test('closed onboarding editors ignore late reads and do not replace another view',async()=>{
 const f=fixture();let resolve;const c=create(f,{forge:()=>new Promise(r=>resolve=r)}),loading=c.open(),html=f.node('root').innerHTML;c.close();resolve(sample());await loading;await tick();assert.equal(f.node('root').innerHTML,html);
});
