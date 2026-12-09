import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveGtm,gtmWorkTotal} from '../server/live-gtm.mjs';
import {agentDefinitions} from '../server/engine.mjs';
import {brief,pmfOutput,mockGtmClient} from './fixtures/gtm.mjs';
import {researchFailure} from '../server/research-errors.mjs';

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
