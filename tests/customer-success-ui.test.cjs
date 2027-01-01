const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const names=['planOn','planNotes','reviewedOn','health','outcome','evidence','nextAction','nextReviewOn','pauseReason','reviewed','compared'];
const sample=()=>({revision:9,today:'2026-12-06',pilot:{buyerCompany:'Synthetic customer'},annualOffer:{available:true,workspaceRevision:5},saved:null,canEdit:true,financialNeedsReview:false,notice:'Internal owner-recorded observations.'});
const review=()=>({reviewedOn:'2026-12-06',health:'at_risk',outcome:'Synthetic observed customer result.',evidence:'Synthetic held-out measurement evidence.',nextAction:'Review the customer data quality issue.',nextReviewOn:'2026-12-10',recordedAt:100,actorId:'Owner'});
function fixture(){
 const controls=Object.fromEntries(names.map(k=>[k,{value:'',checked:false}])),nodes=new Map();
 const node=s=>{const m=/^\[name="(.+)"\]$/.exec(s);if(m)return controls[m[1]];if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',disabled:false,isConnected:true,querySelector:node,querySelectorAll:selector=>selector==='[data-success-entry]'?names.filter(n=>!['reviewed','compared'].includes(n)).map(k=>controls[k]):selector==='[data-success-controls]'?[node('plan-fieldset'),node('review-fieldset'),node('pause-fieldset')]:[],addEventListener(e,fn){this['on'+e]=fn;}});return nodes.get(s);};
 const context=vm.createContext({window:{},Date,crypto:require('node:crypto').webcrypto});vm.runInContext(fs.readFileSync(path.join(__dirname,'../customer-success.js'),'utf8'),context);return {ui:context.window.ForgeCustomerSuccess,node,controls};
}
const create=(f,server,extra={})=>f.ui.create({root:f.node('root'),server,businessId:'project',pilotId:'pilot',current:()=>true,...extra});
const submit=(f,selector)=>f.node(selector).onsubmit({preventDefault(){}});
const fillReview=f=>{for(const [k,v] of Object.entries(review()))if(f.controls[k])f.controls[k].value=v;f.controls.reviewed.checked=true;};

test('success view escapes customer evidence and actor content, shows financial issues and never invents health',()=>{
 const f=fixture(),s=sample();let html=f.ui.render(s,{planOn:'',planNotes:'',reviewedOn:'',health:'',outcome:'',evidence:'',nextAction:'',nextReviewOn:'',pauseReason:''});assert.match(html,/No customer review has been recorded/);assert.match(html,/Choose an observed status/);
 s.pilot.buyerCompany='<img src=x>';s.financialNeedsReview=true;s.saved={paused:true,pauseReason:'<script>reason</script>',lastReview:{...review(),outcome:'<svg onload=bad>',actorId:'<img src=x>'},reviewCount:1};html=f.ui.render(s,{}, {rebase:true});assert.match(html,/&lt;img/);assert.match(html,/&lt;script/);assert.match(html,/&lt;svg/);assert.match(html,/still record actual customer observations/);assert.match(html,/latest saved review/);assert.doesNotMatch(html,/<script>|<img|<svg/);
});

test('typing sends no request and failed review retries preserve content and stable identity',async()=>{
 const f=fixture(),calls=[];let fail=true;const c=create(f,{forge:async(id,p,body)=>{calls.push({p,body});if(body&&fail){fail=false;throw Error('Temporary save failure');}return sample();}});await c.open();f.controls.evidence.value='My retained measurement evidence.';f.controls.evidence.oninput();assert.equal(calls.length,1);fillReview(f);await submit(f,'[data-success-review]');assert.equal(f.controls.evidence.value,review().evidence);assert.match(f.node('[data-success-status]').textContent,/entries are preserved/);await submit(f,'[data-success-review]');const writes=calls.filter(c=>c.body);assert.equal(writes[0].body.requestId,writes[1].body.requestId);assert.equal(writes[0].body.expectedSalesRevision,5);assert.equal(writes[0].body.reviewed,true);c.close();
});

test('refresh after conflict retains entries and requires comparing latest review before saving',async()=>{
 const f=fixture();let reads=0,writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}const s=sample();if(reads++){s.revision=10;s.saved={reviewCount:1,lastReview:{...review(),outcome:'Another reviewer recorded this outcome.'},nextReviewOn:'2026-12-12'};}return s;}});await c.open();f.controls.planNotes.value='My retained customer review agenda.';await f.node('[data-success-refresh]').onclick();assert.equal(f.controls.planNotes.value,'My retained customer review agenda.');assert.match(f.node('root').innerHTML,/Another reviewer recorded/);await submit(f,'[data-success-plan]');assert.equal(writes,0);f.controls.compared.checked=true;await submit(f,'[data-success-plan]');assert.equal(writes,1);c.close();
});

test('review needs explicit evidence review and editing clears the review checkbox',async()=>{
 const f=fixture(),writes=[];const c=create(f,{forge:async(id,p,b)=>{if(b)writes.push(b);return sample();}});await c.open();fillReview(f);f.controls.outcome.oninput();assert.equal(f.controls.reviewed.checked,false);await submit(f,'[data-success-review]');assert.equal(writes.length,0);f.controls.reviewed.checked=true;f.node('[data-success-reviewed]').onchange();assert.equal(f.node('[data-success-record]').disabled,false);await submit(f,'[data-success-review]');assert.equal(writes.length,1);c.close();
});

test('pause submits only the reason and a committed change with failed refresh blocks further writes',async()=>{
 const f=fixture();let reads=0,writes=0,payload;const c=create(f,{forge:async(id,p,b)=>{if(b){payload=b;writes++;return {};}if(reads++)throw Error('Read unavailable');return sample();}});await c.open();f.controls.pauseReason.value='Synthetic buyer requested a pause.';await submit(f,'[data-success-pause]');assert.equal(payload.reason,'Synthetic buyer requested a pause.');assert.equal(payload.health,undefined);assert.match(f.node('[data-success-status]').textContent,/change was saved/);assert.equal(f.node('[data-success-schedule]').disabled,true);await submit(f,'[data-success-plan]');assert.equal(writes,1);c.close();
});

test('saving a review plan preserves unfinished observation entries in the separate review form',async()=>{
 const f=fixture();const c=create(f,{forge:async()=>sample()});await c.open();fillReview(f);f.controls.planOn.value='2026-12-10';f.controls.planNotes.value='Synthetic plan saved while preparing review evidence.';await submit(f,'[data-success-plan]');assert.equal(f.controls.outcome.value,review().outcome);assert.equal(f.controls.evidence.value,review().evidence);assert.equal(f.controls.health.value,'at_risk');assert.equal(f.controls.reviewed.checked,false);c.close();
});

test('read-only and closed views cannot save or receive late read results',async()=>{
 const f=fixture();let writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b)writes++;return {...sample(),canEdit:false};}});await c.open();assert.equal(f.node('[data-success-record]').disabled,true);await submit(f,'[data-success-plan]');assert.equal(writes,0);c.close();
 let resolve;const g=fixture(),other=create(g,{forge:()=>new Promise(r=>resolve=r)}),loading=other.open(),before=g.node('root').innerHTML;other.close();resolve(sample());await loading;assert.equal(g.node('root').innerHTML,before);
});
