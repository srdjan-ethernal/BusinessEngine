const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));

function harness(configured, fetchHandler) {
  let now = Date.UTC(2026, 10, 29, 12);
  const calls = [], nodes = new Map(), storage = new Map();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      innerHTML: '', textContent: '', style: {}, dataset: {}, open: false,
      classList: {add() {}, remove() {}, toggle() {}},
      querySelector: node, querySelectorAll: () => [],
      setAttribute() {}, removeAttribute() {}, addEventListener() {},
      close() {this.open = false;}, showModal() {this.open = true;}
    });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    Date: Clock, Intl, JSON, Number, String, Math, Array, Object, Map, Set,
    console, Error, TypeError, AbortController,
    window: {BUSINESS_ENGINE_API: configured ? '/api' : null, scrollTo() {}},
    document: {querySelector: node, querySelectorAll: () => []},
    location: {hash: '#businesses'},
    localStorage: {getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value)},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0,
    fetch: async (url, options) => {
      calls.push({url, ...options, body: options.body && JSON.parse(options.body)});
      return fetchHandler(url, options);
    }
  });
  const run = code => vm.runInContext(code, context);
  for (const file of ['agents.js', 'business-data.js', 'evaluations.js', 'server-client.js']) run(source(file));
  run(source('app.js').split("\n$('#help-button').onclick=help;")[0]);
  run('render=()=>{};toast=message=>window.lastToast=message;showDialog=html=>window.lastDialog=html;');
  return {run, calls, context, node, advance: milliseconds => {now += milliseconds;}, json: expression => JSON.parse(run(`JSON.stringify(${expression})`))};
}
function response(data, status = 200) {return {ok: status >= 200 && status < 300, status, json: async () => clone(data)};}

test('pilot binary downloads stay same-origin, retain the saved revision and surface JSON failures',async()=>{
 const app=harness(true,async()=>new Response('%PDF-fixture',{headers:{'Content-Type':'application/pdf'}}));
 const file=await app.run('window.BusinessServer.forgePilotFile("project", "pilot", "pdf", 7)');assert.equal(Buffer.from(file.bytes).toString(),'%PDF-fixture');assert.equal(file.contentType,'application/pdf');assert.equal(app.calls.at(-1).url,'/api/businesses/project/forge/pilots/pilot/pdf?revision=7');assert.equal(app.calls.at(-1).credentials,'same-origin');
 await app.run('window.BusinessServer.forgePilotFile("project", "pilot", "pdf", 7, 12)');assert.equal(app.calls.at(-1).url,'/api/businesses/project/forge/pilots/pilot/pdf?revision=7&salesRevision=12');assert.throws(()=>app.run('window.BusinessServer.forgePilotFile("project", "pilot", "pdf", 7, -1)'));
 assert.throws(()=>app.run('window.BusinessServer.forgePilotFile("project", "pilot", "unsafe", 7)'));
 const failed=harness(true,async()=>new Response(JSON.stringify({error:'The pilot ledger changed.'}),{status:409,headers:{'Content-Type':'application/json'}}));await assert.rejects(failed.run('window.BusinessServer.forgePilotFile("project", "pilot", "export", 7)'),/ledger changed/);
});

test('static mode starts without API requests and keeps browser simulation', () => {
  const app = harness(false, () => {throw new Error('Static mode must not fetch');});
  assert.equal(app.run('window.BusinessServer.configured'), false);
  assert.equal(app.run('serverConfigured'), false);
  app.run('selectBusiness("amazon-referrals");runPhase(0)');
  app.advance(18001);
  app.run('tick()');
  assert.equal(app.run('state.phases[0].status'), 'complete');
  assert.equal(app.calls.length, 0);
});

test('comparative pilot links select the intended project and malformed/foreign project links retain existing route guards',()=>{
 const app=harness(false,()=>{throw Error('Static navigation cannot fetch');});
 app.run('location.hash="#pilots/robot-factory";changeRoute()');assert.equal(app.run('route'),'pilots');assert.equal(app.run('state.id'),'robot-factory');
 app.run('location.hash="#pilots/unknown-project";changeRoute()');assert.equal(app.run('route'),'businesses');assert.match(app.run('window.lastToast'),/not found/);assert.equal(app.calls.length,0);
});

