const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture(){const c=vm.createContext({window:{},Map,Object,String,Number,Error});vm.runInContext(fs.readFileSync(new URL('../starting-workspace.js','file://'+__filename.replaceAll('\\','/')),'utf8'),c);return c.window.BusinessStarting;}
test('starting selector exposes steps 2 through 5 and earlier inputs are clearly supplied, without fabricated scores',()=>{
 const ui=fixture(),record={id:'one',params:{startStep:2}};const html=ui.fields(record,true);assert.match(html,/Start from Step/);assert.match(html,/value="2" selected/);for(const step of [2,3,4,5])assert.match(html,new RegExp('value="'+step+'"'));assert.match(html,/\.pdf,\.docx,\.txt,\.md,\.json/);
 record.params.startStep=5;record.results={3:{provided:true,sourceWebsite:'https://example.org',documents:[{id:'doc',kind:'business-plan',filename:'<script>bad</script>'}],ideas:[{plan:{sourceDocument:{text:'<img src=x>'}}}]}};
 const provided=ui.providedView(record,3);assert.match(provided,/Provided input/);assert.match(provided,/No BusinessEngine research or agent scores/);assert.match(provided,/&lt;script&gt;/);assert.doesNotMatch(provided,/<script>|<img src=x>/);assert.match(provided,/https:\/\/example.org/);
});
test('later starts require their cumulative inputs and unavailable upload backends cannot be selected',()=>{
 const ui=fixture(),business={id:'two',params:{businessPlanId:'plan',gtmDocumentId:'gtm'}},form={elements:{startStep:{value:'5'}}};assert.equal(ui.read(form,business,true).startStep,5);
 assert.throws(()=>ui.read(form,{id:'missing',params:{}},true),/business plan/);assert.throws(()=>ui.read(form,{id:'missing-gtm',params:{businessPlanId:'plan'}},true),/GTM strategy/);assert.throws(()=>ui.read(form,business,false),/server workspace/);
 assert.match(ui.fields({id:'three',params:{}},false),/value="3" disabled/);
});
