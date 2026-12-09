const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const source=file=>fs.readFileSync(path.join(root,file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const event=(id='event-1',extra={})=>({id,sequence:42,businessId:'project-1',businessName:'Robot factory',runId:'run-1',callId:'call-1',taskKey:'research:3',provider:'gemini',model:'gemini-saved-model',event:'response_received',createdAt:Date.UTC(2026,11,9,12),durationMs:2500,httpStatus:200,inputTokens:100,outputTokens:50,totalTokens:150,endpoint:'https://generativelanguage.googleapis.com/v1beta/models/example:generateContent',details:{kind:'research'},payloadTruncated:false,...extra});

function fixture({configured=true,list=async()=>({logs:[event()],nextCursor:null}),detail=async id=>({log:event(id,{payload:{message:'saved response'}})}),exportFile=async()=>({blob:new Blob(['{"calls":[]}'],{type:'application/json'}),filename:'BusinessEngine-ai-logs-20261209-120000.json'})}={}){
  let current=true,epoch=0,dialogVersion=0,dialogOpen=true,projects=[{id:'project-1',params:{name:'Robot factory'}},{id:'project-2',params:{name:'Other project'}}];
  const nodes=new Map(),calls=[],details=[],dialogs=[],exports=[],downloads=[];
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',value:'',dataset:{},querySelector:node,querySelectorAll:()=>[]});return nodes.get(selector);};
  const context=vm.createContext({window:{},document:{querySelector:node},Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,console,Error,AbortController});
  vm.runInContext(source('ai-logs.js'),context);
  const controller=context.window.AiLogs.create({configured,requestList:async filters=>{calls.push(clone(filters));return list(filters);},requestDetail:async id=>{details.push(id);return detail(id);},requestExport:async(filters,options)=>{exports.push({filters:clone(filters),signal:options.signal});return exportFile(filters,options);},downloadExport:file=>downloads.push(file),getBusinesses:()=>projects,isCurrent:()=>current,showDialog:html=>{dialogVersion++;dialogOpen=true;dialogs.push(html);},closeDialog:()=>{dialogVersion++;dialogOpen=false;},dialogIsOpen:()=>dialogOpen,getDialogVersion:()=>dialogVersion,getEpoch:()=>epoch});
  return {controller,node,calls,details,dialogs,exports,downloads,context,get html(){return node('#app').innerHTML;},mount:options=>controller.mount(node('#app'),options),navigateAway(){current=false;controller.close();node('#app').innerHTML='Another page';},replaceDialog(){dialogVersion++;dialogs.push('Another dialog');},closeDialog(){dialogOpen=false;dialogVersion++;},deleteProject(){projects=[];epoch++;},setEpoch(value){epoch=value;}};
}

test('static demo shows an honest empty log page without making external requests',async()=>{
  const app=fixture({configured:false});await app.mount();
  assert.match(app.html,/AI logs are available in the server workspace/);assert.match(app.html,/static demo does not make external requests/);assert.doesNotMatch(app.html,/Robot factory|data-ai-log=/);assert.equal(app.calls.length,0);
  assert.doesNotMatch(app.html,/id="ai-logs-export"/);await app.controller.exportLogs();assert.equal(app.exports.length,0);
});

test('AI logs route and assets are installed, and opening a project log preserves wizard selection',async()=>{
  const html=source('index.html');assert.match(html,/href="#ai-logs" data-nav="ai-logs"/);assert.match(html,/src="ai-logs\.js(?:\?[^\"]*)?"/);assert.match(html,/href="ai-logs\.css(?:\?[^\"]*)?"/);assert.ok(source('scripts/assets.mjs').includes("'ai-logs.js'"));
  const nodes=new Map(),storage=new Map(),calls=[];
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',style:{},dataset:{},open:false,classList:{toggle(){},add(){},remove(){}},querySelector:node,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;}});return nodes.get(selector);};
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,window:{BUSINESS_ENGINE_API:'/api',scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#ai-logs/robot-factory'},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,fetch:async(url,options)=>{calls.push({url,...options});return {ok:true,status:200,json:async()=>({logs:[],nextCursor:null})};}});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js','ai-logs.js'])run(source(file));
  run(source('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('serverReady=true;selectBusiness("dropshipping");state.activeStep=3;changeRoute();');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run('route'),'ai-logs');assert.equal(run('state.id'),'dropshipping');assert.equal(run('state.activeStep'),3);assert.match(node('#app').innerHTML,/AI communication log/);assert.match(calls[0].url,/businessId=robot-factory/);assert.equal(calls[0].method,'GET');
});

test('event list escapes dynamic values and reports scoped page totals and truncation',async()=>{
  const malicious='<img src=x onerror=alert(1)>';
  const app=fixture({list:async()=>({logs:[event('event-1',{businessName:malicious,model:malicious,provider:malicious,payloadTruncated:true}),event('event-2',{event:'usage_recorded'}),event('event-3',{event:'request_failed',httpStatus:429})],nextCursor:'older-cursor'})});
  await app.mount({businessId:'project-1'});
  assert.equal(app.calls[0].businessId,'project-1');assert.match(app.html,/3 recorded events/);assert.match(app.html,/1 calls on this page/);assert.match(app.html,/150 known usage tokens on this page/);assert.match(app.html,/1 failed events/);assert.match(app.html,/Payload preview/);assert.match(app.html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(app.html,/<img/);assert.match(app.html,/earlier exchanges cannot be reconstructed/);
});

test('filters, task scope, paging and refresh send only the intended read parameters',async()=>{
  let page=0;const app=fixture({list:async()=>({logs:[event('event-'+(++page))],nextCursor:'cursor-'+page})});await app.mount();
  for(const [selector,value] of [['#ai-log-project','project-2'],['#ai-log-provider','munito'],['#ai-log-event','request_failed'],['#ai-log-run','run-2'],['#ai-log-call','call-2'],['#ai-log-task','research:3']])app.node(selector).value=value;
  await app.node('#ai-log-filters').onsubmit({preventDefault(){}});
  assert.deepEqual(app.calls[1],{businessId:'project-2',provider:'munito',event:'request_failed',runId:'run-2',callId:'call-2',taskKey:'research:3',limit:50});
  await app.node('#ai-logs-next').onclick();assert.equal(app.calls[2].cursor,'cursor-2');assert.equal(app.calls[2].businessId,'project-2');
  await app.node('#ai-logs-refresh').onclick();assert.equal(app.calls[3].cursor,undefined);assert.equal(app.calls[3].provider,'munito');
  await app.node('#ai-log-clear').onclick();assert.equal(app.calls[4].businessId,'');assert.equal(app.calls[4].taskKey,'');
});

test('event details show saved payloads safely and can open the full call timeline',async()=>{
  const app=fixture({detail:async id=>({log:event(id,{payloadTruncated:true,payload:{output:'</pre><script>bad()</script>'},details:{code:'incomplete',message:'output limit'}})})});await app.mount();await app.controller.openDetail('event-1');
  assert.deepEqual(app.details,['event-1']);const html=app.dialogs.at(-1);assert.match(html,/Response payload/);assert.match(html,/saved preview is truncated/);assert.match(html,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/Pricing|research:3/);assert.match(html,/HTTP 200 · 2\.5 s/);assert.match(html,/Event metadata/);
  await app.node('#ai-log-call-timeline').onclick();assert.equal(app.calls.at(-1).callId,'call-1');assert.equal(app.calls.at(-1).event,'');assert.equal(app.calls.at(-1).provider,'');
});

test('pending lists cannot replace another route, a new filter or a deleted workspace',async()=>{
  const stale=deferred();const app=fixture({list:async()=>stale.promise});const pending=app.mount();app.navigateAway();stale.resolve({logs:[event()],nextCursor:null});await pending;assert.equal(app.html,'Another page');
  const first=deferred();let index=0;const changed=fixture({list:async()=>++index===1?first.promise:{logs:[event('new-filter')],nextCursor:null}});const old=changed.mount();await changed.node('#ai-log-clear').onclick();first.resolve({logs:[event('old-filter')],nextCursor:null});await old;assert.match(changed.html,/data-ai-log="new-filter"/);assert.doesNotMatch(changed.html,/old-filter/);
  const removed=deferred();const deleted=fixture({list:async()=>removed.promise});const before=deleted.mount({businessId:'project-1'});deleted.deleteProject();deleted.node('#app').innerHTML='Project was deleted';removed.resolve({logs:[event()],nextCursor:null});await before;assert.equal(deleted.html,'Project was deleted');
});

test('pending detail responses cannot overwrite a replacement dialog or a closed dialog',async()=>{
  for(const change of ['replaceDialog','closeDialog','deleteProject','navigateAway']){
    const result=deferred();const app=fixture({detail:async()=>result.promise});await app.mount();const pending=app.controller.openDetail('event-1');app[change]();const count=app.dialogs.length;result.resolve({log:event('event-1',{payload:{private:'old details'}})});await pending;assert.equal(app.dialogs.length,count,change);
  }
});

test('API and malformed payload errors are visible, escaped and retryable without extra AI calls',async()=>{
  let attempts=0;const app=fixture({list:async()=>{if(++attempts===1)throw new Error('Unavailable <script>');return {logs:[],nextCursor:null};}});await app.mount();assert.match(app.html,/Logs could not be loaded/);assert.match(app.html,/Unavailable &lt;script&gt;/);assert.doesNotMatch(app.html,/<script>/);await app.node('#ai-log-retry').onclick();assert.match(app.html,/No recorded events yet/);assert.equal(attempts,2);
  const wrong=fixture({detail:async()=>({log:event('other-event')})});await wrong.mount();await wrong.controller.openDetail('event-1');assert.match(wrong.dialogs.at(-1),/different communication event/);
});

test('same-origin log client encodes identifiers and exposes no unsupported query options',async()=>{
  const calls=[],context=vm.createContext({window:{BUSINESS_ENGINE_API:'/api'},AbortController,Error,TypeError,Map,JSON,encodeURIComponent,setTimeout:()=>0,clearTimeout(){},fetch:async(url,options)=>{calls.push({url,...options});return {ok:true,status:200,json:async()=>url.includes('/ai-logs/')?{log:{id:'event/1'}}:{logs:[],nextCursor:null}};}});
  vm.runInContext(source('server-client.js'),context);
  await context.window.BusinessServer.aiLogs({businessId:'a/b',taskKey:'research:3',provider:'gemini',limit:50,secret:'must-not-send'});
  assert.equal(calls[0].url,'/api/ai-logs?businessId=a%2Fb&provider=gemini&taskKey=research%3A3&limit=50');assert.equal(calls[0].credentials,'same-origin');assert.equal(calls[0].method,'GET');
  await context.window.BusinessServer.aiLog('event/1');assert.equal(calls[1].url,'/api/ai-logs/event%2F1');
});

test('export downloads the latest calls with all steps, independently of list paging or the event filter',async()=>{
  const app=fixture({list:async()=>({logs:[],nextCursor:null})});await app.mount({businessId:'project-1'});
  assert.match(app.html,/Export logs/);assert.match(app.html,/latest 100 calls/);
  for(const [selector,value] of [['#ai-log-project','project-1'],['#ai-log-provider','gemini'],['#ai-log-event','request_failed'],['#ai-log-run','run-1'],['#ai-log-call','call-1'],['#ai-log-task','research:3']])app.node(selector).value=value;
  await app.node('#ai-log-filters').onsubmit({preventDefault(){}});
  await app.node('#ai-logs-export').onclick();
  assert.deepEqual(app.exports[0].filters,{businessId:'project-1',provider:'gemini',runId:'run-1',callId:'call-1',taskKey:'research:3'});
  assert.equal(app.downloads.length,1);assert.equal(app.downloads[0].filename,'BusinessEngine-ai-logs-20261209-120000.json');assert.equal(await app.downloads[0].blob.text(),'{"calls":[]}');assert.equal(app.details.length,0);assert.equal(app.calls.length,2);
});

test('export remains available after a list error and prevents duplicate requests while preparing',async()=>{
  const result=deferred(),app=fixture({list:async()=>{throw new Error('List unavailable');},exportFile:()=>result.promise});await app.mount();
  assert.match(app.html,/Logs could not be loaded/);assert.match(app.html,/Export logs/);
  const pending=app.node('#ai-logs-export').onclick();assert.match(app.html,/id="ai-logs-export" disabled>Preparing export/);
  await app.controller.exportLogs();assert.equal(app.exports.length,1);
  result.resolve({blob:new Blob(['{}']),filename:'BusinessEngine-ai-logs-test.json'});await pending;assert.equal(app.downloads.length,1);assert.doesNotMatch(app.html,/Preparing export/);
});

test('export failures are escaped and retryable without losing applied filters',async()=>{
  let attempts=0;const app=fixture({exportFile:async()=>{if(++attempts===1)throw new Error('Unavailable <script>');return {blob:new Blob(['{}']),filename:'BusinessEngine-ai-logs-retry.json'};}});await app.mount({businessId:'project-1'});
  await app.controller.exportLogs();assert.match(app.html,/Logs could not be exported/);assert.match(app.html,/Unavailable &lt;script&gt;/);assert.doesNotMatch(app.html,/<script>/);assert.equal(app.downloads.length,0);
  await app.node('#ai-logs-export-retry').onclick();assert.equal(app.downloads.length,1);assert.deepEqual(app.exports.map(item=>item.filters),[{businessId:'project-1'},{businessId:'project-1'}]);assert.doesNotMatch(app.html,/Logs could not be exported/);
});

test('pending exports cannot download data after navigation, filter changes, project deletion or a workspace change',async()=>{
  for(const change of ['route','filters','delete','workspace']){
    const result=deferred(),app=fixture({exportFile:()=>result.promise});await app.mount({businessId:'project-1'});const pending=app.controller.exportLogs();
    if(change==='route')app.navigateAway();
    else if(change==='filters')await app.node('#ai-log-clear').onclick();
    else if(change==='delete')app.deleteProject();
    else app.setEpoch(1);
    result.resolve({blob:new Blob(['{}']),filename:'BusinessEngine-ai-logs-stale.json'});await pending;assert.equal(app.downloads.length,0,change);
    if(['route','filters'].includes(change))assert.equal(app.exports[0].signal.aborted,true,change);
  }
});

test('the browser export helper saves a Blob as an attachment and releases its object URL',()=>{
  const urls=[],revoked=[],clicked=[],timers=[],attached=[];
  const context=vm.createContext({window:{},URL:{createObjectURL:blob=>{urls.push(blob);return 'blob:local-export';},revokeObjectURL:url=>revoked.push(url)},document:{createElement:()=>({click(){clicked.push({href:this.href,download:this.download});},remove(){attached.pop();}}),body:{append:node=>attached.push(node)}},setTimeout:fn=>timers.push(fn),Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,Error});
  vm.runInContext(source('ai-logs.js'),context);const blob=new Blob(['{}']);context.window.AiLogs.saveExport({blob,filename:'BusinessEngine-ai-logs-test.json'});
  assert.deepEqual(urls,[blob]);assert.deepEqual(clicked,[{href:'blob:local-export',download:'BusinessEngine-ai-logs-test.json'}]);assert.equal(attached.length,0);timers[0]();assert.deepEqual(revoked,['blob:local-export']);
});

test('same-origin export client downloads a Blob with a safe filename, ignoring event and pagination inputs',async()=>{
  const calls=[],blob=new Blob(['{"calls":[{"callId":"call-1"}]}'],{type:'application/json'});
  const context=vm.createContext({window:{BUSINESS_ENGINE_API:'/api'},AbortController,Error,TypeError,Map,JSON,Date,encodeURIComponent,decodeURIComponent,setTimeout:()=>0,clearTimeout(){},fetch:async(url,options)=>{calls.push({url,...options});return {ok:true,status:200,headers:new Headers({'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="BusinessEngine-ai-logs-20261209-120000.json"'}),blob:async()=>blob,json:async()=>{throw new Error('The file must not be parsed in the browser.');}};}});
  vm.runInContext(source('server-client.js'),context);
  const result=await context.window.BusinessServer.exportAiLogs({businessId:'a/b',provider:'gemini',runId:'run-1',callId:'call-1',taskKey:'research:3',event:'request_failed',cursor:'old',limit:1,ownerId:'other'});
  assert.equal(calls[0].url,'/api/ai-logs/export?businessId=a%2Fb&runId=run-1&provider=gemini&callId=call-1&taskKey=research%3A3');assert.equal(calls[0].method,'GET');assert.equal(calls[0].credentials,'same-origin');assert.equal(calls[0].cache,'no-store');assert.equal(calls[0].redirect,'error');assert.equal(result.blob,blob);assert.equal(result.filename,'BusinessEngine-ai-logs-20261209-120000.json');
});

test('export client rejects foreign origins, unexpected formats and API failures, and sanitizes filenames',async()=>{
  function client({base='/api',handler}){const context=vm.createContext({window:{BUSINESS_ENGINE_API:base},AbortController,Error,TypeError,Map,JSON,Date,Uint8Array,TextDecoder,encodeURIComponent,decodeURIComponent,setTimeout:()=>0,clearTimeout(){},fetch:handler});vm.runInContext(source('server-client.js'),context);return context.window.BusinessServer;}
  for(const base of ['https://other.example/api','//other.example/api'])await assert.rejects(client({base,handler:()=>{throw new Error('Must not fetch');}}).exportAiLogs(),/own origin/);
  await assert.rejects(client({handler:async()=>new Response('not-json',{headers:{'Content-Type':'text/html'}})}).exportAiLogs(),/unexpected export format/);
  await assert.rejects(client({handler:async()=>new Response('{"error":"Sign in again"}',{status:401,headers:{'Content-Type':'application/json'}})}).exportAiLogs(),error=>error.status===401&&error.message==='Sign in again');
  await assert.rejects(client({handler:async()=>new Response('x'.repeat(10000),{status:500})}).exportAiLogs(),/could not be prepared/);
  const file=await client({handler:async()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="../../private.html"'}})}).exportAiLogs();assert.match(file.filename,/^BusinessEngine-ai-logs-[A-Za-z0-9._-]+\.json$/);assert.equal(file.filename.includes('private'),false);
});
