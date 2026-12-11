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

test('local archive keeps results and moves the record to a paused, persistent state; restore does not resume it',async()=>{
 const app=fixture();
 app.run('selectBusiness("robot-factory");state.results={1:{ideas:[{id:1,name:"Saved idea"}],selectedIds:[1]}};state.phases[0].status="running";state.phases[0].started=Date.now()-1000;');
 const before=app.json('state.results');
 await app.run('archiveBusiness("robot-factory")');
 const archived=app.json('portfolio.businesses.find(b=>b.id==="robot-factory")');
 assert.ok(archived.archivedAt);assert.equal(archived.phases[0].status,'paused');assert.deepEqual(archived.results,before);
 assert.equal(app.json('portfolio.businesses').length,3);
 app.run('selectBusiness("robot-factory");runPhase(0)');assert.match(app.run('window.lastToast'),/Restore/);
 await app.run('archiveBusiness("robot-factory")');
 const restored=app.json('portfolio.businesses.find(b=>b.id==="robot-factory")');assert.equal(restored.archivedAt,null);assert.equal(restored.phases[0].status,'paused');assert.deepEqual(restored.results,before);
 const reloaded=fixture({initialStorage:app.stored()});assert.equal(reloaded.json('portfolio.businesses.find(b=>b.id==="robot-factory").archivedAt'),null);
});

test('server archive sends the selected project revision and preserves local state when rejected',async()=>{
 const app=fixture({configured:true,fetchHandler:()=>response({error:'This project changed.'},409)});
 const before=app.json('portfolio.businesses');
 await app.run('archiveBusiness("robot-factory")');
 assert.equal(app.calls.length,1);assert.equal(app.calls[0].url,'/api/businesses/robot-factory/archive');assert.deepEqual(app.calls[0].body,{archived:true,expectedRevision:7});
 assert.deepEqual(app.json('portfolio.businesses'),before);
});
