const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>clone(data)});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};

function fixture({configured=false,fetchHandler,initialStorage={}}={}){
  const nodes=new Map(),calls=[],storage=new Map(Object.entries(initialStorage));
  const node=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',dataset:{},style:{},open:false,
      classList:{add(){},remove(){},toggle(){}},setAttribute(){},removeAttribute(){},addEventListener(){},
      querySelector:node,querySelectorAll:()=>[],close(){this.open=false;},showModal(){this.open=true;}});
    return nodes.get(selector);
  };
  const context=vm.createContext({console,Date,Intl,JSON,Number,String,Math,Array,Object,Map,Set,URL,Error,TypeError,AbortController,
    window:{BUSINESS_ENGINE_API:configured?'/api':null,scrollTo(){}},document:{querySelector:node,querySelectorAll:()=>[]},location:{hash:'#businesses'},
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    fetch:async(url,options)=>{
      calls.push({url,method:options.method,body:options.body===undefined?undefined:JSON.parse(options.body)});
      if(!fetchHandler)throw new Error('Unexpected API request');
      return fetchHandler(url,options);
    }});
  const run=code=>vm.runInContext(code,context);
  for(const file of ['agents.js','business-data.js','evaluations.js','server-client.js'])run(read(file));
  const source=read('app.js'),boundary="\n$('#help-button').onclick=help;";
  assert.ok(source.includes(boundary),'App initialization boundary must remain identifiable');
  run(source.split(boundary)[0]);
  run('render=()=>{};toast=message=>window.lastToast=message;showDialog=html=>{window.lastDialog=html;$("#detail-dialog").showModal();};serverReady=true;');
  if(configured)run('portfolio.businesses.forEach(record=>record.revision=7)');
  return {run,node,calls,context,json:expression=>JSON.parse(run(`JSON.stringify(${expression})`)),stored:()=>Object.fromEntries(storage)};
}

