const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fixture(server,options={}){
 const errors={textContent:'',hidden:true,scrollIntoView(){},querySelector(){return {focus(){}};}},root={innerHTML:'',isConnected:true,contains(){return true;},querySelector(){return errors;},querySelectorAll(){return [];}};
 const timers=new Map();let timerId=0;
 let business={id:'p1',revision:7,params:{name:'Owner project'}};const context=vm.createContext({window:{BUSINESS_ENGINE_API:'/api'},Intl,Date,Map,Number,String,JSON,FormData:class{},setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id)});vm.runInContext(fs.readFileSync(path.join(__dirname,'../sales-workspace.js'),'utf8'),context);
 const ui=context.window.BusinessSales.create({root,getBusiness:()=>business,server,toast(){},...options});
 const click=(action,key='')=>root.onclick({target:{closest:selector=>selector==='[data-sales-action]'?{dataset:{salesAction:action,id:key}}:null}});
 const tab=name=>root.onclick({target:{closest:selector=>selector==='[data-sales-tab]'?{dataset:{salesTab:name}}:null}});
 return {ui,root,errors,click,tab,timers,select:next=>business=next};
}
function data(){return {eligible:true,history:[{id:'w1',status:'active',created_at:100}],workspace:{id:'w1',revision:3,readOnly:false,createdAt:100,finalizedAt:null,candidates:[{id:1,name:'<script>candidate</script>',website:'javascript:alert(1)'}],opportunities:[{id:'o1',candidate_id:1,name:'<img src=x onerror=bad>',company:'Example',email:'test@example.com',stage:'qualified',estimated_cents:10000,follow_up:'2026-12-15'}],quotes:[],receipts:[],activities:[]}};}
test('Sales UI escapes saved contacts and separates estimates from receipt records',async()=>{
 const f=fixture({sales:async()=>data()});await f.ui.open();const html=f.root.innerHTML;assert.match(html,/&lt;script&gt;candidate/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<script>|<img src|href="javascript:/);for(const label of ['Overview','Pipeline','Quotations','Receipts','Activity','Open pipeline','Accepted quotes','Recorded receipts'])assert.ok(html.includes(label),label);assert.match(html,/No agent scores are generated/);assert.match(html,/not processor verified/);
});
test('Sales UI ignores an obsolete load after leaving the project',async()=>{
 let resolve;const f=fixture({sales:()=>new Promise(r=>resolve=r)}),load=f.ui.open(),loading=f.root.innerHTML;f.ui.close();resolve(data());await load;assert.equal(f.root.innerHTML,loading);
});
test('Sales UI serializes duplicate clicks and retains the displayed input on save failure',async()=>{
 let fail,calls=0;const f=fixture({sales:async(id,path,body)=>{if(!body)return data();calls++;assert.equal(body.expectedRevision,3);return new Promise((_,reject)=>fail=reject);}});await f.ui.open();const before=f.root.innerHTML;f.click('import');f.click('import');assert.equal(calls,1);fail(Object.assign(new Error('Sales data changed'),{status:409}));await new Promise(r=>setImmediate(r));assert.equal(f.root.innerHTML,before);assert.match(f.errors.textContent,/Sales data changed.*input is preserved/);
});
test('AI status and follow-up drafts are escaped, downloadable and do not lose an open edit form during polling',async()=>{
 const snapshot=data();snapshot.workspace.automation={available:true,enabled:true,ready:true,provider:'openai',model:'test-model'};snapshot.workspace.draftJobs=[{id:'job',opportunityId:'o1',version:1,status:'ready',createdAt:100,provider:'openai',model:'test-model',quoteId:null,content:{fitSummary:'<img src=x>',scope:'A scoped pilot',questions:['Which service?'],messages:[{subject:'<script>subject</script>',body:'Original draft'}]}}];snapshot.workspace.followups=[{id:'message',job_id:'job',opportunity_id:'o1',day_offset:3,status:'draft',subject:'<script>subject</script>',body:'Hello\n<img src=x onerror=bad>'}];let calls=0;
 const f=fixture({sales:async()=>{calls++;return snapshot;}});await f.ui.open();assert.match(f.root.innerHTML,/AI Sales assistant/);assert.match(f.root.innerHTML,/Pause automation/);assert.match(f.root.innerHTML,/recipient email field is kept out of the model request/);f.tab('AI drafts');assert.match(f.root.innerHTML,/&lt;img src=x&gt;/);assert.match(f.root.innerHTML,/&lt;script&gt;subject/);f.tab('Follow-ups');assert.match(f.root.innerHTML,/Follow-up · day 3/);assert.match(f.root.innerHTML,/Download TXT/);assert.match(f.root.innerHTML,/followups\/message\/download/);assert.doesNotMatch(f.root.innerHTML,/<script>|<img src=x/);
 f.click('edit-message','message');const before=f.errors.innerHTML,tick=[...f.timers.values()][0];f.timers.clear();await tick();assert.equal(calls,1,'Polling waits while the owner edits a message');assert.equal(f.errors.innerHTML,before);f.ui.close();assert.equal(f.timers.size,0);
});
test('delivery controls distinguish opt-in sending from AI preparation and escape recipient and status details',async()=>{
 const d=data();d.workspace.emailDelivery={available:true,ready:false,reason:'Configure RESEND_API_KEY',from:'<script>sender</script>',replyDomain:'reply.example.com',enabled:false,dailyLimit:25,firstDelayMinutes:5,signature:'Owner',sequences:[{id:'s1',opportunity_id:'o1',recipient:'<img src=x>',status:'stopped',stop_reason:'Customer reply received.'}],messages:[{id:'m1',sequence_id:'s1',ordinal:0,status:'uncertain',due_at:null,attempts:1,last_error:'Unknown provider result'}],events:[]};const f=fixture({sales:async()=>d});await f.ui.open();f.tab('Email delivery');assert.match(f.root.innerHTML,/Configure RESEND_API_KEY/);assert.match(f.root.innerHTML,/Configure email delivery/);assert.match(f.root.innerHTML,/Unknown provider result/);assert.match(f.root.innerHTML,/&lt;script&gt;sender/);assert.match(f.root.innerHTML,/&lt;img src=x&gt;/);assert.doesNotMatch(f.root.innerHTML,/Pause sending|Retry safely|<script>|<img src=x/);f.click('email-settings');assert.match(f.errors.innerHTML,/I enable delivery of individually reviewed/);assert.match(f.errors.innerHTML,/value="true"[^>]*disabled/);f.ui.close();
});


test('recipient approval shows all four escaped messages and the exact address before allowing authorization',async()=>{
 const d=data(),review={fingerprint:'review-fingerprint',recipient:'review@example.com',from:'owner@example.com',messages:[0,3,7,14].map((day,i)=>({ordinal:i,dayOffset:day,subject:'<script>subject</script>',text:'Message '+i+' <img src=x>'}))};
 const f=fixture({sales:async(_id,path)=>path?.endsWith('/review')?{review}:d});await f.ui.open();await f.click('queue-email','o1');await new Promise(resolve=>setImmediate(resolve));
 assert.match(f.errors.innerHTML,/review@example.com/);assert.match(f.errors.innerHTML,/Approve and schedule/);assert.match(f.errors.innerHTML,/approve these four messages/);
 for(let i=0;i<4;i++)assert.match(f.errors.innerHTML,new RegExp('Message '+i));
 assert.doesNotMatch(f.errors.innerHTML,/<script>|<img src=x>/);f.ui.close();
});


test('annual quote source links select the original workspace and isolate its receipt records',async()=>{
 const s=data(),calls=[];s.workspace.automation={available:true,enabled:false,ready:false};s.workspace.quotes=[{id:'pilot',opportunity_id:'o1',reference:'PILOT-REFERENCE',status:'accepted',total_cents:100001},{id:'annual',opportunity_id:'o1',reference:'ANNUAL-REFERENCE',status:'accepted',total_cents:360000}];s.workspace.receipts=[{id:'pilot-r',quote_id:'pilot',reference:'PILOT-RECEIPT',status:'recorded',amount_cents:100001,received_on:'2026-12-01'},{id:'annual-r',quote_id:'annual',reference:'ANNUAL-RECEIPT',status:'recorded',amount_cents:100000,received_on:'2026-12-06'}];s.workspace.forgeContracts=[{status:'closed',quoteId:'pilot',annualQuoteId:'annual'}];
 const f=fixture({sales:async(...args)=>{calls.push(args);return s;}},{initialTab:'receipts',initialWorkspace:'w1',initialQuote:'annual'});f.select({id:'p1',revision:7,params:{forgePolicyVersion:1}});await f.ui.open();assert.equal(calls[0][1],'?workspace=w1');assert.match(f.root.innerHTML,/aria-label="Selected quotation"/);assert.match(f.root.innerHTML,/ANNUAL-RECEIPT/);assert.doesNotMatch(f.root.innerHTML,/PILOT-RECEIPT/);assert.match(f.root.innerHTML,/Record receipt for selected quote/);
 f.tab('Quotations');assert.match(f.root.innerHTML,/data-selected-quote="annual"/);assert.ok(f.root.innerHTML.indexOf('data-selected-quote="annual"')<f.root.innerHTML.indexOf('PILOT-REFERENCE'));f.click('clear-quote-selection');const tick=[...f.timers.values()][0];f.timers.clear();await tick();f.tab('Receipts');assert.match(f.root.innerHTML,/PILOT-RECEIPT/);assert.doesNotMatch(f.root.innerHTML,/aria-label="Selected quotation"/,'Background refresh must preserve a cleared quote selection');f.ui.close();
});

test('a missing or foreign quote selection never searches another workspace or project',async()=>{
 const calls=[],f=fixture({sales:async(...args)=>{calls.push(args);return data();}},{initialWorkspace:'w1',initialQuote:'foreign-quote'});await f.ui.open();assert.match(f.root.innerHTML,/selected quotation is unavailable/);assert.equal(calls.length,1);assert.equal(calls[0][0],'p1');f.ui.close();
});
