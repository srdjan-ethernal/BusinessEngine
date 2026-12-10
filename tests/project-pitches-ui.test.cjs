const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','project-pitches.js'),'utf8');
test('HTTP IP origins create valid request identifiers when randomUUID is unavailable',()=>{
 let sequence=0;const c=vm.createContext({window:{crypto:{getRandomValues(bytes){for(let i=0;i<bytes.length;i++)bytes[i]=sequence++%256;return bytes;}}},Date,String,Object,Uint8Array,Array});vm.runInContext(source,c);
 const first=c.window.ProjectPitches.requestId(),second=c.window.ProjectPitches.requestId();assert.match(first,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);assert.notEqual(first,second);
});
test('pitch cards escape project content, preserve all version links and only enable requests for a configured model',()=>{
 const c=vm.createContext({window:{},Date,String,Object});vm.runInContext(source,c);const business={id:'project',revision:5};
 const history=[{id:'first',kind:'investor',status:'ready',version:1,snapshotRevision:1,createdAt:1,provider:'openai',model:'<img src=x>',instructions:'<script>alert(1)</script>'},{id:'second',kind:'investor',status:'failed',version:2,createdAt:2,error:'<svg onload=bad>'}];
 const html=c.window.ProjectPitches.card('investor',history,business,true,'');assert.match(html,/Generate again/);assert.match(html,/earlier project revision/);assert.match(html,/\/first\/pdf/);assert.match(html,/\/first\/json/);assert.match(html,/Version 2/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|<img src=x>|<svg onload/);
 assert.match(c.window.ProjectPitches.card('investor',history,business,false,''),/data-pitch-request="investor" disabled/);
 history.push({id:'third',kind:'investor',status:'running',version:3,createdAt:3});const pending=c.window.ProjectPitches.card('investor',history,business,true,'');assert.match(pending,/Generation in progress/);assert.match(pending,/data-pitch-request="investor" disabled/);
});
