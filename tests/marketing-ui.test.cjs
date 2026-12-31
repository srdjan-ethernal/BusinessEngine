const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
test('campaign workspace labels all six networks, keeps drafts private and safely renders generated content',async()=>{
 const {marketingPackage}=await import('./fixtures/marketing.mjs'),context=vm.createContext({window:{},location:{origin:'https://business.example'},Date,Intl,URL,Object,String,Array});vm.runInContext(read('marketing-workspace.js'),context);
 const content=marketingPackage();content.website.brandName='<script>alert(1)</script>';content.posts[0].text='<img src=x onerror=alert(1)>';
 const data={connector:{connected:false,accounts:[],dashboardUrl:'javascript:alert(1)'},campaigns:[{id:'campaign',ideaId:1,revision:1,content,publicUrl:null,previewUrl:'/preview',automationEnabled:false,metrics:{requests:0,leads:0},posts:content.posts.map((p,index)=>({id:String(index),platform:p.platform,content:p,media:[],status:'draft'}))}]};
 context.data=data;context.business={id:'project',results:{3:{marketingPrepared:true,ideas:[{id:1,name:'Robot pilot',marketingAgentScore:70}]}}};const html=vm.runInContext('window.BusinessMarketing.renderWorkspace(data,business)',context);
 for(const network of ['LinkedIn','Facebook','Instagram','X','TikTok','YouTube'])assert.ok(html.includes(network));assert.ok(html.includes('Publish website'));assert.ok(html.includes('Connect Postiz'));assert.ok(html.includes('Video production script'));assert.ok(html.includes('saved enquiries')||html.includes('Saved enquiries'));assert.ok(html.includes('#evaluations/project/3/1/project'));assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);assert.doesNotMatch(html,/<img src=x|href="javascript:/);assert.match(html,/sandbox=""/);
});
test('marketing evaluation explains readiness before performance measurements exist',()=>{
 const nodes=()=>({}),context=vm.createContext({window:{},document:{querySelector:nodes},Intl,Date,URL,console});
 vm.runInContext(read('agents.js'),context);vm.runInContext(read('evaluations.js'),context);
 const business={id:'one',params:{name:'Robot pilot',industry:'Robotics',capital:100000,region:'Europe',roi:18}},idea={id:1,name:'Pilot',marketingAgentScore:70,marketingScore:70};
 context.payload={business,idea,stage:3,ratings:[{id:'gtm',name:'GTM role',role:'Reaching customers',category:'Growth',code:'A13',score:70,reasoning:'Saved review',evidence:['Saved evidence'],next:'Test the campaign',provider:'openai',model:'test-model'}],provider:'openai',persisted:true,marketingPrepared:true,average:70,research:{sources:[]}};
 const html=vm.runInContext('window.AgentEvaluations.render(payload)',context);assert.match(html,/Marketing readiness assessment/);assert.match(html,/Performance has not been finalized/);assert.doesNotMatch(html,/Marketing ranking score:/);
});
test('prepared Marketing shows 100% preparation without pause diagnostics, while Sales stays locked',()=>{
 const nodes=new Map(),node=selector=>{if(!nodes.has(selector))nodes.set(selector,{classList:{add(){},remove(){},toggle(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},addEventListener(){}});return nodes.get(selector);};
 const context=vm.createContext({console,Date,Intl,JSON,URL,Number,String,Math,Array,Object,Map,Set,Error,AbortController,window:{BUSINESS_ENGINE_API:'/api',scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#project/prepared',origin:'https://example.org'},localStorage:{getItem:()=>null,setItem(){}},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0});
 for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js','marketing-workspace.js'])vm.runInContext(read(file),context);
 vm.runInContext(read('app.js').split("\n$('#help-button').onclick=help;")[0],context);
 vm.runInContext('state=normalizeRecord(window.DEMO_BUSINESSES[2]);state.id="prepared";state.activeStep=3;state.created=true;state.phases[0]={status:"complete"};state.phases[1]={status:"complete"};state.phases[2]={status:"paused",live:true,progress:100,prepared:true,stats:{plansTotal:1,plansCompleted:1,evaluationsTotal:2,evaluationsCompleted:2},autoResume:{enabled:false,intervalMs:1200000}};state.results={1:{provider:"openai",ideas:[{id:1,name:"Pilot"}],selectedIds:[1]},2:{provider:"openai",ideas:[{id:1,name:"Pilot"}],selectedIds:[1]},3:{provider:"openai",marketingPrepared:true,ideas:[{id:1,name:"Pilot",marketingAgentScore:70}],selectedIds:[]}};serverCapabilities={pmf:{provider:"openai",ready:true},marketing:{enabled:true}};',context);
 assert.equal(vm.runInContext('progress(2)',context),100);assert.equal(vm.runInContext('evaluationRouteValid(3,1)',context),true);assert.equal(vm.runInContext('available(4)',context),false);
 const html=vm.runInContext('phaseView()',context);assert.match(html,/Assets ready for review/);assert.match(html,/LinkedIn explainer/);assert.doesNotMatch(html,/No failure details|Automatic retries are paused|99%|six-network|Ready to launch/);
 vm.runInContext('state.results[3].marketingPrepared=false;state.results[3].marketingValidated=true;state.phases[2].status="complete";state.phases[2].message="assets_ready";',context);const log=vm.runInContext('liveLog(2)',context);assert.match(log,/Marketing finalized/);assert.doesNotMatch(log,/assets_ready/);
});

test('domain workspace escapes registrar data and requires a fresh budget and explicit purchase review',()=>{
 const context=vm.createContext({window:{},Date,Intl});vm.runInContext(read('domain-workspace.js'),context);
 context.data={registrar:{connected:true,account:'<script>key</script>',sandbox:false,orders:[]}};context.business={params:{website:''}};context.c={domain:{mode:'buy',budgetCents:2000,expiresAt:Date.now()+600000,checkedAt:Date.now(),quotes:[{id:'q',domain:'robot.com',status:'available',premium:false,priceCents:973,years:1,renewalCents:1099,eligible:true},{id:'unknown',domain:'unknown.com',status:'unknown',priceCents:null,years:null,renewalCents:null,eligible:false}]}};
 const html=vm.runInContext('window.BusinessDomains.render(data,c,business)',context);assert.match(html,/Review purchase/);assert.match(html,/Unknown means/);assert.match(html,/value="" placeholder="Enter your budget for this search"/);assert.match(html,/&lt;script&gt;key&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>key|<img src=x/);assert.match(html,/9\.73/);assert.match(html,/10\.99/);assert.match(html,/required to purchase|Registrar connection/);
});

test('initial website prevents a second-site purchase flow and escapes the saved destination',()=>{
 const context=vm.createContext({window:{},Date,Intl});vm.runInContext(read('domain-workspace.js'),context);context.business={params:{website:'<img src=x>'}};context.c={};context.data={};
 const html=vm.runInContext('window.BusinessDomains.render(data,c,business)',context);assert.match(html,/&lt;img src=x&gt;/);assert.doesNotMatch(html,/<img src=x|Find a new domain|Review purchase|id="domain-search"/);
});

test('Marketing shows image/video generation, safe previews and separate media review states',async()=>{
 const {marketingPackage}=await import('./fixtures/marketing.mjs'),context=vm.createContext({window:{},location:{origin:'https://business.test'},Date,Intl,URL});vm.runInContext(read('marketing-workspace.js'),context);const content=marketingPackage();context.business={id:'p',params:{},results:{3:{ideas:[]}}};context.data={connector:{connected:true,accounts:[]},campaigns:[{id:'campaign',ideaId:1,content,previewUrl:'/preview',metrics:{requests:0,leads:0},posts:content.posts.map((content,index)=>({id:'post-'+index,platform:content.platform,content,media:[],status:'draft',mediaApproved:index!==0,generations:index===0?[{id:'generation',kind:'image',version:1,status:'ready',url:'https://cdn.example.org/result.png',error:'<script>bad</script>'}]:[]}))}]};
 const html=vm.runInContext('window.BusinessMarketing.renderWorkspace(data,business)',context);assert.match(html,/Generate image/);assert.match(html,/Generate video/);assert.match(html,/Review and approve media/);assert.match(html,/Awaiting media approval/);assert.match(html,/cannot be scheduled/);assert.match(html,/referrerpolicy="no-referrer"/);assert.match(html,/&lt;script&gt;bad/);assert.doesNotMatch(html,/<script>bad/);
 context.data.campaigns[0].posts[0].generations[0].url='javascript:bad()';assert.doesNotMatch(vm.runInContext('window.BusinessMarketing.renderWorkspace(data,business)',context),/src="javascript:/);
});
