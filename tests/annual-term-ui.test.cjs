const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const termKeys=['startsOn','endsOn','reviewOn','agreementReference','reason'],reviewKeys=['reviewedOn','decision','evidence','nextReviewOn'];
const sample=()=>({revision:7,today:'2026-12-06',pilot:{buyerCompany:'Synthetic buyer'},annualOffer:{available:true,workspaceRevision:4},term:{version:1,quoteId:'q',startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-11-05',agreementReference:'Synthetic annual agreement reference.',actorId:'Owner'},periodState:'within_recorded_period',canEdit:true,financialNeedsReview:false,quoteChanged:false,notice:'Internal dates and customer discussions.'});
const local=()=>({...Object.fromEntries([...termKeys,...reviewKeys].map(k=>[k,''])),startsOn:'2026-12-06',endsOn:'2027-12-05',reviewOn:'2027-11-05'});
function fixture(){
 const controls=Object.fromEntries([...termKeys,...reviewKeys,'termReviewed','renewalReviewed','compared'].map(k=>[k,{value:'',checked:false,dataset:{termEntry:termKeys.includes(k)?'agreement':'review'}}])),nodes=new Map();
 const node=s=>{const m=/^\[name="(.+)"\]$/.exec(s);if(m)return controls[m[1]];if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',disabled:false,isConnected:true,querySelector:node,querySelectorAll:sel=>sel==='[data-term-entry]'?[...termKeys,...reviewKeys].map(k=>controls[k]):sel==='[data-term-reviewed]'?[controls.termReviewed,controls.renewalReviewed]:sel==='[data-term-controls]'?[node('term-fieldset'),node('review-fieldset')]:[],addEventListener(e,fn){this['on'+e]=fn;}});return nodes.get(s);};
 const ctx=vm.createContext({window:{},crypto:require('node:crypto').webcrypto});vm.runInContext(fs.readFileSync(path.join(__dirname,'../annual-term.js'),'utf8'),ctx);return {ui:ctx.window.ForgeAnnualTerm,node,controls};
}
const create=(f,server,extra={})=>f.ui.create({root:f.node('root'),server,businessId:'project',pilotId:'pilot',current:()=>true,...extra});
const submit=(f,s)=>f.node(s).onsubmit({preventDefault(){}});
const reviewFields=f=>{Object.assign(f.controls.reviewedOn,{value:'2026-12-06'});Object.assign(f.controls.decision,{value:'follow_up'});Object.assign(f.controls.evidence,{value:'Synthetic customer renewal discussion evidence.'});Object.assign(f.controls.nextReviewOn,{value:'2026-12-10'});};

test('annual calendar escapes references and decisions and explains financial and quote mismatches',()=>{
 const f=fixture(),s=sample();s.pilot.buyerCompany='<img src=x>';s.term.agreementReference='<svg onload=bad>';s.term.renewalReview={reviewedOn:'2026-12-06',decision:'not_renewing',evidence:'<script>evidence</script>',actorId:'<img src=x>'};s.financialNeedsReview=true;s.quoteChanged=true;const html=f.ui.render(s,local(),{rebase:true});assert.match(html,/&lt;img/);assert.match(html,/&lt;svg/);assert.match(html,/&lt;script/);assert.doesNotMatch(html,/<img|<script>|<svg/);assert.match(html,/different annual quote/);assert.match(html,/payment or price records need review/);assert.match(html,/not an accepted renewal contract/);assert.match(html,/latest decision above/);
});

test('term edits send no request and failed saves retain fields and stable retry identity',async()=>{
 const f=fixture(),calls=[];let fail=true;const c=create(f,{forge:async(id,p,b)=>{calls.push({p,b});if(b&&fail){fail=false;throw Error('Temporary save failure');}return sample();}});await c.open();f.controls.reason.value='Synthetic correction of the annual agreement reference.';f.controls.reason.oninput();assert.equal(calls.length,1);f.controls.termReviewed.checked=true;await submit(f,'[data-term-form]');assert.equal(f.controls.reason.value,'Synthetic correction of the annual agreement reference.');assert.match(f.node('[data-term-status]').textContent,/entries are preserved/);await submit(f,'[data-term-form]');const writes=calls.filter(c=>c.b);assert.equal(writes[0].b.requestId,writes[1].b.requestId);assert.equal(writes[0].b.expectedSalesRevision,4);assert.equal(writes[0].b.reviewed,true);c.close();
});

test('renewal review requires saved term fields and explicit acknowledgement; agreement edits invalidate it',async()=>{
 const f=fixture(),writes=[];const c=create(f,{forge:async(id,p,b)=>{if(b)writes.push({p,b});return sample();}});await c.open();reviewFields(f);f.controls.renewalReviewed.checked=true;f.controls.reason.value='A new correction needs a reviewed agreement save.';f.controls.reason.oninput();assert.equal(f.controls.renewalReviewed.checked,false);f.controls.renewalReviewed.checked=true;await submit(f,'[data-renewal-form]');assert.equal(writes.length,0);f.controls.termReviewed.checked=true;await submit(f,'[data-term-form]');assert.equal(f.controls.evidence.value,'Synthetic customer renewal discussion evidence.');assert.equal(f.controls.renewalReviewed.checked,false);f.controls.renewalReviewed.checked=true;await submit(f,'[data-renewal-form]');assert.equal(writes.at(-1).p,'pilots/pilot/renewal-review');c.close();
});

test('conflict refresh keeps entries and requires comparison against the latest saved term',async()=>{
 const f=fixture();let reads=0,writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}const s=sample();if(reads++){s.revision=8;s.term.agreementReference='Another reviewer changed the saved agreement reference.';}return s;}});await c.open();f.controls.agreementReference.value='My kept agreement reference for comparison.';f.controls.agreementReference.oninput();await f.node('[data-term-refresh]').onclick();assert.equal(f.controls.agreementReference.value,'My kept agreement reference for comparison.');assert.match(f.node('root').innerHTML,/Another reviewer changed/);f.controls.termReviewed.checked=true;await submit(f,'[data-term-form]');assert.equal(writes,0);f.controls.compared.checked=true;await submit(f,'[data-term-form]');assert.equal(writes,1);c.close();
});

