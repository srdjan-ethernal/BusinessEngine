const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function fixture(){
  const context=vm.createContext({window:{},URL,console});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../evaluations.js'),'utf8'),context);
  return context.window.AgentEvaluations;
}
const ratings=[
  {id:'risk',name:'Risk reviewer',role:'Downside',category:'Operations',score:30,reasoning:'Delivery assumptions are weak.',evidence:['No delivery pilot'],next:'Test installation time',provider:'gemini',model:'saved-model',sourceIds:['S1']},
  {id:'market',name:'Market reviewer',role:'Market',category:'Product',score:90,reasoning:'The buyer segment is reachable.',evidence:['List of reachable buyers'],next:'Interview buyers',provider:'gemini',model:'saved-model'},
  {id:'finance',name:'Finance reviewer',role:'Capital',category:'Capital',score:60,reasoning:'Costs need verification.',evidence:[],next:'Check costs',provider:'gemini',model:'saved-model'}
];
const payload=()=>({business:{id:'project-one',params:{name:'Pilot'}},idea:{id:7,name:'Inspection'},stage:2,persisted:true,provider:'gemini',average:60,ratings:structuredClone(ratings),research:{sources:[{id:'S1',url:'https://example.com/source',title:'Original source'}]}});

test('dispersion uses saved numeric scores and preserves exact extreme roles and ties',()=>{
  const api=fixture(),input=structuredClone(ratings),before=JSON.stringify(input),d=api.disagreement(input);
  assert.equal(d.mean,60);assert.equal(d.spread,60);assert.ok(Math.abs(d.deviation-Math.sqrt(600))<1e-9);
  assert.equal(d.lowest[0].id,'risk');assert.equal(d.highest[0].id,'market');assert.equal(d.categories.length,3);
  assert.equal(JSON.stringify(input),before);
  const ties=api.disagreement([...input,{...input[0],id:'second-risk'}]);assert.equal(ties.lowest.length,2);
});

test('missing, infinite, out-of-scale and string scores do not become numeric evidence',()=>{
  const api=fixture(),d=api.disagreement([...ratings,...[null,undefined,'90','',NaN,Infinity,-1,101].map(score=>({score}))]);
  assert.equal(d.count,3);assert.equal(d.excluded,8);assert.equal(d.mean,60);
  const empty=api.disagreement([]);assert.equal(empty.count,0);assert.equal(empty.spread,undefined);
  const equal=api.disagreement([{score:0},{score:0}]);assert.equal(equal.spread,0);assert.equal(equal.deviation,0);
  assert.equal(api.disagreement([{score:100}]).high,100);
});

test('search and ordering filter saved content without mutating scores or the ranking snapshot',()=>{
  const api=fixture(),p=payload(),before=JSON.stringify(p);
  assert.equal(api.filteredRatings(p.ratings,{search:'INSTALLATION'}).length,1);
  assert.equal(api.filteredRatings(p.ratings,{search:'reachable buyers'})[0].id,'market');
  assert.equal(api.filteredRatings(p.ratings,{category:'Capital'})[0].id,'finance');
  assert.deepEqual(Array.from(api.filteredRatings(p.ratings,{sort:'lowest'}),r=>r.id),['risk','finance','market']);
  assert.deepEqual(Array.from(api.filteredRatings(p.ratings,{sort:'highest'}),r=>r.id),['market','finance','risk']);
  assert.equal(api.filteredRatings(p.ratings,{category:'Operations',search:'buyers'}).length,0);
  assert.equal(JSON.stringify(p),before);
});

test('comparison renders saved provenance and escapes all submitted comparison content',()=>{
  const api=fixture(),p=payload();p.ratings[0].name='<img src=x onerror=alert(1)>';p.ratings[0].reasoning='<script>private()</script>';p.ratings[0].evidence=['<svg onload=alert(1)>'];
  const html=api.render(p);
  assert.match(html,/Where perspectives differ/);assert.match(html,/standard deviation/);assert.match(html,/not a probability of success/);
  assert.match(html,/No saved|Costs need verification/);assert.match(html,/gemini|Gemini/);
  assert.doesNotMatch(html,/<script>|<img src=x|<svg onload=/);assert.match(html,/&lt;script&gt;private/);
  assert.equal((html.match(/class="evaluation-card"/g)||[]).length,3);
  const single=api.render({...p,ratings:[p.ratings[0]]});assert.match(single,/At least two valid saved scores/);
});

test('export contains all exact historical reviews and sources, including removed roles',()=>{
  const api=fixture(),p=payload();p.ratings.push({...ratings[0],id:'robotics',name:'Historical robotics expert'});
  const output=JSON.parse(JSON.stringify(api.exportReviews(p)));
  assert.equal(output.simulation,false);assert.equal(output.savedAverage,60);assert.equal(output.reviews.length,4);
  assert.deepEqual(output.reviews,p.ratings);assert.deepEqual(output.sources,p.research.sources);
  assert.equal(output.project.id,'project-one');assert.equal(output.idea.id,7);assert.equal(output.stage,2);
  assert.equal(api.exportReviews({...p,provider:'simulation'}).simulation,true);
});

test('bound filters update only the review list and preserve input focus and full comparison',()=>{
  const api=fixture(),nodes=new Map();for(const key of ['category','search','sort','clear','export','results','count'])nodes.set('[data-evaluation-'+key+']',{value:key==='sort'?'category':'',innerHTML:'',textContent:''});
  const page={querySelector:key=>nodes.get(key)},root={querySelector:key=>key==='.evaluation-page'?page:null},p=payload();
  api.bind(root,p);const search=nodes.get('[data-evaluation-search]'),results=nodes.get('[data-evaluation-results]');
  search.value='installation';search.oninput();assert.match(results.innerHTML,/Risk reviewer/);assert.doesNotMatch(results.innerHTML,/Market reviewer/);
  assert.equal(search.value,'installation');assert.equal(nodes.get('[data-evaluation-count]').textContent,'1 of 3 reviews shown');
  search.value='no such term';search.oninput();assert.match(results.innerHTML,/No reviews match/);
  nodes.get('[data-evaluation-clear]').onclick();assert.equal(search.value,'');assert.match(results.innerHTML,/Market reviewer/);
  assert.equal(nodes.get('[data-evaluation-count]').textContent,'3 of 3 reviews shown');assert.equal(p.average,60);
  api.bind({querySelector:()=>null},p);
});

test('demo search includes the simulated reasoning that is displayed',()=>{
  const api=fixture(),p={...payload(),persisted:false,provider:'simulation'},nodes=new Map();
  for(const key of ['category','search','sort','clear','export','results','count'])nodes.set('[data-evaluation-'+key+']',{value:key==='sort'?'category':'',innerHTML:'',textContent:''});
  api.bind({querySelector:()=>({querySelector:key=>nodes.get(key)})},p);
  const reasoning=api.exportReviews(p).reviews[0].reasoning;
  const search=nodes.get('[data-evaluation-search]');search.value=reasoning;search.oninput();
  assert.match(nodes.get('[data-evaluation-results]').innerHTML,/Risk reviewer/);
  assert.doesNotMatch(nodes.get('[data-evaluation-results]').innerHTML,/No reviews match/);
});