test('delete opens an escaped project-specific confirmation and cancel preserves the workspace',async()=>{
  const app=fixture();
  app.run('selectBusiness("robot-factory");state.params.name="Robot <img src=x onerror=alert(1)>";persist()');
  const before=app.json('portfolio'),stored=app.stored();
  app.run('deleteBusiness("robot-factory")');
  assert.match(app.run('window.lastDialog'),/Robot &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(app.run('window.lastDialog'),/<img/);
  assert.match(app.run('window.lastDialog'),/confirm-delete-project/);
  assert.deepEqual(app.json('portfolio'),before,'Opening confirmation must not delete or update any project');
  assert.deepEqual(app.stored(),stored);
  await app.node('#cancel-delete-project').onclick();
  assert.equal(app.node('#detail-dialog').open,false);
  assert.deepEqual(app.json('portfolio'),before);
  assert.equal(app.calls.length,0);
});

test('deleting the last browser project returns to My business and an empty reload stays empty',async()=>{
  const app=fixture();
  app.run('selectBusiness("robot-factory");portfolio.businesses=[state];route="business";persist();deleteBusiness(state.id)');
  assert.equal(app.run('portfolio.businesses.length'),1);
  await app.node('#confirm-delete-project').onclick();
  assert.deepEqual(app.json('portfolio.businesses'),[]);
  assert.equal(app.run('portfolio.activeId'),null);
  assert.match(app.run('location.hash'),/^#?businesses$/);
  const fresh=fixture({initialStorage:app.stored()});
  assert.deepEqual(fresh.json('portfolio.businesses'),[],'Reload must not recreate the three example projects after intentional deletion');
  assert.equal(fresh.run('portfolio.activeId'),null);
  assert.equal(fresh.run('state.created'),false);
  assert.equal(app.calls.length,0);
});

test('deleting another project preserves an unrelated unsaved draft and the remaining projects',async()=>{
  const app=fixture();
  const remaining=app.json('portfolio.businesses.filter(record=>record.id!=="dropshipping")');
  app.run('newBusiness();route="project";state.params.name="Unsaved robot research";state.params.notes="Keep this draft text";persist()');
  const draftId=app.run('state.id'),draftParams=app.json('state.params');
  app.run('deleteBusiness("dropshipping")');
  await app.node('#confirm-delete-project').onclick();
  assert.deepEqual(app.json('portfolio.businesses'),remaining);
  assert.equal(app.run('state.id'),draftId);
  assert.equal(app.run('portfolio.draft.id'),draftId);
  assert.deepEqual(app.json('portfolio.draft.params'),draftParams);
  const fresh=fixture({initialStorage:app.stored()});
  assert.equal(fresh.run('portfolio.draft.id'),draftId);
  assert.deepEqual(fresh.json('portfolio.draft.params'),draftParams);
});

test('server deletion waits for confirmation and authoritative success and sends the displayed revision',async()=>{
  const gate=deferred();
  const app=fixture({configured:true,fetchHandler:()=>gate.promise});
  app.run('selectBusiness("robot-factory");route="business"');
  const before=app.json('portfolio.businesses');
  app.run('deleteBusiness("robot-factory")');
  assert.equal(app.calls.length,0,'Opening confirmation must not send DELETE');
  const pending=app.node('#confirm-delete-project').onclick();
  assert.equal(app.calls.length,1);
  assert.equal(app.calls[0].method,'DELETE');
  assert.equal(app.calls[0].url,'/api/businesses/robot-factory');
  assert.deepEqual(app.calls[0].body,{expectedRevision:7});
  assert.deepEqual(app.json('portfolio.businesses'),before,'A pending request must leave the project visible');
  gate.resolve(response({deletedId:'robot-factory'}));
  await pending;
  assert.deepEqual(app.json('portfolio.businesses.map(record=>record.id)'),before.filter(record=>record.id!=='robot-factory').map(record=>record.id));
  assert.match(app.run('location.hash'),/^#?businesses$/);
  assert.notEqual(app.run('portfolio.activeId'),'robot-factory','The removed project cannot remain active');
});

test('server delete cancel sends no request',async()=>{
  const app=fixture({configured:true,fetchHandler:()=>{throw new Error('Cancel must not send a request');}});
  const before=app.json('portfolio');
  app.run('deleteBusiness("robot-factory")');
  await app.node('#cancel-delete-project').onclick();
  assert.equal(app.calls.length,0);
  assert.deepEqual(app.json('portfolio'),before);
});

for(const failure of ['conflict','network','wrong confirmation','missing confirmation']){
  test(`failed server deletion preserves all local projects and drafts: ${failure}`,async()=>{
    const app=fixture({configured:true,fetchHandler:async()=>{
      if(failure==='conflict')return response({error:'The project changed elsewhere.'},409);
      if(failure==='network')throw new TypeError('Network unavailable');
      return response(failure==='wrong confirmation'?{deletedId:'some-other-project'}:{});
    }});
    app.run('newBusiness();route="project";state.params.name="Keep unrelated draft";persist()');
    const before=app.json('portfolio'),stored=app.stored();
    app.run('deleteBusiness("robot-factory")');
    await app.node('#confirm-delete-project').onclick();
    assert.equal(app.calls.length,1);
    assert.deepEqual(app.json('portfolio'),before);
    assert.deepEqual(app.stored(),stored);
    assert.ok(app.run('window.lastToast||window.lastDialog'),'Failure must have visible feedback');
  });
}

test('an older in-flight workspace response cannot restore a project deleted after the poll began',async()=>{
  const gate=deferred();
  const app=fixture({configured:true,fetchHandler:async(url)=>{
    if(url==='/api/workspace')return gate.promise;
    if(url==='/api/businesses/robot-factory')return response({deletedId:'robot-factory'});
    throw new Error('Unexpected request: '+url);
  }});
  app.run('selectBusiness("robot-factory");route="business"');
  const stale=app.json('portfolio.businesses');
  const poll=app.run('refreshServerWorkspace()');
  assert.equal(app.calls[0].url,'/api/workspace');
  app.run('deleteBusiness("robot-factory")');
  await app.node('#confirm-delete-project').onclick();
  assert.equal(app.run('portfolio.businesses.some(record=>record.id==="robot-factory")'),false);
  gate.resolve(response({businesses:stale}));
  await poll;
  assert.equal(app.run('portfolio.businesses.some(record=>record.id==="robot-factory")'),false,'A stale GET must not resurrect a successfully deleted project');
  const fresh=fixture({initialStorage:app.stored()});
  assert.equal(fresh.run('portfolio.businesses.some(record=>record.id==="robot-factory")'),false);
});

test('deleting a project invalidates pending ratings even when its ID and revision are reused',async()=>{
  const oldResponse=deferred(),freshResponse=deferred();
  let evaluationRequests=0;
  const app=fixture({configured:true,fetchHandler:async(url,options)=>{
    if(url==='/api/businesses/robot-factory'&&options.method==='DELETE')return response({deletedId:'robot-factory'});
    if(url==='/api/businesses/robot-factory/evaluations/1/1')return ++evaluationRequests===1?oldResponse.promise:freshResponse.promise;
    throw new Error('Unexpected request: '+url);
  }});
  app.run('window.evaluationBusiness={id:"robot-factory",revision:7}');
  const oldLoad=app.run('window.BusinessServer.loadEvaluation(window.evaluationBusiness,1,1)');
  assert.equal(evaluationRequests,1);
  await app.run('window.BusinessServer.deleteProject("robot-factory",7)');

  // A newly created project can have the same ID and revision as the old one.
  const freshLoad=app.run('window.BusinessServer.loadEvaluation({id:"robot-factory",revision:7},1,1)');
  assert.equal(evaluationRequests,2,'A fresh project must not reuse the deleted project’s pending request');
  oldResponse.resolve(response({ratings:[{id:'technical',score:11,reasoning:'Deleted project assessment'}],provider:'simulation'}));
  await oldLoad;
  assert.equal(app.run('window.BusinessServer.savedEvaluation(window.evaluationBusiness,1,1)'),undefined,'The late old response must not repopulate the ratings cache');

  const joinedFreshLoad=app.run('window.BusinessServer.loadEvaluation(window.evaluationBusiness,1,1)');
  assert.equal(evaluationRequests,2,'The old request cleanup must preserve the new project’s pending request');
  freshResponse.resolve(response({ratings:[{id:'technical',score:92,reasoning:'Fresh project assessment'}],provider:'simulation'}));
  await Promise.all([freshLoad,joinedFreshLoad]);
  assert.equal(app.run('window.BusinessServer.savedEvaluation(window.evaluationBusiness,1,1).ratings[0].reasoning'),'Fresh project assessment');
});
