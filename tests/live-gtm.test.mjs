import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveGtm,gtmWorkTotal} from '../server/live-gtm.mjs';
import {agentDefinitions} from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {researchFailure} from '../server/research-errors.mjs';
import {strategy} from './fixtures/gtm.mjs';

function fixture({count=1,provider='openai',fail,mutate}={}){
  const calls=[],checkpoints=new Map(),events=[],reports=[];
  const agents=agentDefinitions.filter(agent=>brief.agentIds.includes(agent.id));
  const client=mockGtmClient({calls,fail,mutate,provider}),engine=createLiveGtm({client,agents,config:{provider,model:'test-model'}});
  const record={params:{...brief,planCount:count},results:{1:pmfOutput(count)}};
  let reservations=0;
  const context={generatedAt:'2026-12-09T12:00:00Z',load:async key=>checkpoints.get(key),save:async(key,value)=>checkpoints.set(key,value),reserveRequest:async()=>String(++reservations),recordUsage:async()=>{},recordEvent:async event=>events.push(event),report:async report=>reports.push(report)};
  return {calls,checkpoints,record,context,reports,events,run:()=>engine.run(record,context)};
}
for(const provider of ['openai','gemini','munito'])test(provider+' writes GTM only for selected PMF plans and uses only chosen agents',async()=>{
  const f=fixture({count:7,provider}),output=await f.run();
  assert.equal(output.provider,provider);assert.equal(output.stage,2);assert.equal(output.ideas.length,4);assert.equal(output.selectedIds.length,2);
  assert.deepEqual(output.agentIds,['finance','gtm']);assert.equal(Object.values(output.evaluations).flat().length,8);
  assert.equal(f.calls.length,10);assert.equal(f.reports.at(-1).completed,gtmWorkTotal(4,2));
  for(const idea of output.ideas){assert.equal(idea.plan.name,pmfOutput(7).ideas[idea.id-1].name);assert.equal(idea.gtm.isDraft,true);assert.equal(idea.gtm.catalogue[0].sku,'PILOT-01');assert.equal(idea.gtmScore,Math.round((60+idea.id+80+idea.id/10)/2*10)/10);}
  assert.deepEqual(new Set(f.calls.filter(call=>call.kind==='gtm_agent_review').map(call=>call.input.agent.id)),new Set(['gtm','finance']));
  assert.equal(f.calls.filter(call=>call.kind==='gtm_research').every(call=>call.options.webSearch),true);
});
test('one founder idea remains one strategy and one survivor',async()=>{
  const f=fixture(),output=await f.run();assert.equal(output.ideas.length,1);assert.deepEqual(output.selectedIds,[1]);assert.equal(f.calls.length,4);
  const strategy=f.calls.find(call=>call.kind==='gtm_strategy');assert.deepEqual(strategy.input.brief,f.record.params);assert.equal(strategy.input.plan.name,'Robot inspection pilot 1');
});
test('a failed review resumes from saved research and strategies without repeating paid tasks',async()=>{
  let interrupted=true;const f=fixture({fail:options=>options.kind==='gtm_agent_review'&&interrupted});
  await assert.rejects(f.run(),/capacity/);assert.equal(f.checkpoints.size,2);interrupted=false;
  const output=await f.run();assert.equal(output.evaluations[1].length,2);assert.equal(f.calls.filter(call=>call.kind==='gtm_research').length,1);assert.equal(f.calls.filter(call=>call.kind==='gtm_strategy').length,1);
  assert.ok(f.events.some(event=>event.event==='checkpoint_reused'));
});
test('GTM rejects invented citations, cross-plan reviews, unreachable counts and excessive budgets before saving',async()=>{
  for(const mutation of [g=>g.sourceIds.push('invented'),g=>g.customerBase.reachableAccounts=9999999,g=>g.channels[0].budgetEur=200000,g=>g.channels[0].channel='social']){
    const f=fixture({mutate:(data,options)=>{if(options.kind==='gtm_strategy')mutation(data);}});
    await assert.rejects(f.run());assert.equal(f.checkpoints.has('gtm:strategy:1'),false);
  }
  const f=fixture({count:3,mutate:(data,options)=>{if(options.kind==='gtm_agent_review')data.ratings[0].sourceIds=['G002S01'];}});
  await assert.rejects(f.run(),/another candidate/);
});
test('full 100-plan portfolio produces 50 bounded strategies and retains 25',async()=>{
  const f=fixture({count:100}),output=await f.run();assert.equal(output.ideas.length,50);assert.equal(output.selectedIds.length,25);assert.equal(Object.values(output.evaluations).flat().length,100);assert.ok(Buffer.byteLength(JSON.stringify(output.ideas))<1800000);
});
test('simulated or inconsistent upstream results cannot start real GTM',async()=>{
  const f=fixture();f.record.results[1].provider='simulation';await assert.rejects(f.run(),/Complete real Product Market Fit/);
  f.record.results[1]=pmfOutput();f.record.results[1].selectedIds=[2];await assert.rejects(f.run(),/missing/);assert.equal(f.calls.length,0);
});
test('GTM failure diagnostics retain task identity and increase truncated response allowance on resume',async()=>{
  let first=true;const f=fixture({fail:options=>{if(first&&options.kind==='gtm_strategy'){first=false;throw Object.assign(new Error('Truncated private response'),{code:'incomplete',reason:'output_limit'});}return false;}});
  try{await f.run();assert.fail('Expected truncation');}catch(error){f.context.previousFailure=researchFailure(error,{provider:'openai',occurredAt:1});}
  assert.equal(f.context.previousFailure.taskKey,'gtm:strategy:1');assert.equal(f.context.previousFailure.taskLabel,'GTM strategy for proposal 1');assert.ok(!JSON.stringify(f.context.previousFailure).includes('private response'));
  await f.run();assert.equal(f.calls.filter(call=>call.kind==='gtm_strategy').at(-1).options.maxOutputTokens,30000);assert.equal(f.calls.filter(call=>call.kind==='gtm_research').length,1);
});

