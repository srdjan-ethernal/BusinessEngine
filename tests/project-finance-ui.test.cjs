const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const tick=()=>new Promise(r=>setImmediate(r));
async function saved(){const {financialModel}=await import('./fixtures/finance.mjs'),{INPUTS,ORIGINS,computeFinance}=await import('../server/finance-model.mjs');const model=financialModel();return {schema:1,project:{id:'p',name:'<img src=x onerror=alert(1)>',archived:false},revision:1,current:{version:1,data:model,result:computeFinance(model),capturedContext:{thesis:null,candidate:null},changeReason:'Initial synthetic assumptions.',actorId:'Synthetic user',savedAt:1},versions:[{version:1,title:model.title,savedAt:1}],context:{theses:[],candidates:[{id:1,name:'Saved candidate',provider:'gemini',generatedAt:'2026-12-20',financials:{price:123.45,expectedMonthlyUnits:7,initialInvestment:1000}}]},definitions:INPUTS,origins:ORIGINS};}
function fixture(data){
 const nodes=new Map(),elements=new Map(),actions=['preview','import','copy-downside','json','csv','refresh'].map(financeAction=>({dataset:{financeAction}}));
 const node=key=>{if(!nodes.has(key))nodes.set(key,{innerHTML:'',textContent:'',isConnected:true,value:'',disabled:false,querySelector:node,querySelectorAll:selector=>selector==='[data-finance-action]'?actions:[],elements:{namedItem:name=>elements.get(name)}});return nodes.get(key);};
 const fill=model=>{for(const [key,value]of Object.entries(model))if(key!=='scenarios')elements.set(key,{value:value===null?'':String(value)});for(const [s,inputs]of Object.entries(model.scenarios))for(const [key,input]of Object.entries(inputs))for(const part of ['value','origin','note'])elements.set(s+'-'+key+'-'+part,{value:part==='value'&&data.definitions[key].money?(input.value/100).toFixed(2):String(input[part])});elements.set('changeReason',{value:'Refine the synthetic scenario assumptions.'});};
 const c=vm.createContext({window:{},Date,Intl,crypto:require('node:crypto').webcrypto});vm.runInContext(fs.readFileSync(path.join(__dirname,'../project-finance.js'),'utf8'),c);fill(data.current.data);
 const downloads=[],calls=[];let reply=async()=>data;
 const server={projectFinance:async(id,p,b)=>{calls.push({id,path:p,body:b});return reply(id,p,b);}};
 const create=(extra={})=>c.window.ProjectFinance.create({root:node('root'),server,getBusiness:()=>({id:'p',revision:2}),isCurrent:()=>true,enabled:true,download:(...args)=>downloads.push(args),toast(){},...extra});
 return {api:c.window.ProjectFinance,node,elements,actions,calls,downloads,create,set reply(fn){reply=fn;},click:id=>actions.find(a=>a.dataset.financeAction===id).onclick()};
}
test('money input conversion preserves cents and rejects hidden rounding, negative values and scientific notation',async()=>{
 const f=fixture(await saved());assert.equal(f.api.parseNumber('0.29',true,'Price'),29);assert.equal(f.api.parseNumber('123.4',true,'Price'),12340);assert.equal(f.api.parseNumber('0',false,'Units'),0);
 for(const value of ['-1','1e2','0.001','','Infinity'])assert.throws(()=>f.api.parseNumber(value,true,'Price'));
 assert.throws(()=>f.api.parseNumber('1.5',false,'Units'));
});
test('finance view escapes submitted content, labels forecasts and public demo performs no company call',async()=>{
 const d=await saved(),f=fixture(d);f.create({enabled:false}).open();assert.equal(f.calls.length,0);assert.match(f.node('root').innerHTML,/Public demo/);
 f.create().open();await tick();assert.match(f.node('root').innerHTML,/&lt;img/);assert.doesNotMatch(f.node('root').innerHTML,/<img/);assert.match(f.node('root').innerHTML,/Actual Sales receipts remain separate/);assert.match(f.node('root').innerHTML,/No finite threshold|Monthly unit break-even/);
 d.current.result.limitations.push('<svg onload=alert(1)>');const html=f.api.renderResults(d.current);assert.match(html,/&lt;svg/);assert.doesNotMatch(html,/<svg onload/);assert.match(html,/role="img"/);assert.match(html,/Sensitivity/);
});
test('late responses cannot repaint a closed finance route or a different project',async()=>{
 const d=await saved(),f=fixture(d);let resolve,current=true;f.reply=()=>new Promise(r=>resolve=r);const c=f.create({isCurrent:()=>current});c.open();const before=f.node('root').innerHTML;c.close();current=false;resolve(d);await tick();assert.equal(f.node('root').innerHTML,before);
});
test('preview reads edited assumptions in exact minor units and never saves or overwrites after further typing',async()=>{
 const d=await saved(),f=fixture(d);f.create().open();await tick();let resolve;f.reply=(id,p,b)=>{assert.equal(p,'preview');assert.equal(b.data.scenarios.base.priceCents.value,2999);return new Promise(r=>resolve=r);};
 f.elements.get('base-priceCents-value').value='29.99';f.click('preview');f.node('.finance-form').oninput();resolve({data:d.current.data,result:d.current.result});await tick();assert.equal(f.node('[data-finance-preview]').innerHTML,'');assert.equal(f.calls.filter(c=>c.path==='versions').length,0);
 f.reply=async()=>({data:d.current.data,result:d.current.result});await f.click('preview');await tick();assert.match(f.node('[data-finance-preview]').innerHTML,/Unsaved preview/);
});
test('failed save retains form values and reuses its save identity; duplicate clicks do not submit twice',async()=>{
 const d=await saved(),f=fixture(d);f.create().open();await tick();let resolve,reject;
 f.reply=(id,p,b)=>new Promise((yes,no)=>{resolve=yes;reject=no;});const form=f.node('.finance-form');form.onsubmit({preventDefault(){}});form.onsubmit({preventDefault(){}});assert.equal(f.calls.filter(c=>c.path==='versions').length,1);
 reject(Error('Synthetic network interruption'));await tick();assert.match(f.node('[data-finance-error]').textContent,/network/);assert.equal(f.elements.get('base-priceCents-value').value,'100.00');
 f.reply=async()=>{throw Error('Synthetic retry interruption');};form.onsubmit({preventDefault(){}});await tick();const writes=f.calls.filter(c=>c.path==='versions');assert.equal(writes.length,2);assert.equal(writes[0].body.requestId,writes[1].body.requestId);assert.equal(writes[1].body.expectedRevision,1);assert.equal(writes[1].body.data.scenarios.upside.monthlyUnits.value,20);
});
test('explicit plan import changes base inputs only, requires EUR and keeps opening cash and collection timing',async()=>{
 const d=await saved(),f=fixture(d);f.create().open();await tick();f.elements.get('candidateId').value='1';f.elements.get('currency').value='USD';await f.click('import');assert.match(f.node('[data-finance-error]').textContent,/Choose EUR/);assert.equal(f.elements.get('base-priceCents-value').value,'100.00');
 f.elements.get('currency').value='EUR';await f.click('import');assert.equal(f.elements.get('base-priceCents-value').value,'123.45');assert.equal(f.elements.get('base-priceCents-origin').value,'model_estimate');assert.equal(f.elements.get('base-initialCashCents-value').value,'1000.00');assert.equal(f.elements.get('base-capexCents-value').value,'500.00','Total initial investment is not silently classified as capex');assert.equal(f.elements.get('base-collectionDelayMonths-value').value,'1');assert.equal(f.elements.get('downside-priceCents-value').value,'100.00');
 await f.click('copy-downside');assert.equal(f.elements.get('downside-priceCents-value').value,'123.45');assert.equal(f.elements.get('downside-monthlyUnits-value').value,'7');assert.equal(f.calls.length,1);
});
test('archived finance remains readable and downloadable while save and preview stay disabled',async()=>{
 const d=await saved();d.project.archived=true;const f=fixture(d);f.create().open();await tick();assert.match(f.node('root').innerHTML,/Archived project/);assert.match(f.node('root').innerHTML,/<fieldset disabled/);
 f.node('.finance-form').onsubmit({preventDefault(){}});await f.click('preview');assert.equal(f.calls.length,1);
 f.reply=async(id,p)=>{assert.equal(p,'export?version=1&format=csv');return {filename:'saved.csv',csv:'saved version csv'};};await f.click('csv');assert.deepEqual(f.downloads[0],['saved version csv','saved.csv','text/csv;charset=utf-8']);
});
