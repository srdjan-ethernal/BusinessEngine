const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function fixture(){const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',isConnected:true,querySelector:node,querySelectorAll:()=>[],open:true});return nodes.get(s);};const context=vm.createContext({window:{},crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},document:{querySelector:node},console});vm.runInContext(fs.readFileSync(path.join(__dirname,'../comparative-pilots.js'),'utf8'),context);return {ui:context.window.ComparativePilots,node};}
test('saved output list labels old briefs and unknown cost instead of presenting zero spend or a current result',()=>{
 const {ui}=fixture(),html=ui.entriesMarkup({cases:[{id:'case',title:'Industrial case'}],entries:[{id:'entry',toolAlias:'Tool A',caseId:'case',caseVersion:1,version:2,producedOn:'2026-12-13',activeMinutes:null,costKind:'unknown',reviewCount:1,currentBrief:false}]},false);
 assert.match(html,/earlier version; excluded/);assert.match(html,/Active time unknown/);assert.match(html,/Unknown/);assert.doesNotMatch(html,/0\.00|0 active min/);
 const unsafe=ui.entriesMarkup({cases:[{id:'case',title:'<img src=x>'}],entries:[{id:'entry',toolAlias:'<script>bad</script>',caseId:'case',caseVersion:1,version:1,costKind:'unknown',activeMinutes:null,reviewCount:0}]},true);assert.doesNotMatch(unsafe,/<img|<script>/);assert.match(unsafe,/Read output/);
});
test('report presents criterion judgments and effort with escaped findings, never a calculated winner or success probability',()=>{
 const {ui}=fixture(),r={name:'<img src=x>',version:1,source:'User-recorded comparison',interpretation:'Recorded judgments, not probabilities.',findings:'<script>bad()</script>',developmentDecisions:'Gather actual customer evidence.',limitations:'One internal reviewer.',summary:[{id:'a',alias:'Tool A',name:'A model',version:'v1',criteria:[{id:'evidence',label:'Evidence',meanScore:3}],knownActiveMinutes:15,unknownActiveMinutes:1,knownReviewMinutes:10,unknownReviewMinutes:1,unknownCosts:2}]};
 const html=ui.reportMarkup(r);assert.match(html,/3\.00/);assert.match(html,/15 known active/);assert.match(html,/2 outputs with unknown cost/);assert.match(html,/no automatic winner/);assert.doesNotMatch(html,/<img|<script>|Winner:|chance of success/);
});
test('public demo and an unsaved server project make no pilot API request',()=>{
 const {ui,node}=fixture();let requests=0;const args={root:node('root'),server:{comparativePilots(){requests++;}},getBusiness:()=>({id:'draft',params:{name:'Draft'}}),isCurrent:()=>true,showDialog(){},download(){},toast(){}};
 ui.create({...args,enabled:false}).open();assert.match(node('root').innerHTML,/public demo does not collect/);assert.equal(requests,0);
 ui.create({...args,enabled:true}).open();assert.match(node('root').innerHTML,/Save a project first/);assert.equal(requests,0);
});
test('a pilot response cannot replace the page after leaving the route or changing the project',async()=>{
 const {ui,node}=fixture();let resolve,active=true;const root=node('root'),controller=ui.create({root,server:{comparativePilots:()=>new Promise(r=>resolve=r)},getBusiness:()=>({id:'saved',revision:1,params:{name:'Saved'}}),isCurrent:()=>active,enabled:true,showDialog(){},download(){},toast(){}});
 controller.open();const loading=root.innerHTML;active=false;controller.close();resolve({pilots:[]});await new Promise(r=>setImmediate(r));assert.equal(root.innerHTML,loading);
});