test('knowledge links select their own project and a missing project never falls through to another workspace',()=>{
 const app=harness(false,()=>{throw Error('Static navigation cannot fetch');});
 app.run('location.hash="#knowledge/robot-factory";changeRoute()');assert.equal(app.run('route'),'knowledge');assert.equal(app.run('state.id'),'robot-factory');
 app.run('location.hash="#knowledge/missing-project";changeRoute()');assert.equal(app.run('route'),'businesses');assert.equal(app.calls.length,0);
});

test('research preflight blocks only the selected research action and never starts a job on a failed read',async()=>{
 const app=harness(true,()=>{throw Error('Unexpected network request');});
 app.run(`selectBusiness('amazon-referrals');state.created=true;serverReady=true;serverCapabilities={pmf:{provider:'simulation',ready:true},operations:{enabled:true}};window.started=[];serverMutation=async action=>{try{await action();}catch(error){window.preflightError=error.message;}};window.BusinessServer.stage=async(...args)=>window.started.push(args);`);
 app.run(`window.BusinessServer.projectOperations=async()=>({readiness:{actions:[{id:'research-1',state:'blocked',checks:[{ok:false,detail:'Project cap reached.'}]},{id:'send-email',state:'blocked',checks:[]}]}});`);
 await app.run('runPhase(0)');assert.equal(app.run('window.started.length'),0);assert.equal(app.run('window.preflightError'),'Project cap reached.');
 app.run(`window.BusinessServer.projectOperations=async()=>({readiness:{actions:[{id:'research-1',state:'ready',checks:[]},{id:'send-email',state:'blocked',checks:[]},{id:'publish-social',state:'blocked',checks:[]}]}});`);
 await app.run('runPhase(0)');assert.equal(app.run('window.started.length'),1);assert.equal(app.run('window.started[0][0]'),'amazon-referrals');
 app.run(`window.BusinessServer.projectOperations=async()=>{throw Error('Server unavailable');};`);await app.run('runPhase(0)');assert.equal(app.run('window.started.length'),1);assert.equal(app.run('window.preflightError'),'Server unavailable');
});

test('configured mode imports once and then trusts canonical server records', async () => {
  let imported = false, canonical;
  const app = harness(true, async (url, options) => {
    if (url === '/api/config') return response({mode: 'server', provider: 'simulation', durations: [18, 20, 24, 22]});
    if (url === '/api/import') {
      imported = true;
      const record = JSON.parse(options.body).businesses[0];
      canonical = {...record, revision: 4, results: {}};
      return response({businesses: [canonical]});
    }
    if (url === '/api/workspace') return response({businesses: imported ? [canonical] : []});
    throw new Error('Unexpected request: ' + url);
  });
  await app.run('bootServer()');
  assert.equal(app.run('serverReady'), true);
  assert.equal(app.run('portfolio.businesses.length'), 1);
  assert.equal(app.run('state.revision'), 4);
  assert.equal(app.run('PHASES[0].demo'), 18);
  assert.equal(app.calls.filter(call => call.url === '/api/import').length, 1);
  await app.run('refreshServerWorkspace()');
  assert.equal(app.calls.filter(call => call.url === '/api/import').length, 1);
});

test('a missing configured backend blocks startup and preserves the browser copy', async () => {
  const app = harness(true, async () => {throw new TypeError('Network unavailable');});
  const original = app.json('portfolio.businesses');
  await app.run('bootServer()');
  assert.equal(app.run('serverReady'), false);
  assert.deepEqual(app.json('portfolio.businesses'), original);
  assert.match(app.node('#app').innerHTML, /Try again/);
  await app.run('runPhase(0)');
  assert.equal(app.run('state.phases[0].status'), 'idle');
  assert.equal(app.calls.length, 1, 'A failed configured server must not silently start a browser job');
});

