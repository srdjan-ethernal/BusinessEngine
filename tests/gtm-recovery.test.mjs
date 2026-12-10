import test from 'node:test';
import assert from 'node:assert/strict';
import {loggedGtmDraft} from '../server/gtm-recovery.mjs';
import {gtmValidationIssues,inheritedPmfSources,validateGtm} from '../server/gtm-spec.mjs';
import {strategy,pmfOutput,brief} from './fixtures/gtm.mjs';
import {publicResearchError,researchFailure} from '../server/research-errors.mjs';
const data=strategy(),meta={model:'test-model',createdAt:1796900000000,logId:'saved-event'};
const bodies={gemini:{candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(data)}]}}]},openai:{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(data)}]}]},munito:{choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]}};
test('logged GTM responses are parsed only when the provider confirmed a complete non-refused answer',()=>{
 for(const [provider,payload] of Object.entries(bodies)){const recovered=loggedGtmDraft(payload,{...meta,provider});assert.deepEqual(recovered.data,data);assert.equal(recovered.provider,provider);assert.equal(recovered.recoveredResponse.logId,'saved-event');assert.deepEqual(recovered.usage,{});assert.equal(loggedGtmDraft({...payload,error:{message:'failed'}},{...meta,provider}),null);}
 assert.equal(loggedGtmDraft({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:JSON.stringify(data)}]}}]},{...meta,provider:'gemini'}),null);
 assert.equal(loggedGtmDraft({choices:[{finish_reason:'stop',message:{refusal:'declined',content:JSON.stringify(data)}}]},{...meta,provider:'munito'}),null);
 assert.equal(loggedGtmDraft({candidates:[{finishReason:'STOP',content:{parts:[{text:'invalid JSON'}]}}]},{...meta,provider:'gemini'}),null);
});
test('GTM diagnostics retain every domain issue while preserving market, budget and citation checks',()=>{
 const broken=strategy();broken.channels=broken.channels.filter(c=>c.channel!=='social');broken.channels.push({...broken.channels[0],channel:'events',budgetEur:brief.capital+1});broken.sourceIds.push('UNVERIFIED');broken.customerBase.reachableAccounts=broken.customerBase.estimatedAccounts+1;broken.catalogue.push({...broken.catalogue[0]});
 const sources=[{id:'G001S01'},{id:'G001S02'}],issues=gtmValidationIssues(broken,sources,brief.capital);for(const reason of ['gtm_sources','gtm_channels','gtm_budget','gtm_catalogue','gtm_customers'])assert.ok(issues.some(issue=>issue.reason===reason));
 assert.throws(()=>validateGtm(broken,sources,brief.capital),error=>{error.researchTaskKey='gtm:strategy:1';const failure=researchFailure(error,{provider:'gemini',occurredAt:1});assert.equal(failure.reason,'gtm_sources');assert.match(publicResearchError(error),/verified PMF\/GTM evidence/);return true;});
});
test('PMF evidence inheritance excludes private uploaded sources, unknown IDs, invalid URLs and other plans',()=>{
 const record={results:{1:pmfOutput()}},idea=record.results[1].ideas[0];record.results[1].research.sources=[{id:'S001',url:'https://example.org/valid'},{id:'S002',url:'javascript:alert(1)'},{id:'S003',url:'https://example.org/other-plan'}];assert.deepEqual(inheritedPmfSources(record,idea).map(s=>s.id),['S001']);record.results[1].provider='uploaded';assert.deepEqual(inheritedPmfSources(record,idea),[]);
});
