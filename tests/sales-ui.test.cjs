const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fixture(server){
 const errors={textContent:'',hidden:true,scrollIntoView(){}},root={innerHTML:'',isConnected:true,contains(){return true;},querySelector(){return errors;},querySelectorAll(){return [];}};
 let business={id:'p1',revision:7,params:{name:'Owner project'}};const context=vm.createContext({window:{BUSINESS_ENGINE_API:'/api'},Intl,Date,Map,Number,String,JSON,FormData:class{}});vm.runInContext(fs.readFileSync(path.join(__dirname,'../sales-workspace.js'),'utf8'),context);
 const ui=context.window.BusinessSales.create({root,getBusiness:()=>business,server,toast(){}});
 const click=action=>root.onclick({target:{closest:selector=>selector==='[data-sales-action]'?{dataset:{salesAction:action,id:''}}:null}});
 return {ui,root,errors,click,select:next=>business=next};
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
