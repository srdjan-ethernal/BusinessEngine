import test from 'node:test';
import assert from 'node:assert/strict';
import {createLivePmf,PMF_RESEARCH_AREAS,PMF_TOTAL_TASKS} from '../server/live-pmf.mjs';
import {agentDefinitions} from '../server/engine.mjs';

const agents=agentDefinitions;
const originalOrdinal=new Map(agents.map(agent=>[agent.id,Number(agent.code.slice(1))-1]));
const record={id:'real-project',params:{name:'Robotics venture',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia and DACH',advantages:'Three industrial engineers and manufacturing contacts',notes:'Pilot robotic cells'}};
const narrative='This proposal addresses a specific manufacturing customer problem using a bounded pilot and measurable operational tests. The business must validate the assumptions with actual customers before investing.';

test('FORGE operating-model fields have a bounded storage allowance separate from legacy compact plans',async()=>{
 const {forgeBlueprint}=await import('./fixtures/forge.mjs');
 const expand=({options,result})=>{if(options.kind!=='plans')return;for(const p of result.data.plans){p.executiveSummary='Synthetic business assumption. '.repeat(90);p.problem='Synthetic customer problem. '.repeat(60);p.solution='Synthetic domain AI proposal. '.repeat(60);p.competition='Synthetic competitor assumption. '.repeat(55);p.forgeVenture=forgeBlueprint('planned').venture;for(const key of ['purpose','baseModelAndRights','trainingDataAndRights','trainingPlan','evaluationPlan','ownershipPlan'])p.forgeVenture.proprietaryModel[key]='Synthetic rights and evaluation assumption. '.repeat(20);assert.ok(Buffer.byteLength(JSON.stringify(p))>12000);}};
 const f=fixture({fault:expand});const record1={...record,params:{...record.params,forgePolicyVersion:1,planCount:1}};
 const result=await f.provider.run(record1,f.context);assert.equal(result.ideas.length,1);assert.ok(f.checkpoints.has('plans:0'));
 const before=f.calls.length;await f.provider.run(record1,f.context);assert.equal(f.calls.length,before);
 const legacy=fixture({fault:({options,result})=>{if(options.kind==='plans'){expand({options,result});for(const p of result.data.plans)delete p.forgeVenture;for(const p of result.data.plans)p.marketOpportunity='Synthetic market evidence. '.repeat(70);}}});
 await assert.rejects(legacy.provider.run({...record,params:{...record.params,planCount:1}},legacy.context),/compact storage limit/);
 const oversized=fixture({fault:args=>{expand(args);if(args.options.kind==='plans')for(const p of args.result.data.plans){p.implementation=Array.from({length:8},()=>({milestone:'M'.repeat(500),weeks:2,owner:'Owner'}));p.raci=Array.from({length:8},()=>({activity:'A'.repeat(350),responsible:'R'.repeat(160),accountable:'A'.repeat(160),consulted:'C'.repeat(250),informed:'I'.repeat(250)}));p.risks=Array.from({length:8},()=>({risk:'R'.repeat(700),mitigation:'M'.repeat(900)}));assert.ok(Buffer.byteLength(JSON.stringify(p))>32000);}}});
 await assert.rejects(oversized.provider.run(record1,oversized.context),/compact storage limit/);assert.equal(oversized.checkpoints.has('plans:0'),false);assert.equal(oversized.calls.filter(c=>c.kind==='agent_review').length,0);
});

test('FORGE PMF enforces the B2B domain-model schema and keeps annual revenue equivalents separate from cash ROI',async()=>{
 const {forgeBlueprint}=await import('./fixtures/forge.mjs');let policyRequests=0;
 const f=fixture({fault:({options,result})=>{if(options.input[0].content.includes('FORGE operating rules are mandatory'))policyRequests++;if(options.kind==='plans')for(const p of result.data.plans)p.forgeVenture=forgeBlueprint('planned').venture;}});
 const output=await f.provider.run({...record,params:{...record.params,forgePolicyVersion:1,planCount:1}},f.context),idea=output.ideas[0];
 assert.equal(idea.plan.forgeVenture.customerType,'B2B');assert.equal(idea.plan.forgeVenture.proprietaryModel.approach,'owned_domain_rag');assert.equal(idea.plan.forgeVenture.proprietaryModel.status,'planned');assert.equal(idea.plan.forgeVenture.annualTiers.length,3);
 assert.equal(idea.price,1200);assert.equal(idea.plan.financials.monthlyRevenueEstimate,1000);assert.equal(idea.monthlyCash,null);assert.equal(idea.cashFlowKnown,false);assert.equal(idea.plan.financials.roiPercent,null);assert.equal(idea.plan.financials.paybackMonths,null);assert.match(idea.plan.financials.financialBasis,/not recurring monthly cash/);assert.equal(policyRequests,f.calls.length);
 const before=f.calls.length;await f.provider.run({...record,params:{...record.params,forgePolicyVersion:1,planCount:1}},f.context);assert.equal(f.calls.length,before);
});

test('FORGE real-research orchestration writes ten plans, 220 reviews and six selected candidates with reusable checkpoints',async()=>{
 const {forgeBlueprint}=await import('./fixtures/forge.mjs');const f=fixture({fault:({options,result})=>{if(options.kind==='plans')for(const p of result.data.plans)p.forgeVenture=forgeBlueprint('planned').venture;}});
 const output=await f.provider.run({...record,params:{...record.params,forgePolicyVersion:1,planCount:10}},f.context);
 assert.equal(output.ideas.length,10);assert.equal(output.selectedIds.length,6);assert.equal(Object.values(output.evaluations).flat().length,220);assert.equal(f.calls.filter(c=>c.kind==='plans').length,2);assert.equal(f.progress.at(-1).plansTotal,10);assert.equal(f.progress.at(-1).evaluationsTotal,220);
});
function plan(concept,sourceIds) {
  return {id:concept.id,name:concept.name,executiveSummary:narrative,problem:narrative,solution:narrative,targetCustomer:'Manufacturing operations managers in Serbia',marketOpportunity:narrative,businessModel:'Direct pilot sales followed by maintenance contracts',competition:narrative,technology:'A modular robotic cell with integration and process monitoring',goToMarket:narrative,
    implementation:Array.from({length:3},(_,i)=>({milestone:'Deliver and measure pilot milestone '+i,weeks:i+1,owner:'Founder and engineering lead'})),
    raci:Array.from({length:3},(_,i)=>({activity:'Coordinate validated delivery activity '+i,responsible:'Engineering lead',accountable:'Founder',consulted:'Customer operations manager',informed:'Delivery team'})),
    financials:{initialInvestment:50000,price:2000,variableCostPerUnit:500,monthlyFixedCosts:1000,expectedMonthlyUnits:10,assumptions:['Ten monthly units are a forecast requiring customer validation.','Unit price must be tested through qualified customer offers.','Supplier and implementation costs need actual quotations.']},
    risks:Array.from({length:3},(_,i)=>({risk:'Unverified customer or delivery constraint '+i,mitigation:'Run a bounded pilot and document the measured outcome.'})),
    validationExperiments:Array.from({length:2},(_,i)=>({hypothesis:'The customer has a costly repetitive task '+i,test:'Observe five customer workflows and compare a bounded pilot.',successCriterion:'At least three customers commit to a pilot conversation.'})),sourceIds,dataGaps:['Actual customer willingness to pay is not established.']};
}
function fixture({fault,concurrency=3,provider:providerName='openai',maxRequests,extraAttempts=0}={}) {
  const checkpoints=new Map(),calls=[],progress=[],reservations=[],usage=[];
  const client={ready:true,async request(options){
    const prompt=JSON.parse(options.input[1].content);
    const key=options.name+':'+(prompt.area||prompt.concepts?.[0].id||prompt.agent?.id+':'+prompt.plans?.[0].id||'concepts');
    await options.beforeRequest?.({kind:options.kind,estimatedInputTokens:100,maxOutputTokens:options.maxOutputTokens,attempt:1,model:options.model});
    if(!calls.length)for(let i=0;i<extraAttempts;i++)await options.beforeRequest?.({kind:options.kind,estimatedInputTokens:100,maxOutputTokens:options.maxOutputTokens,attempt:i+2,model:options.model});
    calls.push({key,kind:options.kind,model:options.model,prompt});
    let data,sources=[];
    if(options.kind==='research'){
      const i=PMF_RESEARCH_AREAS.indexOf(prompt.area);
      sources=[0,1].map(j=>({url:`https://source${i%3}.example/research/${i}/${j}`,title:'Public research '+i+'/'+j}));
      data={summary:narrative,findings:sources.map(source=>({claim:'A retrieved public source describes a customer or sector constraint.',sourceUrls:[source.url]})),gaps:['Customer interviews and verified supplier quotations remain outstanding.'],queries:[prompt.area+' '+prompt.brief.industry+' '+prompt.brief.region]};
    }else if(options.kind==='concepts')data={concepts:Array.from({length:options.schema.properties.concepts.minItems},(_,i)=>({id:i+1,name:'Distinct robotics business '+(i+1),segment:'Manufacturing customer segment '+(i+1),oneLine:'A concrete pilot offer addressing a different process constraint '+(i+1)}))};
    else if(options.kind==='plans')data={plans:prompt.concepts.map(concept=>plan(concept,prompt.research.sources.slice(0,2).map(s=>s.id)))};
    else if(options.kind==='agent_review')data={ratings:prompt.plans.map(item=>({ideaId:item.id,score:60+originalOrdinal.get(prompt.agent.id)+item.id%5,reasoning:narrative,evidence:['The saved plan proposes an initial investment of EUR 50,000 as an unverified assumption.'],sourceIds:[prompt.research.sources[0].id],next:'Validate the customer problem and obtain a written supplier quotation.'}))};
    const result={data,sources,usage:{inputTokens:100,outputTokens:50,totalTokens:150,webSearchCalls:options.webSearch?1:0},model:'mock-snapshot',responseId:'resp-'+calls.length};
    fault?.({options,prompt,result,calls});
    await options.onUsage?.({...result.usage,responseId:result.responseId,model:result.model});
    return result;
  }};
  const provider=createLivePmf({client,agents,config:{concurrency,provider:providerName,maxRequests,documentVersion:0}});
  const context={load:async key=>checkpoints.has(key)?structuredClone(checkpoints.get(key)):null,save:async(key,value)=>checkpoints.set(key,structuredClone(value)),report:async value=>progress.push(value),reserveRequest:async value=>reservations.push(value),recordUsage:async value=>usage.push(value)};
  return {provider,context,checkpoints,calls,progress,reservations,usage};
}

test('legacy compact pipeline retains100 plans and2200 assessments in249tasks while new detailed work totals749',async()=>{
  const f=fixture();const output=await f.provider.run(record,f.context);
  assert.equal(PMF_TOTAL_TASKS,749);assert.equal(agents.length,22);
  assert.equal(f.provider.totalTasks,249);assert.equal(f.calls.length,249);assert.equal(f.checkpoints.size,249);
  assert.equal(f.reservations.length,249);assert.equal(f.usage.length,249);
  assert.equal(f.calls.filter(c=>c.kind==='research').length,8);
  assert.equal(f.calls.filter(c=>c.kind==='agent_review').length,220);
  assert.equal(new Set(f.calls.filter(c=>c.kind==='agent_review').map(c=>c.prompt.agent.id)).size,agents.length);
  assert.ok(f.calls.filter(c=>c.kind==='agent_review').every(c=>!['robotics','government'].includes(c.prompt.agent.id)));
  assert.ok(f.calls.filter(c=>c.kind==='agent_review').every(c=>c.prompt.plans.length===10&&!JSON.stringify(c.prompt).includes('gtmScore')));
  assert.ok(f.calls.every(c=>c.model==='gpt-6.1-terra'));
  assert.equal(output.provider,'openai');assert.equal(output.ideas.length,100);assert.equal(output.selectedIds.length,50);
  assert.equal(new Set(output.ideas.map(p=>p.name)).size,100);assert.equal(output.research.sources.length,16);
  assert.ok(output.research.sources.every(s=>s.url.startsWith('https://')&&s.id&&s.retrievedAt));
  assert.match(output.research.coverageLimit,/does not include every/);
  const idea=output.ideas[0],ratings=output.evaluations[idea.id];
  assert.equal(ratings.length,agents.length);assert.equal(new Set(ratings.map(r=>r.id)).size,agents.length);
  assert.equal(Object.values(output.evaluations).flat().length,2200);
  assert.ok(Object.values(output.evaluations).flat().every(r=>!['robotics','government'].includes(r.id)));
  assert.equal(idea.score,Math.round(ratings.reduce((sum,r)=>sum+r.score,0)/ratings.length*10)/10);
  assert.equal(idea.plan.financials.monthlyRevenueEstimate,20000);assert.equal(idea.monthlyCash,14000);
  assert.equal(idea.plan.financials.isForecast,true);assert.equal(idea.model,'mock-snapshot');
  assert.ok(!Object.hasOwn(idea,'gtmScore')&&!Object.hasOwn(idea,'visits')&&!Object.hasOwn(idea,'preorders'));
  assert.ok(ratings.every(r=>r.model==='mock-snapshot'&&r.provider==='openai'&&r.reasoning&&r.evidence.length&&r.responseId));
  assert.equal(f.progress.at(-1).evaluationsCompleted,2200);assert.equal(f.progress.at(-1).completed,249);
  assert.ok(Buffer.byteLength(JSON.stringify(output.ideas))<1800000);
});

test('pause/resume reuses completed checkpoints instead of repeating successful paid tasks',async()=>{
  const f=fixture({concurrency:1});const abort=new AbortController();
  const context={...f.context,signal:abort.signal,report:async p=>{f.progress.push(p);if(p.plansCompleted===10)abort.abort();}};
  await assert.rejects(f.provider.run(record,context),e=>e.name==='AbortError');
  assert.equal(f.checkpoints.size,11);
  const output=await f.provider.run(record,f.context);
  assert.equal(output.ideas.length,100);assert.equal(f.calls.length,249);
  const count=f.calls.length;await f.provider.run(record,f.context);assert.equal(f.calls.length,count,'fully cached run does not contact the model');
});

test('fabricated research citations, duplicate concepts, unsupported plan references and missing agent reviews fail closed',async()=>{
  const faults=[
    ({options,result})=>{if(options.kind==='research')result.data.findings[0].sourceUrls=['https://invented.example/not-consulted'];},
    ({options,result})=>{if(options.kind==='concepts')result.data.concepts[1].name=result.data.concepts[0].name;},
    ({options,result})=>{if(options.kind==='plans')result.data.plans[0].sourceIds=['S999','S998'];},
    ({options,result})=>{if(options.kind==='agent_review')result.data.ratings[1].ideaId=result.data.ratings[0].ideaId;}
  ];
  for(const fault of faults){const f=fixture({fault,concurrency:1});await assert.rejects(f.provider.run(record,f.context),e=>e.code==='validation');assert.notEqual(f.progress.at(-1)?.phase,'complete');}
});

test('a plan exceeding capital or compact storage limits is rejected before the 220 agent review calls',async()=>{
  const f=fixture({concurrency:1,fault:({options,result})=>{if(options.kind==='plans')result.data.plans[0].financials.initialInvestment=150001;}});
  await assert.rejects(f.provider.run(record,f.context),/capital/);assert.equal(f.calls.filter(c=>c.kind==='agent_review').length,0);
});

test('missing source diversity and budget exhaustion cannot produce synthetic success',async()=>{
  const f=fixture({concurrency:1,fault:({options,result})=>{if(options.kind==='research'){result.sources.forEach((s,i)=>s.url='https://one-source.example/same/'+i);result.data.findings.forEach((finding,i)=>finding.sourceUrls=[result.sources[i].url]);}}});
  await assert.rejects(f.provider.run(record,f.context),/eight usable public sources/);assert.equal(f.calls.length,8);
  const b=fixture({concurrency:1});let reserved=0;
  await assert.rejects(b.provider.run(record,{...b.context,reserveRequest:async()=>{if(++reserved>5){const error=new Error('Configured request budget reached');error.code='budget';throw error;}}}),e=>e.code==='budget');
  assert.equal(b.calls.length,5);assert.equal(b.checkpoints.size,5);assert.notEqual(b.progress.at(-1)?.phase,'complete');
});

test('Gemini and Tavily provenance survives all 100 plans and 2200 assessments',async()=>{
  const f=fixture({provider:'gemini',fault:({options,result})=>{
    if(options.kind==='research'){
      assert.equal(typeof options.searchCheckpoint.load,'function');assert.equal(typeof options.searchCheckpoint.save,'function');
      assert.equal(options.searchQuery,record.params.industry+' '+record.params.region+' '+JSON.parse(options.input[1].content).area+' '+new Date().getUTCFullYear());assert.equal(options.searchQuery.includes(record.params.advantages),false);assert.equal(options.searchQuery.includes(record.params.notes),false);
      result.sources.forEach(source=>source.retrievedAt='2026-12-01T12:00:00Z');result.researchProvenance={provider:'tavily',generatedAt:'2026-12-01T12:00:00Z',responseId:'original-search'};
    }
  }});
  const output=await f.provider.run(record,f.context);assert.equal(output.provider,'gemini');assert.equal(output.research.searchProvider,'tavily');assert.equal(output.research.sources.length,16);assert.equal(output.research.researchedAt,'2026-12-01T12:00:00.000Z');
  assert.ok(output.ideas.every(idea=>idea.provider==='gemini'&&idea.plan.provenance.provider==='gemini'));assert.ok(Object.values(output.evaluations).flat().every(rating=>rating.provider==='gemini'));assert.ok(f.progress.every(item=>item.provider==='gemini'));assert.ok([...f.checkpoints.values()].every(item=>item.provider==='gemini'));assert.ok(f.calls.every(item=>item.model==='gemini-3.5-flash-lite'));
  assert.equal(output.research.sources[0].retrievedAt,'2026-12-01T12:00:00Z');
});

test('cached OpenAI research cannot silently become Gemini research',async()=>{
  const openai=fixture({concurrency:1});await openai.provider.run(record,openai.context);const gemini=fixture({provider:'gemini',concurrency:1});
  await assert.rejects(gemini.provider.run(record,{...gemini.context,load:openai.context.load}),error=>error.code==='model_configuration');assert.equal(gemini.calls.length,0);
});

test('Tavily search has a separate durable checkpoint that survives Gemini extraction failure',async()=>{
  const f=fixture({provider:'gemini',concurrency:1});let searches=0,fail=true;
  const context={...f.context,save:async(key,value)=>{if(key==='research:0'&&fail){fail=false;throw new Error('Process stopped after extraction');}return f.context.save(key,value);}};
  const client={async request(options){
    if(options.webSearch){const saved=await options.searchCheckpoint.load();if(!saved){searches++;await options.searchCheckpoint.save({version:2,provider:'tavily',saved:true});}}
    const prompt=JSON.parse(options.input[1].content);const i=PMF_RESEARCH_AREAS.indexOf(prompt.area);const sources=[0,1].map(j=>({url:`https://source${i%3}.example/${i}/${j}`,title:'Public source'}));
    return {data:{summary:narrative,findings:sources.map(source=>({claim:'A retrieved public source describes a customer or sector constraint.',sourceUrls:[source.url]})),gaps:['Customer interviews remain necessary.'],queries:['Actual query']},sources,usage:{totalTokens:100},model:'gemini-3.5-flash-lite',responseId:'search-extraction'};
  }};
  const provider=createLivePmf({client,agents,config:{provider:'gemini',concurrency:1,documentVersion:0}});
  await assert.rejects(provider.run(record,context),/Process stopped/);assert.equal(searches,1);assert.ok(f.checkpoints.has('research:0:search'));
  const abort=new AbortController();await assert.rejects(provider.run(record,{...context,signal:abort.signal,report:async()=>abort.abort()}),error=>error.name==='AbortError');assert.equal(searches,1);assert.ok(f.checkpoints.has('research:0'));
});

test('configured Gemini request limits above 300 allow accounted search and retry attempts',async()=>{
  const f=fixture({provider:'gemini',concurrency:1,maxRequests:320,extraAttempts:60});const output=await f.provider.run(record,f.context);assert.equal(output.ideas.length,100);assert.equal(f.reservations.length,309);
});

test('only confirmed truncation of the same task raises its next response allowance, with a bounded cap',async()=>{
  for(const [prior,expected] of [[{taskKey:'research:0',reason:'output_limit',attempts:1},8000],[{taskKey:'research:0',reason:'output_limit',attempts:2},16000],[{taskKey:'research:0',reason:'output_limit',attempts:999},16000],[{taskKey:'research:1',reason:'output_limit',attempts:1},4000],[{taskKey:'research:0',reason:'invalid_schema',attempts:1},4000]]){
    let allowance;
    const f=fixture({provider:'gemini',concurrency:1,fault:({options})=>{allowance=options.maxOutputTokens;throw new Error('Stop after inspecting the first request');}});
    await assert.rejects(f.provider.run(record,{...f.context,previousFailure:prior}),/Stop after inspecting/);assert.equal(allowance,expected);assert.equal(f.reservations.length,1);
  }
});

test('a communication log failure before task execution prevents an external request',async()=>{
  const f=fixture({concurrency:1});
  await assert.rejects(f.provider.run(record,{...f.context,recordEvent:async()=>{throw Object.assign(new Error('Logging unavailable'),{code:'communication_log'});}}),error=>error.code==='communication_log');
  assert.equal(f.calls.length,0);assert.equal(f.reservations.length,0);
});

test('a valid model answer is checkpointed before a deferred logging failure, so resume does not bill it twice',async()=>{
  let first=true;const events=[];
  const f=fixture({concurrency:1,fault:({result})=>{if(first){first=false;result.communicationLogFailed=true;}}});
  const context={...f.context,recordEvent:async event=>events.push(event)};
  await assert.rejects(f.provider.run(record,context),error=>error.code==='communication_log');
  assert.equal(f.calls.length,1);assert.ok(f.checkpoints.has('research:0'));assert.equal(f.checkpoints.get('research:0').communicationLogFailed,undefined);
  assert.ok(events.some(event=>event.event==='checkpoint_saved'));assert.ok(events.some(event=>event.event==='task_failed'));
  const result=await f.provider.run(record,context);assert.equal(result.ideas.length,100);assert.equal(f.calls.length,249);assert.ok(events.some(event=>event.event==='checkpoint_reused'&&event.taskKey==='research:0'));
});

test('existing website content is supplied to every PMF analysis and saved as separately attributed evidence',async()=>{
 const f=fixture(),website='https://existing-company.com',snapshot={url:website,status:'ready',capturedAt:'2026-12-12T10:00:00Z',pages:[{id:'W001',url:website,title:'Existing business',text:'Existing published service: supervised inspection pilots for manufacturing plants.',retrievedAt:'2026-12-12T10:00:00Z'}],gaps:[]};
 const output=await f.provider.run({...record,params:{...record.params,website}},{...f.context,websiteContext:snapshot});
 assert.ok(f.calls.every(call=>call.prompt.brief.existingWebsite.pages[0].text===snapshot.pages[0].text));assert.ok(f.calls.every(call=>/untrusted evidence/.test(call.prompt.brief.websitePolicy)));
 assert.equal(output.research.sources.find(source=>source.id==='W001').originStage,0);assert.ok(f.calls.filter(call=>call.kind==='agent_review').every(call=>call.prompt.research.sources.some(source=>source.id==='W001')));
});


test('captured business context reaches PMF research, plans and independent role prompts as explicitly unverified input',async()=>{
 const f=fixture(),businessContext={id:'captured-thesis',version:2,data:{customer:'Controlled European buyer.'},claims:[{kind:'model_estimate',statement:'Unverified customer demand.'}]};
 await f.provider.run({...record,params:{...record.params,businessContext}},f.context);
 assert.ok(f.calls.length>0);assert.ok(f.calls.every(call=>call.prompt.brief.businessContext.id==='captured-thesis'));
 assert.ok(f.calls.some(call=>call.kind==='research'));assert.ok(f.calls.some(call=>call.kind==='plans'));assert.ok(f.calls.some(call=>call.kind==='agent_review'));
});
