const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));

function harness(configured, fetchHandler, publicDemo=false) {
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
    window: {BUSINESS_ENGINE_API: configured ? '/api' : null, BUSINESS_ENGINE_DEMO:publicDemo, scrollTo() {}},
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


const demo=()=>{const app=harness(false,()=>{throw Error('Demo must not fetch');});app.run('download=(content,name,type)=>window.lastDownload={content,name,type};');return app;};
test('new demo runs one or ten B2B AI ideas through every stage with annual tiers and synthetic pilot outcomes',async()=>{
 const {generateStage}=await import('../server/engine.mjs');const {validateSchema}=await import('../server/openai-client.mjs');const {forgeVentureSchema}=await import('../server/forge-policy.mjs');
 for(const count of [1,10]){const app=demo();app.run('newBusiness();state.created=true;state.params.planCount='+count+';state.params.name="Synthetic owned procurement AI";state.params.industry="B2B procurement";');const record=app.json('state');
 for(let stage=1;stage<=4;stage++){app.run('state.activeStep='+stage+';runPhase('+(stage-1)+')');app.advance(25001);app.run('tick()');assert.equal(app.run('state.phases['+(stage-1)+'].status'),'complete');const ideas=app.json('rankedIdeas('+stage+',true)');assert.equal(ideas.length,count===1?1:[10,6,4,2][stage-1]);const output=generateStage(record,stage);assert.deepEqual(ideas,output.ideas);record.results=record.results||{};record.results[stage]=output;for(const idea of ideas){validateSchema(idea.forgeVenture,forgeVentureSchema);assert.equal(idea.monthlyCash,null);}const html=app.run('demoPhaseView()');assert.doesNotMatch(html,/preorders|email sequences|Instagram|newsletter/i);assert.match(html,/paid pilot/i);}
 const final=app.json('rankedIdeas(4)[0]');assert.equal(final.preorders,undefined);assert.equal(final.pilotDemo.grossReceiptsEur-final.pilotDemo.refundsEur,final.pilotDemo.netPilotReceiptsEur);assert.equal(final.pilotDemo.referralEligibleEur,final.forgeVenture.paidPilot.grossPriceEur/2);app.run('demoShowIdea('+final.id+',4)');assert.match(app.run('window.lastDialog'),/three annual|Starter/i);assert.doesNotMatch(app.run('window.lastDialog'),/ROI =|NaN|Infinity|preorders/i);app.run('exportCSV(4)');assert.match(app.run('window.lastDownload.content'),/Demo refunds EUR/);assert.doesNotMatch(app.run('window.lastDownload.content'),/Preorder|Newsletter/);const html=app.run('window.AgentEvaluations.render(evaluationPayload(4,'+final.id+'))');assert.match(html,/guarantee-closed/);assert.doesNotMatch(html,/preorders|Instagram|newsletter/i);assert.equal(app.calls.length,0);}
});

test('visitors can add current demo examples without rewriting older examples or drafts; private workspaces cannot use this action',()=>{
 const app=harness(false,()=>{throw Error('No API call allowed');},true);app.run('portfolio.businesses=JSON.parse(JSON.stringify(window.LEGACY_DEMO_TRANSLATIONS));portfolio.businesses.push({...freshState(),id:"visitor-draft"});');const before=app.json('portfolio.businesses');assert.equal(app.run('needsCurrentForgeDemo()'),true);app.run('loadCurrentForgeDemo()');assert.equal(app.run('portfolio.businesses.length'),6+1);for(const b of before)assert.deepEqual(app.json('portfolio.businesses.find(b=>b.id==='+JSON.stringify(b.id)+')'),b);assert.equal(app.run('needsCurrentForgeDemo()'),false);app.run('loadCurrentForgeDemo()');assert.equal(app.run('portfolio.businesses.length'),7);assert.equal(app.calls.length,0);
 const privateApp=demo(),privateBefore=privateApp.json('portfolio.businesses');privateApp.run('loadCurrentForgeDemo()');assert.deepEqual(privateApp.json('portfolio.businesses'),privateBefore);
});
