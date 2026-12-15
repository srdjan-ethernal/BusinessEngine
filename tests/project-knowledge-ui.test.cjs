const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function fixture(){const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',isConnected:true,querySelector:node,querySelectorAll:()=>[],open:true});return nodes.get(s);};const context=vm.createContext({window:{},Date,crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},document:{querySelector:node}});vm.runInContext(fs.readFileSync(path.join(__dirname,'../knowledge-review.js'),'utf8'),context);vm.runInContext(fs.readFileSync(path.join(__dirname,'../project-knowledge.js'),'utf8'),context);return {ui:context.window.ProjectKnowledge,node};}

test('thesis and claim rendering escapes submitted content and keeps origin and evidence limitations visible',()=>{
 const {ui}=fixture();const thesis=ui.thesisMarkup({version:1,actorId:'<img src=x>',savedAt:1,data:{customer:'<script>alert(1)</script>'},changeReason:'<b>Unsafe note</b>'});assert.doesNotMatch(thesis,/<img|<script>|<b>/);assert.match(thesis,/&lt;script&gt;/);
 const claims=ui.claimsMarkup({theses:[{id:'t',version:2}],claims:[{id:'c',version:1,thesisId:'t',kind:'sourced_statement',statement:'<svg onload=alert(1)>',rationale:'Needs independent verification.',evidence:[{relation:'opposes'}],outputRefs:[]}]},false);assert.match(claims,/not independently verified/);assert.match(claims,/1 opposing evidence/);assert.doesNotMatch(claims,/<svg/);
});

test('historical and supplied outputs do not inherit the current thesis in the UI',()=>{
 const {ui}=fixture(),html=ui.artifactsMarkup({artifacts:[{id:'stage:1',label:'Legacy analysis',thesis:null},{id:'run:1',label:'Retained job',thesis:{version:1}}]});assert.match(html,/No captured thesis/);assert.match(html,/Version 1/);assert.doesNotMatch(html,/Verified|Automatically updated/);
});

test('output warnings explain changed fields, escape values and open the original context without suggesting automatic publication',()=>{
 const {ui}=fixture(),html=ui.artifactsMarkup({artifacts:[{id:'run:retained',label:'Retained campaign',thesis:{version:1},impact:{status:'needs_review',reasons:[{kind:'thesis_field',message:'Pricing changed.',before:'<script>old</script>',after:'<img src=x>'}]}}]});assert.match(html,/Needs context review/);assert.match(html,/Captured value/);assert.match(html,/Current value/);assert.match(html,/Read original context/);assert.doesNotMatch(html,/<script>|<img|Publish now|Regenerate automatically/);
});

test('public demo and unsaved projects make no knowledge API call',()=>{
 const {ui,node}=fixture();let calls=0;const options={root:node('root'),server:{projectKnowledge(){calls++;}},getBusiness:()=>({id:'draft',params:{name:'Draft'}}),isCurrent:()=>true,showDialog(){},download(){},toast(){}};
 ui.create({...options,enabled:false}).open();assert.match(node('root').innerHTML,/public demo does not access company/);ui.create({...options,enabled:true}).open();assert.equal(calls,0);
});

test('a late knowledge response cannot replace a different project or closed route',async()=>{
 const {ui,node}=fixture();let resolve,active=true;const root=node('root'),controller=ui.create({root,server:{projectKnowledge:()=>new Promise(r=>resolve=r)},getBusiness:()=>({id:'saved',revision:1,params:{name:'Saved'}}),isCurrent:()=>active,enabled:true,showDialog(){},download(){},toast(){}});
 controller.open();const loading=root.innerHTML;controller.close();active=false;resolve({});await new Promise(r=>setImmediate(r));assert.equal(root.innerHTML,loading);
});