test('server jobs complete only after an authoritative update; saved rankings and reasoning are used', async () => {
  let canonical, fail = false;
  const app = harness(true, async (url, options) => {
    if (fail) return response({error: 'The project changed elsewhere.'}, 409);
    if (url.endsWith('/stages/1/start')) {
      canonical.phases[0] = {status: 'running', elapsed: 0, started: Date.UTC(2026, 10, 29, 12)};
      canonical.revision++;
      return response({business: canonical});
    }
    if (url === '/api/workspace') return response({businesses: [canonical]});
    if (url.includes('/evaluations/')) return response({ratings: [{id: 'technical', score: 91, reasoning: '<Saved server reasoning>', evidence: ['Saved evidence'], next: 'Saved next step'}], provider: 'simulation', generatedAt: 123});
    throw new Error('Unexpected request: ' + url + ' ' + options.method);
  });
  canonical = app.json('portfolio.businesses.find(b=>b.id==="amazon-referrals")');
  canonical.revision = 1;
  canonical.results = {};
  app.context.canonical = clone(canonical);
  app.run('serverReady=true;mergeServerWorkspace({businesses:[canonical]},true);state.activeStep=1');
  await app.run('runPhase(0)');
  assert.equal(app.run('state.phases[0].status'), 'running');
  app.advance(60000);
  app.run('tick()');
  assert.equal(app.run('state.phases[0].status'), 'running', 'Browser time cannot complete a server job');
  canonical.phases[0] = {status: 'complete', elapsed: 18000, started: 0};
  canonical.revision++;
  canonical.results[1] = {ideas: [{id: 7, name: 'Persisted choice', score: 91}, {id: 8, name: 'Eliminated choice', score: 88}], selectedIds: [7], provider: 'simulation'};
  await app.run('refreshServerWorkspace()');
  assert.equal(app.run('state.phases[0].status'), 'complete');
  assert.deepEqual(app.json('rankedIdeas(1).map(x=>x.id)'), [7]);
  assert.deepEqual(app.json('rankedIdeas(1,true).map(x=>x.id)'), [7, 8]);
  await app.run('window.BusinessServer.loadEvaluation(state,1,7)');
  assert.equal(app.run('evaluationPayload(1,7).ratings[0].reasoning'), '<Saved server reasoning>');
  const html = app.run('window.AgentEvaluations.render(evaluationPayload(1,7))');
  assert.match(html, /&lt;Saved server reasoning&gt;/);
  assert.match(html, /Saved evidence/);
  assert.match(html, /saved server evaluation snapshot/);
  assert.doesNotMatch(html, /convincing but unsupported|simulated score indicates/);
  fail = true;
  const before = app.json('state');
  await app.run('window.lastDialog="";runPhase(1)');
  assert.deepEqual(app.json('state'), before, 'A rejected mutation leaves authoritative data unchanged');
  assert.match(app.run('window.lastDialog'), /Reload latest/);
});

