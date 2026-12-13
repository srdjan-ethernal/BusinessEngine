const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function fixture(){const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{isConnected:true,open:true,innerHTML:'',textContent:'',querySelector:node});return nodes.get(s);};const context=vm.createContext({window:{},Intl,Date,console,document:{querySelector:node,querySelectorAll:()=>[]}});vm.runInContext(fs.readFileSync(path.join(__dirname,'../project-operations.js'),'utf8'),context);return {ui:context.window.ProjectOperations,node};}
const usage=()=>({totals:{requests:2,tokens:500,reservedTokens:300},groups:[],callGroups:[],limits:{revision:0,requestLimit:null,tokenLimit:null,mediaLimit:null},cost:{estimatedUsd:null,pricedSubtotalUsd:0,confirmedBilledUsd:null,computedAt:1,method:'Partial estimate, not an invoice.'},external:{totalMediaRequests:1,socialAttempts:0,emailAttempts:0,domains:[],notice:'Service charges are unknown.'}});
test('unknown cost and confirmed billing remain unknown even when the priced subtotal is zero',()=>{
 const {ui}=fixture(),u=usage(),html=ui.usageMarkup(u);assert.match(html,/Full AI\/search estimate<\/dt><dd>Unknown/);assert.match(html,/Confirmed provider invoice total<\/dt><dd>Unknown/);assert.match(html,/Priced token subtotal/);assert.match(html,/\$0\.00/);assert.match(html,/unknown outcome remain reserved/);assert.doesNotMatch(html,/Free|No charges|Invoice paid/);
 u.callGroups=[{model:'<img src=x>',provider:'openai',attempts:1,failedAttempts:1,estimatedUsd:null,rate:{source:'<script>bad()</script>',asOf:'2026-12-13'}}];assert.doesNotMatch(ui.usageMarkup(u),/<img|<script>/);
});
test('readiness separates local configuration from review and remote access, escaping supplied messages',()=>{
 const {ui}=fixture(),html=ui.readinessMarkup({checkedAt:1,verification:'No remote call',actions:[{id:'send-email',stage:4,title:'Send offers',state:'review_required',checks:[{ok:true,label:'Configured',detail:'Review <img src=x> recipient before sending.'}]}]});assert.match(html,/Review required/);assert.match(html,/does not require/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img|Publish now|Send now/);
});
test('new project limits are opt-in, archived settings cannot be submitted and estimate rates have no invented defaults',()=>{
 const {ui}=fixture(),html=ui.settingsMarkup(usage(),true);assert.match(html,/name="requestLimit"[^>]*value=""/);assert.match(html,/name="tokenLimit"[^>]*value=""/);assert.match(html,/button class="button primary" disabled>Save project limits/);assert.match(html,/cannot guarantee a provider invoice/);assert.match(html,/Pricing source \/ reference/);assert.doesNotMatch(html,/value="100"|value="1\.00"/);const u=usage();u.rates=[{provider:'openai',model:'test-model',inputUsdPerMillion:1,outputUsdPerMillion:2,asOf:'2026-12-13',source:'<img src=x>',recordedAt:1}];assert.match(ui.settingsMarkup(u,false),/Saved estimate rate history/);assert.doesNotMatch(ui.settingsMarkup(u,false),/<img/);
});
test('a delayed operations response cannot reopen a closed or replaced dialog',async()=>{
 const {ui,node}=fixture();let resolve,shown=[],current=true;
 const pending=ui.open({record:{id:'p',params:{name:'Project'}},server:{projectOperations:()=>new Promise(r=>resolve=r)},showDialog:html=>shown.push(html),isCurrent:()=>current,openStep(){},download(){},toast(){}});
 node('#detail-dialog').open=false;resolve({usage:usage(),readiness:{verification:'No remote call',actions:[]}});await pending;assert.equal(shown.length,1);
 current=false;await ui.open({record:{id:'p',params:{name:'Project'}},showDialog:html=>shown.push(html),isCurrent:()=>current});assert.equal(shown.length,1);
});