test('non-renewal has no required next date and is recorded only with explicit review',async()=>{
 const f=fixture(),writes=[];const c=create(f,{forge:async(id,p,b)=>{if(b)writes.push(b);return sample();}});await c.open();reviewFields(f);f.controls.decision.value='not_renewing';f.controls.nextReviewOn.value='';f.controls.decision.oninput();assert.equal(f.controls.nextReviewOn.required,false);await submit(f,'[data-renewal-form]');assert.equal(writes.length,0);f.controls.renewalReviewed.checked=true;await submit(f,'[data-renewal-form]');assert.equal(writes[0].decision,'not_renewing');assert.equal(writes[0].nextReviewOn,'');c.close();
});

test('a committed save with failed refresh disables further writes until context refresh',async()=>{
 const f=fixture();let reads=0,writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b){writes++;return {};}if(reads++)throw Error('Refresh unavailable');return sample();}});await c.open();f.controls.termReviewed.checked=true;await submit(f,'[data-term-form]');assert.match(f.node('[data-term-status]').textContent,/record was saved, but the refreshed context is unavailable/);assert.equal(f.node('[data-term-save]').disabled,true);await submit(f,'[data-term-form]');assert.equal(writes,1);c.close();
});

test('unavailable term, read-only context and closed views cannot record a renewal or receive late results',async()=>{
 const f=fixture();let writes=0;const c=create(f,{forge:async(id,p,b)=>{if(b)writes++;return {...sample(),term:null};}});await c.open();reviewFields(f);f.controls.renewalReviewed.checked=true;await submit(f,'[data-renewal-form]');assert.equal(writes,0);c.close();
 const g=fixture();const ro=create(g,{forge:async()=>({...sample(),canEdit:false})});await ro.open();g.controls.termReviewed.checked=true;await submit(g,'[data-term-form]');assert.equal(g.node('[data-term-save]').disabled,true);ro.close();
 let resolve;const h=fixture(),late=create(h,{forge:()=>new Promise(r=>resolve=r)}),pending=late.open(),before=h.node('root').innerHTML;late.close();resolve(sample());await pending;assert.equal(h.node('root').innerHTML,before);
});