test('GTM carries verified PMF citations for the same proposal and constrains every output citation list',async()=>{
 const f=fixture({mutate:(data,options)=>{if(options.kind==='gtm_strategy'){data.sourceIds.push('S001');data.customerBase.sourceIds=['S001'];}}});
 f.record.results[1].research.sources=[{id:'S001',url:'https://example.org/pmf-research',title:'Saved PMF evidence'},{id:'S999',url:'https://example.org/unrelated',title:'Unrelated evidence'}];
 const result=await f.run(),saved=result.ideas[0].gtm;assert.ok(saved.sourceIds.includes('S001'));assert.equal(saved.research.sources.find(s=>s.id==='S001').originStage,1);assert.ok(!saved.research.sources.some(s=>s.id==='S999'));
 const call=f.calls.find(c=>c.kind==='gtm_strategy');for(const schema of [call.options.schema.properties.sourceIds,call.options.schema.properties.customerBase.properties.sourceIds,call.options.schema.properties.competition.items.properties.sourceIds]){assert.ok(schema.items.enum.includes('S001'));assert.ok(!schema.items.enum.includes('S999'));}assert.deepEqual(call.input.requiredChannels,['website','email','social']);assert.equal(call.input.minimumRisks,3);
});

test('GTM saves a rejected draft and resumes with the missing-channel diagnostic instead of repeating a blind prompt',async()=>{
 let first=true;const f=fixture({mutate:(data,options)=>{if(options.kind==='gtm_strategy'&&first){first=false;data.channels=data.channels.filter(item=>item.channel!=='social');data.channels.push({...data.channels[0],channel:'events'});}}});
 await assert.rejects(f.run(),error=>error.reason==='gtm_channels');assert.ok(f.checkpoints.has('gtm:strategy:1:draft'));assert.ok(!f.checkpoints.has('gtm:strategy:1'));
 const output=await f.run();assert.equal(output.ideas.length,1);assert.equal(f.calls.filter(c=>c.kind==='gtm_research').length,1);const correction=f.calls.filter(c=>c.kind==='gtm_strategy')[1].input;assert.ok(correction.revisionDraft);assert.deepEqual(correction.validationIssues.find(issue=>issue.reason==='gtm_channels').missingChannels,['social']);assert.match(correction.correctionDirective,/complete strategy JSON/);
 assert.ok(f.events.some(e=>e.event==='response_draft_saved'));assert.ok(f.events.some(e=>e.event==='response_correction_prepared'));
});

test('a now-valid saved GTM draft is fully revalidated and accepted without another strategy request',async()=>{
 const f=fixture();f.record.results[1].research.sources=[{id:'S001',url:'https://example.org/pmf',title:'Verified PMF source'}];const data=strategy();data.sourceIds.push('S001');f.checkpoints.set('gtm:strategy:1:draft',{version:1,provider:'openai',model:'test-model',generatedAt:'2026-12-09T11:00:00Z',data,usage:{}});
 const output=await f.run();assert.ok(output.ideas[0].gtm.sourceIds.includes('S001'));assert.equal(f.calls.filter(c=>c.kind==='gtm_strategy').length,0);assert.ok(f.events.some(e=>e.event==='response_draft_revalidated'));assert.ok(f.checkpoints.has('gtm:strategy:1'));
});

test('an invalid risk count in a saved draft remains rejected and is sent back with exact count requirements',async()=>{
 const f=fixture(),data=strategy();data.risks=data.risks.slice(0,2);f.checkpoints.set('gtm:strategy:1:draft',{version:1,provider:'openai',model:'test-model',generatedAt:'2026-12-09T11:00:00Z',data});await f.run();const correction=f.calls.find(c=>c.kind==='gtm_strategy').input;const issue=correction.validationIssues.find(issue=>issue.path==='$.risks');assert.equal(issue.actualItems,2);assert.equal(issue.requirements.minItems,3);assert.equal(f.calls.filter(c=>c.kind==='gtm_research').length,1);
});

test('GTM retains a referenced PMF website source without presenting it as independent market evidence',async()=>{
 const f=fixture({mutate:(data,options)=>{if(options.kind==='gtm_strategy')data.sourceIds.push('W001');}});f.record.results[1].ideas[0].plan.sourceIds.push('W001');f.record.results[1].research.sources=[{id:'W001',url:'https://existing-business.example',title:'Existing business',kind:'project-website',originStage:0}];
 const output=await f.run(),source=output.ideas[0].gtm.research.sources.find(s=>s.id==='W001');assert.equal(source.originStage,0);assert.equal(source.kind,'project-website');assert.match(source.title,/Project website/);assert.ok(output.ideas[0].gtm.sourceIds.includes('W001'));
});
