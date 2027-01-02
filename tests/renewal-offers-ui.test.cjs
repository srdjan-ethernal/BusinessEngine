const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const sample=()=>({revision:9,pilot:{buyerCompany:'Synthetic buyer'},term:{version:2,startsOn:'2026-12-06',endsOn:'2027-12-05'},sourceAnnualOffer:{workspaceRevision:5},offers:[],totals:{acceptedCents:0,receivedCents:0,balanceCents:0},tiers:['starter','growth','enterprise'].map(id=>({id,name:id,annualPriceEur:3600,scope:'Synthetic frozen annual scope.',limits:'Synthetic annual service limit.'})),canCreate:true,blocker:'',notice:'Separate renewal drafts and Sales receipts.'});
function fixture(){
 const controls=Object.fromEntries(['tierId','startsOn','endsOn','reviewed','compared'].map(k=>[k,{value:'',checked:false}])),nodes=new Map();
 const node=s=>{const m=/^\[name="(.+)"\]$/.exec(s);if(m)return controls[m[1]];if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',disabled:false,isConnected:true,querySelector:node,querySelectorAll:sel=>sel==='[data-renewal-offer-entry]'?['tierId','startsOn','endsOn'].map(k=>controls[k]):sel==='[data-renewal-offer-review]'?[controls.reviewed,controls.compared]:[]});return nodes.get(s);};
 const ctx=vm.createContext({window:{},Intl,crypto:require('node:crypto').webcrypto});vm.runInContext(fs.readFileSync(path.join(__dirname,'../renewal-offers.js'),'utf8'),ctx);return {ui:ctx.window.ForgeRenewalOffers,node,controls};
}
const create=(f,server,extra={})=>f.ui.create({root:f.node('root'),server,businessId:'project',pilotId:'pilot',current:()=>true,...extra});
const submit=f=>f.node('[data-renewal-offer-form]').onsubmit({preventDefault(){}});
const fill=f=>{f.controls.tierId.value='growth';f.controls.startsOn.value='2027-12-06';f.controls.endsOn.value='2028-12-05';f.controls.reviewed.checked=true;};

test('renewal cards escape customer, tier and quote data, display real balances and link to the exact original Sales record',()=>{
 const f=fixture(),s=sample();s.pilot.buyerCompany='<img src=x>';s.tiers[1].scope='<script>scope</script>';s.offers=[{startsOn:'2027-12-06',endsOn:'2028-12-05',sourceTermVersion:2,sourceChanged:true,annualOffer:{available:true,state:'accepted_partial',reference:'<svg onload=bad>',tierName:'Growth',workspaceId:'original-w',quoteId:'renewal-q',current:false,totalCents:360000,receivedCents:100000,balanceCents:260000,priceMatchesFrozenTier:false,voidedReceiptCount:1}}];const html=f.ui.render(s,{tierId:'growth',startsOn:'',endsOn:''},'project');assert.match(html,/&lt;img/);assert.match(html,/&lt;script/);assert.match(html,/&lt;svg/);assert.doesNotMatch(html,/<img|<script>|<svg/);assert.match(html,/€2,600\.00/);assert.match(html,/#sales\/project\/receipts\/original-w\/renewal-q/);assert.match(html,/source agreement changed/);assert.match(html,/Historical Sales workspace/);assert.match(html,/not ARR/);
});

test('typing makes no request and failed creates retain entries and stable retry identity with both source revisions',async()=>{
 const f=fixture(),calls=[];let fail=true;const c=create(f,{forge:async(id,p,b)=>{calls.push({p,b});if(b&&fail){fail=false;throw Error('Temporary save failure');}return sample();}});await c.open();fill(f);f.controls.tierId.oninput();assert.equal(calls.length,1);assert.equal(f.controls.reviewed.checked,false);f.controls.reviewed.checked=true;await submit(f);assert.equal(f.controls.startsOn.value,'2027-12-06');assert.match(f.node('[data-renewal-offer-status]').textContent,/entries are preserved/);await submit(f);const writes=calls.filter(c=>c.b);assert.equal(writes[0].b.requestId,writes[1].b.requestId);assert.equal(writes[0].b.expectedSalesRevision,5);assert.equal(writes[0].b.expectedTermVersion,2);assert.equal(writes[0].b.reviewed,true);c.close();
});

test('context refresh preserves proposed dates and requires comparing a newly saved source period',async()=>{
 const f=fixture();let reads=0,writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}const s=sample();if(reads++){s.revision=10;s.term.version=3;}return s;}});await c.open();fill(f);await f.node('[data-renewal-offer-refresh]').onclick();assert.equal(f.controls.startsOn.value,'2027-12-06');assert.match(f.node('root').innerHTML,/Source agreement v3/);f.controls.reviewed.checked=true;await submit(f);assert.equal(writes,0);f.controls.compared.checked=true;await submit(f);assert.equal(writes,1);c.close();
});

test('creation requires explicit review and edits invalidate the earlier acknowledgement',async()=>{
 const f=fixture(),writes=[];const c=create(f,{forge:async(id,p,b)=>{if(b)writes.push(b);return sample();}});await c.open();fill(f);f.controls.endsOn.oninput();await submit(f);assert.equal(writes.length,0);f.controls.reviewed.checked=true;f.controls.reviewed.onchange();assert.equal(f.node('[data-renewal-offer-save]').disabled,false);await submit(f);assert.equal(writes.length,1);c.close();
});

test('a successful create with failed refresh is reported as committed and blocks another draft',async()=>{
 const f=fixture();let reads=0,writes=0,saved=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}if(reads++)throw Error('Refresh unavailable');return sample();}},{onSaved:()=>saved++});await c.open();fill(f);await submit(f);assert.equal(saved,1);assert.match(f.node('[data-renewal-offer-status]').textContent,/draft change was saved, but refreshed data is unavailable/);assert.equal(f.node('[data-renewal-offer-save]').disabled,true);await submit(f);assert.equal(writes,1);c.close();
});

test('read-only contexts, unavailable quote links and closed editors do not create or reveal another offer',async()=>{
 const f=fixture();let writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b)writes++;return {...sample(),canCreate:false,blocker:'Existing accepted quote needs review.'};}});await c.open();fill(f);await submit(f);assert.equal(writes,0);assert.match(f.node('root').innerHTML,/Existing accepted quote/);assert.doesNotMatch(f.ui.card({annualOffer:{available:false,notice:'Unavailable in this project.'}},'project'),/href=/);c.close();
 let resolve;const g=fixture(),late=create(g,{forge:()=>new Promise(r=>resolve=r)}),pending=late.open(),before=g.node('root').innerHTML;late.close();resolve(sample());await pending;assert.equal(g.node('root').innerHTML,before);
});

test('withdrawal controls appear only for the exact permitted draft and escape the saved reason',()=>{
 const f=fixture(),o={quoteId:'renewal-q',canWithdraw:true,sourceTermVersion:2,startsOn:'2027-12-06',endsOn:'2028-12-05',withdrawal:{reason:'<img src=x>'},annualOffer:{available:true,state:'draft',reference:'DRAFT',tierName:'Growth',quoteId:'renewal-q',workspaceId:'w',current:false,totalCents:360000,receivedCents:0,balanceCents:null,priceMatchesFrozenTier:true,voidedReceiptCount:0}};let html=f.ui.card(o,'project');assert.match(html,/data-quote="renewal-q"/);assert.match(html,/Withdraw unaccepted draft/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);html=f.ui.card({...o,canWithdraw:false},'project');assert.doesNotMatch(html,/data-renewal-withdraw-form/);
});