test('the real SQLite API supports frontend create, all four stages, stored evaluations and a fresh browser', async () => {
  const [{createApi}, {openSqliteDatabase}, {generateStage}] = await Promise.all([
    import(pathToFileURL(path.join(root, 'server/api.mjs')).href),
    import(pathToFileURL(path.join(root, 'server/sqlite.mjs')).href),
    import(pathToFileURL(path.join(root, 'server/engine.mjs')).href)
  ]);
  const db = openSqliteDatabase(':memory:');
  let clock = Date.UTC(2026, 10, 29, 12);
  const api = createApi({db, engine: generateStage, now: () => clock, durations: [10, 10, 10, 10]});
  const actualFetch = (url, options) => api.fetch(new Request('https://engine.test' + url, options), 'frontend-test-owner');
  try {
    const app = harness(true, actualFetch);
    await app.run('bootServer()');
    assert.equal(app.run('serverReady'), true, app.run('serverFailure'));
    assert.equal(app.run('portfolio.businesses.length'), 3);
    app.run('newBusiness()');
    await app.run('applyParams({...state.params,name:"Persisted robotics pilot",advantages:"Engineering team",notes:"A bounded pilot project"},true,false)');
    assert.equal(app.run('state.revision'), 1);
    const id = app.run('state.id');
    for (let stage = 1; stage <= 4; stage++) {
      await app.run(`runPhase(${stage - 1})`);
      assert.equal(app.run(`state.phases[${stage - 1}].status`), 'running', app.run('window.lastToast'));
      clock += 11;
      await app.run('refreshServerWorkspace()');
      assert.equal(app.run(`state.phases[${stage - 1}].status`), 'complete');
      assert.equal(app.run(`rankedIdeas(${stage},true).length`), [10, 6, 4, 2][stage - 1]);
      assert.equal(app.run(`rankedIdeas(${stage}).length`), [6, 4, 2, 2][stage - 1]);
    }
    const idea = app.run('rankedIdeas(4)[0].id');
    await app.run(`window.BusinessServer.loadEvaluation(state,4,${idea})`);
    const saved = app.json(`evaluationPayload(4,${idea}).ratings`);
    assert.equal(saved.length, app.run('window.AGENTS.length'));
    assert.ok(saved.every(rating => !['robotics','government'].includes(rating.id)));
    assert.ok(saved.every(rating => rating.reasoning && rating.evidence.length && rating.next));
    assert.ok(saved.every(rating => rating.provider === 'simulation'));
    await app.run('launchBusiness()');
    assert.equal(app.run('state.meta.status'), 'active');
    const freshBrowser = harness(true, actualFetch);
    await freshBrowser.run('bootServer()');
    freshBrowser.run(`selectBusiness(${JSON.stringify(id)})`);
    assert.equal(freshBrowser.run('completedCount()'), 4);
    assert.equal(freshBrowser.run('state.meta.status'), 'active');
    await freshBrowser.run(`window.BusinessServer.loadEvaluation(state,4,${idea})`);
    assert.deepEqual(freshBrowser.json(`evaluationPayload(4,${idea}).ratings`), saved);
    assert.equal(freshBrowser.calls.filter(call => call.url === '/api/import').length, 0);
  } finally {db.close();}
});

test('custom-industry and ideation simulations retain browser and server parity across the funnel',async()=>{
  const {generateStage}=await import(pathToFileURL(path.join(root,'server/engine.mjs')).href);
  for(const settings of [
    {industry:'Ocean cleanup services',innovationLevel:'standard',ideaDiversity:'balanced'},
    {industry:'Ocean cleanup services',innovationLevel:'breakthrough',ideaDiversity:'wide'},
    {industry:'ROBOTICS AND AUTOMATION',innovationLevel:'incremental',ideaDiversity:'concentrated'}
  ]){
    const app=harness(false,()=>{throw new Error('Static simulation must not call an API');});
    app.run(`newBusiness();applyParams({...state.params,name:'Custom industry test',region:'Europe',capital:80000,advantages:'Qualified delivery team',notes:'Customer discovery first',...${JSON.stringify(settings)}},true,false)`);
    const record=app.json('state'),browserIdeas=app.json('allIdeas()'),serverFirst=generateStage(record,1);
    const browserById=new Map(browserIdeas.map(idea=>[idea.id,idea]));
    for(const idea of serverFirst.ideas){
      const browser=browserById.get(idea.id);
      for(const field of ['name','icp','price','investment','monthlyCash','score','gtmScore','marketingScore','salesScore'])assert.equal(idea[field],browser[field],`${field} parity for ${settings.industry}/${settings.innovationLevel}/${settings.ideaDiversity}`);
    }
    if(settings.industry==='Ocean cleanup services'){
      assert.equal(app.run('ideaContext().kind'),'custom');
      assert.doesNotMatch(browserIdeas.map(idea=>idea.name).join(' '),/Robotic cell|Palletizing|Welding|Robot-as-a-Service/i);
    }
    for(const stage of [1,2,3,4])assert.deepEqual(generateStage(record,stage).selectedIds,app.json(`rankedIdeas(${stage}).map(idea=>idea.id)`),`Stage ${stage} rankings must agree for custom ideation`);
  }
});
