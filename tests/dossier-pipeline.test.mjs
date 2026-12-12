import {renderDossierPdf,DossierPdfError} from '../server/dossier-pdf.mjs';
import {researchFailure} from '../server/research-errors.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLivePmf,PMF_RESEARCH_AREAS,PMF_TOTAL_TASKS} from '../server/live-pmf.mjs';
import {agentDefinitions} from '../server/engine.mjs';
import {DOSSIER_SECTIONS,DOSSIER_PAGE_COUNT,wordCount} from '../server/dossier-spec.mjs';
import {makeDossierPart} from './fixtures/dossier-content.mjs';
import {publicPlanSearchTerms} from '../server/project-parameters.mjs';

const record={id:'detailed-project',params:{name:'Circular services',industry:'Textile repair services',capital:150000,roi:18,region:'Europe',advantages:'Experienced local operators PRIVATE_ADVANTAGE',notes:'PRIVATE_NOTE: founder contacts',linkedin:'https://private.example/profile',website:'https://private.example',innovationLevel:'innovative',ideaDiversity:'broad'}};
const narrative='This proposal addresses a defined customer repair problem through a bounded regional pilot, with clear operating responsibilities and explicit assumptions that need to be tested before committing investment.';
function compactPlan(concept,sourceIds){
  return {id:concept.id,name:concept.name,executiveSummary:narrative,problem:narrative,solution:narrative,targetCustomer:'Regional business buyers with repairable textile inventory',marketOpportunity:narrative,businessModel:'Contract repair services with inspection and maintenance revenue',competition:narrative,technology:'A repair workflow supported by inventory tracking and quality checks',goToMarket:narrative,
    implementation:Array.from({length:3},(_,i)=>({milestone:'Complete and measure pilot work package '+i,weeks:i+1,owner:'Founder and operations lead'})),
    raci:Array.from({length:3},(_,i)=>({activity:'Coordinate bounded delivery activity '+i,responsible:'Operations lead',accountable:'Founder',consulted:'Customer purchasing manager',informed:'Delivery team'})),
    financials:{initialInvestment:50000,price:2000,variableCostPerUnit:500,monthlyFixedCosts:1000,expectedMonthlyUnits:10,assumptions:['Ten monthly orders are a forecast requiring customer validation.','The proposed price must be tested through qualified offers.','Repair capacity and supplier costs need written quotations.']},
    risks:Array.from({length:3},(_,i)=>({risk:'Unverified customer or operating constraint '+i,mitigation:'Run a bounded pilot and record the measured customer outcome.'})),
    validationExperiments:Array.from({length:2},(_,i)=>({hypothesis:'Buyers have recurring repairable inventory '+i,test:'Observe five customer workflows and compare a measured repair pilot.',successCriterion:'At least three buyers agree to a qualified pilot discussion.'})),sourceIds,dataGaps:['Actual customer willingness to pay remains unverified.']};
}

function fixture({provider='openai',concurrency=1,fault,renderPageCount=DOSSIER_PAGE_COUNT,expectedReports=100,renderer=null}={}){
  const checkpoints=new Map(),reports=new Map(),calls=[],progress=[],reservations=[],usage=[],renders=[],saved=[],events=[];
  const client={ready:true,async request(options){
    const prompt=JSON.parse(options.input[1].content);
    if(provider==='gemini'&&options.webSearch)await options.beforeRequest({kind:'web_search',estimatedInputTokens:0,maxOutputTokens:0,model:'tavily-basic'});
    await options.beforeRequest({kind:options.kind,estimatedInputTokens:100,maxOutputTokens:options.maxOutputTokens,model:options.model});
    calls.push({kind:options.kind,prompt,searchQuery:options.searchQuery});
    let data,sources=[];
    if(['research','plan_research'].includes(options.kind)){
      const index=options.kind==='research'?PMF_RESEARCH_AREAS.indexOf(prompt.area):prompt.plan.id+100;
      sources=[0,1].map(j=>({url:`https://evidence${index%3}.example/research/${index}/${j}`,title:'Retrieved public evidence '+index+'/'+j,retrievedAt:'2026-12-08T10:00:00Z'}));
      data={summary:narrative,findings:sources.map(source=>({claim:'A retrieved public source describes a customer need or operating constraint.',sourceUrls:[source.url]})),gaps:['Customer willingness to pay and supplier quotations require direct validation.'],queries:[options.searchQuery||prompt.area]};
    }else if(options.kind==='concepts')data={concepts:Array.from({length:100},(_,i)=>({id:i+1,name:'Regional repair opportunity '+(i+1),segment:'Business customer segment '+(i+1),oneLine:'A specific repair offer for a distinct inventory problem and customer process '+(i+1)}))};
    else if(options.kind==='plans')data={plans:prompt.concepts.map(concept=>compactPlan(concept,prompt.research.sources.slice(0,2).map(source=>source.id)))};
    else if(['dossier_chapters','dossier_chapter'].includes(options.kind))data=makeDossierPart(prompt);
    else if(options.kind==='agent_review'){
      assert.equal(reports.size,expectedReports,'All detailed PDFs must be persisted before specialist assessments start');
      data={ratings:prompt.plans.map(plan=>({ideaId:plan.id,score:70+plan.id%10,reasoning:narrative,evidence:['The supplied detailed analysis identifies customer tests and forecast assumptions.'],sourceIds:[prompt.research.sources[0].id],next:'Validate buyer demand through qualified interviews and obtain written supplier quotations.'}))};
    }else throw new Error('Unexpected task '+options.kind);
    const result={data,sources,model:'saved-test-model',responseId:'response-'+calls.length,usage:{inputTokens:100,outputTokens:50,totalTokens:150,webSearchCalls:options.webSearch?1:0}};
    fault?.({options,prompt,result,calls});
    await options.onUsage(result.usage);
    return result;
  }};
  const engine=createLivePmf({client,agents:agentDefinitions,config:{provider,concurrency},renderPdf:async dossier=>{
    renders.push(dossier.ideaId);if(renderer)return renderer(dossier);
    return {pageCount:renderPageCount,bytes:new TextEncoder().encode('%PDF-1.7\nUnit-test PDF placeholder; renderer is tested separately.\n%%EOF')};
  }});
  const context={
    generatedAt:'2026-12-08T10:00:00Z',recordEvent:async event=>events.push(event),
    load:async key=>checkpoints.has(key)?structuredClone(checkpoints.get(key)):null,
    save:async(key,value)=>checkpoints.set(key,structuredClone(value)),
    loadDossier:async id=>reports.has(id)?structuredClone(reports.get(id).report):null,
    saveDossier:async(dossier,bytes)=>{assert.ok(bytes instanceof Uint8Array);reports.set(dossier.ideaId,{report:structuredClone(dossier),bytes});saved.push(dossier.ideaId);},
    report:async value=>progress.push(value),
    reserveRequest:async value=>{reservations.push(value);return 'reservation-'+reservations.length;},
    recordUsage:async value=>usage.push(value)
  };
  return {engine,context,checkpoints,reports,calls,progress,reservations,usage,renders,saved,events};
}

for(const provider of ['openai','gemini'])test(provider+' generates and saves100 detailed analyses before22-role reviews',async()=>{
  const f=fixture({provider,concurrency:3}),output=await f.engine.run(record,f.context);
  assert.equal(PMF_TOTAL_TASKS,749);assert.equal(f.engine.totalTasks,749);assert.equal(f.calls.length,749);
  assert.equal(f.calls.filter(call=>call.kind==='research').length,8);
  assert.equal(f.calls.filter(call=>call.kind==='plan_research').length,100);
  assert.equal(f.calls.filter(call=>call.kind==='dossier_chapters').length,400);
  assert.equal(f.calls.filter(call=>call.kind==='agent_review').length,220);
  assert.equal(f.reservations.length,provider==='gemini'?857:749);
  assert.equal(f.renders.length,100);assert.equal(f.saved.length,100);assert.equal(f.reports.size,100);
  assert.equal(output.documentVersion,1);assert.equal(output.ideas.length,100);assert.equal(output.selectedIds.length,50);
  assert.equal(output.research.sources.length,16,'Only bounded shared sources belong in the workspace metadata');
  assert.ok(output.research.sources.every(source=>source.id.startsWith('S')));
  assert.ok(output.research.findings.every(finding=>finding.sourceIds.every(id=>id.startsWith('S'))));
  assert.equal(output.research.queries.length,8,'Proposal-specific queries stay with their dossiers, not the shared metadata row');
  assert.ok(output.ideas.every(idea=>idea.report.status==='ready'&&idea.report.pageCount===24&&!idea.plan.sections),'Workspace rows must remain compact while PDF content is stored separately');
  assert.equal(Object.values(output.evaluations).flat().length,2200);
  for(const [id,{report}] of f.reports){
    assert.equal(report.ideaId,id);assert.equal(report.pageCount,24);assert.equal(report.sections.length,22);assert.equal(report.brief.industry,record.params.industry);
    assert.deepEqual(report.sections.map(section=>section.id),DOSSIER_SECTIONS.map(section=>section.id));
    assert.equal(new Set(report.sections.map(section=>section.body)).size,22);
    assert.ok(report.sections.every(section=>wordCount(section.body)>=300&&wordCount(section.body)<=430));
    assert.ok(report.sources.some(source=>source.id.startsWith('P'+String(id).padStart(3,'0')+'S')));
    assert.ok(report.research.queries.length>0&&report.research.findings.length>0);
    assert.equal(report.financialModel.initialInvestment,50000);assert.equal(report.financialModel.monthlyRevenueEstimate,20000);
    assert.ok(report.sections.filter(section=>['budget','forecast','risks','scenarios'].includes(section.id)).every(section=>section.table.rows.length));
  }
  const reviews=f.calls.filter(call=>call.kind==='agent_review');
  assert.equal(new Set(reviews.map(call=>call.prompt.agent.id)).size,22);
  assert.ok(reviews.every(call=>call.prompt.detailedAnalyses.length===10));
  for(const call of reviews)for(const extract of call.prompt.detailedAnalyses){
    const full=f.reports.get(extract.ideaId).report;
    assert.ok(extract.sections.some(section=>section.id==='risks'));
    for(const section of extract.sections)assert.deepEqual(section,full.sections.find(item=>item.id===section.id),'Review must receive full selected chapters and tables, not a short extract');
    assert.match(extract.coverage,/Other chapters are not included/);
  }
  const finance=reviews.find(call=>call.prompt.agent.id==='finance').prompt.detailedAnalyses[0];
  assert.deepEqual(new Set(finance.sections.map(section=>section.id)),new Set(['budget','forecast','risks']));
  assert.ok(f.calls.every(call=>call.prompt.brief.innovationLevel==='innovative'&&call.prompt.brief.ideaDiversity==='broad'));
  assert.ok(f.calls.filter(call=>call.searchQuery).every(call=>!call.searchQuery.includes('PRIVATE_')&&!call.searchQuery.includes('private.example')));
  assert.equal(f.progress.at(-1).phase,'complete');assert.equal(f.progress.at(-1).completed,749);
  assert.equal(f.progress.at(-1).reportsCompleted,100);assert.equal(f.progress.at(-1).planResearchCompleted,100);
});

test('pause and resume reuse saved detailed chapters, proposal research and PDFs without paid repetition',async()=>{
  const f=fixture(),controller=new AbortController();
  await assert.rejects(f.engine.run(record,{...f.context,signal:controller.signal,report:async value=>{f.progress.push(value);if(value.reportsCompleted===1)controller.abort();}}),error=>error.name==='AbortError');
  assert.equal(f.saved.length,1);assert.equal(f.renders.length,1);
  for(let part=0;part<4;part++)assert.ok(f.checkpoints.has('dossier:1:'+part));
  assert.ok(f.checkpoints.has('plan-research:1'));
  const output=await f.engine.run(record,f.context);assert.equal(output.ideas.length,100);assert.equal(f.calls.length,749);assert.equal(f.renders.length,100);
  assert.equal(new Set(f.saved).size,100);assert.equal(new Set(f.renders).size,100);
  const paidCount=f.calls.length;await f.engine.run(record,f.context);
  assert.equal(f.calls.length,paidCount);assert.equal(f.renders.length,100,'Saved PDFs must not be rerendered on a fully cached run');
});

test('missing sections and fabricated citations cannot produce a PDF or assessments',async()=>{
  const mutations=[
    result=>{result.data.sections.pop();},
    result=>{result.data.sections[0].sourceIds=['S999'];}
  ];
  for(const mutate of mutations){
    const f=fixture({fault:({options,result})=>{if(options.kind==='dossier_chapters')mutate(result);}});
    await assert.rejects(f.engine.run(record,f.context),error=>error.code==='validation');
    assert.equal(f.reports.size,0);assert.equal(f.calls.filter(call=>call.kind==='agent_review').length,0);assert.notEqual(f.progress.at(-1)?.phase,'complete');
  }
});

test('a missing plan-specific evidence source or an invalid PDF page count fails before publication',async()=>{
  const evidence=fixture({fault:({options,result})=>{if(options.kind==='plan_research'){result.sources=result.sources.slice(0,1);result.data.findings.forEach(finding=>finding.sourceUrls=[result.sources[0].url]);}}});
  await assert.rejects(evidence.engine.run(record,evidence.context),/two retrieved plan-specific sources/);assert.equal(evidence.reports.size,0);assert.equal(evidence.calls.filter(call=>call.kind==='dossier_chapters').length,0);
  const pdf=fixture({renderPageCount:0});await assert.rejects(pdf.engine.run(record,pdf.context),/at least one page/);assert.equal(pdf.reports.size,0);assert.equal(pdf.calls.filter(call=>call.kind==='agent_review').length,0);
});

test('public proposal search terms exclude copied founder names, notes, URLs and amounts',()=>{
  const brief={name:'Secret Forge Alpha',industry:'Robot automation',region:'Europe',capital:150000,advantages:'ACME_PARTNER qualified operators',notes:'secret_note internalpilot',linkedin:'https://private.example/founder',website:'https://confidential.example'};
  const query=publicPlanSearchTerms(brief,{name:'Secret Forge Alpha ACME_PARTNER secret_note internalpilot private example founder confidential robot automation repair 150000'});
  assert.equal(query,'robot automation repair');
  assert.equal(publicPlanSearchTerms(brief,{name:'secret_note ACME_PARTNER 150000'}),'');
  assert.ok(publicPlanSearchTerms(brief,{name:'repair '.repeat(40)+'service '.repeat(40)}).length<=80);
});

test('an assessment cannot borrow a plan-specific citation from another proposal',async()=>{
  const f=fixture({fault:({options,result})=>{
    if(options.kind==='agent_review')result.data.ratings[0].sourceIds=['P002S01'];
  }});
  await assert.rejects(f.engine.run(record,f.context),/different proposal/);
  assert.equal(f.reports.size,100,'Completed documents remain saved when a review needs correction');
  assert.equal(f.checkpoints.has('evaluation:technical:0'),false,'The invalid review can be rewritten on resume');
});

async function untilFirstReport(f,extra={}){
 const controller=new AbortController();
 await assert.rejects(f.engine.run(record,{...f.context,...extra,signal:controller.signal,report:async value=>{f.progress.push(value);if(value.reportsCompleted===1)controller.abort();}}),error=>error.name==='AbortError');
}
test('an invalid citation preserves the other five accepted chapters and resume rewrites only the rejected one',async()=>{
 let first=true;
 const f=fixture({fault:({options,prompt,result})=>{if(first&&options.kind==='dossier_chapters'&&prompt.plan.id===1){first=false;result.data.sections[0].sourceIds=['S999'];}}});
 let failure;await assert.rejects(f.engine.run(record,f.context),error=>{failure=error;return error.code==='validation'&&error.reason==='invalid_citation';});
 assert.equal(failure.researchTaskKey,'dossier:1:0');
 assert.ok(f.checkpoints.has('dossier:1:0:recovery'));assert.ok(!f.checkpoints.has('dossier:1:0'));assert.ok(!f.checkpoints.has('dossier:1:0:chapter:executive_summary'));
 for(const id of ['founder_fit','customer_problem','customer_segments','market_sizing','market_dynamics'])assert.ok(f.checkpoints.has('dossier:1:0:chapter:'+id));
 assert.equal(f.progress.at(-1).chaptersCompleted,5);assert.equal(f.reports.size,0);
 const event=f.events.find(e=>e.event==='task_failed');assert.equal(event.details.errorReason,'invalid_citation');
 await untilFirstReport(f,{previousFailure:{taskKey:failure.researchTaskKey,code:failure.code,reason:failure.reason}});
 const recovered=f.calls.filter(c=>c.kind==='dossier_chapter');assert.equal(recovered.length,1);assert.deepEqual(recovered[0].prompt.requestedSections.map(s=>s.id),['executive_summary']);assert.deepEqual(recovered[0].prompt.revisionDraft.sourceIds,['S999']);
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapters'&&c.prompt.requestedSections[0].id==='executive_summary').length,1,'The rejected six-chapter request must not run again');
 assert.equal(f.reports.get(1).report.sections.length,22);assert.equal(f.progress.at(-1).chaptersCompleted,22);assert.ok(f.progress.at(-1).completed<=PMF_TOTAL_TASKS);
});
test('an existing repeated batch failure switches immediately to chapter checkpoints and retains them after another interruption',async()=>{
 let rejected=false;
 const f=fixture({fault:({options,prompt,result})=>{if(!rejected&&options.kind==='dossier_chapter'&&prompt.requestedSections[0].id==='customer_problem'){rejected=true;result.data.sections[0].sourceIds=['S999'];}}});
 let failure;await assert.rejects(f.engine.run(record,{...f.context,previousFailure:{taskKey:'dossier:1:0',code:'validation',attempts:27}}),error=>{failure=error;return error.reason==='invalid_citation';});
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapters').length,0);assert.equal(failure.researchTaskKey,'dossier:1:0:chapter:customer_problem');
 assert.ok(f.checkpoints.has('dossier:1:0:chapter:executive_summary'));assert.ok(f.checkpoints.has('dossier:1:0:chapter:founder_fit'));assert.ok(!f.checkpoints.has(failure.researchTaskKey));
 await untilFirstReport(f,{previousFailure:{taskKey:failure.researchTaskKey,code:failure.code,reason:failure.reason}});
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter'&&c.prompt.requestedSections[0].id==='executive_summary').length,1);assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter'&&c.prompt.requestedSections[0].id==='customer_problem').length,2);
 assert.equal(f.reports.size,1);assert.equal(f.calls.filter(c=>c.kind==='agent_review').length,0);assert.equal(f.checkpoints.get('dossier:1:0').data.sections.length,6);
});
test('recovery preserves chapters across a request-budget failure and never bypasses request accounting',async()=>{
 const f=fixture();let chapterRequests=0;
 const reserveRequest=async meta=>{if(meta.maxOutputTokens===2400&&++chapterRequests===3)throw Object.assign(new Error('Configured request limit reached'),{code:'budget'});return f.context.reserveRequest(meta);};
 await assert.rejects(f.engine.run(record,{...f.context,reserveRequest,previousFailure:{taskKey:'dossier:1:0',code:'validation'}}),error=>error.code==='budget');
 assert.ok(f.checkpoints.has('dossier:1:0:recovery'));assert.ok(f.checkpoints.has('dossier:1:0:chapter:founder_fit'));
 await untilFirstReport(f,{previousFailure:{taskKey:'dossier:1:0:chapter:customer_problem',code:'budget'}});
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter').length,6);assert.equal(f.calls.filter(c=>c.kind==='dossier_chapters'&&c.prompt.requestedSections[0].id==='executive_summary').length,0);
 assert.equal(f.reports.size,1);assert.equal(f.reservations.length,f.calls.length);
});

test('short chapters, optional tables and citation-free assumptions complete without length-based repair',async()=>{
 const f=fixture({renderPageCount:35,fault:({options,result})=>{if(['dossier_chapters','dossier_chapter'].includes(options.kind))for(const section of result.data.sections){section.body=section.body.split(/\s+/).slice(0,177).join(' ');section.sourceIds=[];section.table={columns:[],rows:[]};}}});
 await untilFirstReport(f);assert.equal(f.reports.size,1);const report=f.reports.get(1).report;
 assert.equal(report.pageCount,35);assert.ok(report.sections.every(section=>wordCount(section.body)===177));assert.ok(report.sections.every(section=>section.table.rows.length===0&&section.sourceIds.length===0));assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter').length,0);
});

test('a saved 177-word draft rejected by an older deployment is reused without another model request',async()=>{
 const f=fixture(),sources=Array.from({length:16},(_,i)=>({id:'S'+String(i+1).padStart(3,'0'),url:'https://public.example/'+i}));
 const raw=makeDossierPart({requestedSections:[DOSSIER_SECTIONS[0]],plan:{id:1,name:'Existing draft'},research:{sources}}).sections[0];raw.body=raw.body.split(/\s+/).slice(0,177).join(' ');raw.sourceIds=['S001'];
 f.checkpoints.set('dossier:1:0:recovery',{version:1,provider:'openai'});f.checkpoints.set('dossier:1:0:chapter:executive_summary:draft',{version:1,provider:'openai',section:raw});
 await untilFirstReport(f,{previousFailure:{taskKey:'dossier:1:0:chapter:executive_summary',code:'validation',reason:'chapter_length'}});
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter'&&c.prompt.requestedSections[0].id==='executive_summary').length,0);assert.equal(f.reports.get(1).report.sections[0].body,raw.body);assert.equal(f.checkpoints.get('dossier:1:0:chapter:executive_summary').recoveredDraft,true);
});


test('legacy proposal 16 draft receives precise citation repair diagnostics and retains the first 15 PDFs',async()=>{
 let reject=true;
 const f=fixture({provider:'gemini',fault:({options,prompt,result})=>{
  if(reject&&options.kind==='dossier_chapters'&&prompt.plan.id===16){reject=false;result.data.sections[0].sourceIds=['concept','brief','S007','S012'];}
  if(options.kind==='dossier_chapter'){
   assert.equal(prompt.plan.id,16);
   assert.deepEqual(prompt.validationIssues,[{reason:'invalid_citation',chapterId:'executive_summary',invalidSourceIds:['concept','brief']}]);
   assert.ok(prompt.citationPolicy.allowedSourceIds.includes('S007'));
   assert.ok(prompt.citationPolicy.allowedSourceIds.includes('P016S01'));
   assert.ok(!prompt.citationPolicy.allowedSourceIds.includes('brief'));
   assert.match(prompt.correctionDirective,/assumptions/);
  }
 }});
 await assert.rejects(f.engine.run(record,f.context),error=>error.reason==='invalid_citation');
 assert.equal(f.reports.size,15);
 const savedReports=structuredClone([...f.reports]);
 const draftKey='dossier:16:0:chapter:executive_summary:draft';
 const draft=f.checkpoints.get(draftKey);delete draft.citationRepairVersion;delete draft.citationFailures;
 const before=f.calls.length,controller=new AbortController();
 await assert.rejects(f.engine.run(record,{...f.context,signal:controller.signal,report:async value=>{if(value.reportsCompleted===16)controller.abort();}}),error=>error.name==='AbortError');
 assert.equal(f.reports.size,16);
 for(const [id,saved] of savedReports)assert.deepEqual(f.reports.get(id),saved);
 assert.deepEqual(f.renders,Array.from({length:16},(_,i)=>i+1));
 assert.equal(f.calls.slice(before).filter(c=>c.kind==='dossier_chapter').length,1);
 assert.equal(f.calls.slice(before).filter(c=>['research','plan_research','concepts','plans'].includes(c.kind)).length,0);
 assert.ok(f.events.some(e=>e.taskKey==='dossier:16:0:chapter:executive_summary'&&e.event==='response_correction_prepared'));
});

test('persistent invalid chapter citations stop automatic repair after three rejected answers without accepting the draft',async()=>{
 let reject=true;
 const f=fixture({fault:({options,result})=>{if(reject&&['dossier_chapters','dossier_chapter'].includes(options.kind))result.data.sections[0].sourceIds=['brief','concept'];}});
 for(const expected of ['invalid_citation','invalid_citation','citation_repair_exhausted']){
  const before=f.reservations.length;
  await assert.rejects(f.engine.run(record,f.context),error=>error.code==='validation'&&error.reason===expected);
  assert.ok(f.reservations.length>before,'Every rejected model answer still uses the normal request ledger');
 }
 assert.equal(f.checkpoints.get('dossier:1:0:chapter:executive_summary:draft').citationFailures,3);
 assert.equal(f.checkpoints.has('dossier:1:0:chapter:executive_summary'),false);
 assert.equal(f.reports.size,0);
 assert.equal(f.calls.filter(c=>c.kind==='dossier_chapter').length,2);
 reject=false;
 await untilFirstReport(f);
 assert.equal(f.reports.size,1);
 assert.ok(f.reports.get(1).report.sections.every(section=>!section.sourceIds.includes('brief')));
});

test('detailed PDF analysis and specialist reviews retain the existing website and valid W evidence',async()=>{
 const snapshot={url:'https://existing-company.com',status:'ready',pages:[{id:'W001',url:'https://existing-company.com/services',title:'Inspection service',text:'Published industrial inspection service and manufacturing audience.',retrievedAt:'2026-12-12T10:00:00Z'}],gaps:[]};
 const f=fixture({expectedReports:1,renderer:renderDossierPdf,fault:({options,result})=>{if(['dossier_chapters','dossier_chapter'].includes(options.kind))for(const section of result.data.sections)section.sourceIds=['W001'];}});
 await f.engine.run({...record,params:{...record.params,planCount:1,website:snapshot.url}},{...f.context,websiteContext:snapshot});
 const report=f.reports.get(1).report;assert.equal(report.brief.existingWebsite.pages[0].text,snapshot.pages[0].text);assert.ok(report.sources.some(source=>source.id==='W001'&&source.originStage===0));assert.ok(report.sections.every(section=>section.sourceIds.includes('W001')));assert.ok(f.calls.every(call=>call.prompt.brief.existingWebsite.pages.length===1));
});

test('a local PDF failure is exported with its artifact step; Resume renders saved chapters without repeating model writing',async()=>{
 let failure=true;const f=fixture({expectedReports:1,renderer:dossier=>{if(failure)throw new DossierPdfError('PRIVATE_PDF_FAILURE','pdf_source');return renderDossierPdf(dossier);}}),one={...record,params:{...record.params,planCount:1}};
 await assert.rejects(f.engine.run(one,f.context),error=>error.code==='dossier_pdf'&&error.researchTaskKey==='dossier:1:pdf');
 assert.equal(f.calls.length,14);assert.equal(f.checkpoints.size,14);assert.equal(f.reports.size,0);
 const event=f.events.find(event=>event.event==='artifact_failed');assert.equal(event.taskKey,'dossier:1:3');assert.equal(event.details.artifactTaskKey,'dossier:1:pdf');assert.equal(event.details.errorReason,'pdf_source');assert.ok(!JSON.stringify(event).includes('PRIVATE_PDF_FAILURE'));
 const diagnostic=researchFailure({code:'dossier_pdf',reason:'pdf_source',researchTaskKey:'dossier:1:pdf'},{provider:'gemini',occurredAt:1});assert.equal(diagnostic.taskLabel,'PDF rendering and storage for proposal 1');assert.equal(diagnostic.reason,'pdf_source');
 failure=false;const output=await f.engine.run(one,f.context);assert.equal(output.ideas.length,1);assert.equal(f.reports.size,1);assert.equal(f.calls.filter(call=>call.kind==='research').length,8);assert.equal(f.calls.filter(call=>call.kind==='plans').length,1);assert.equal(f.calls.filter(call=>call.kind==='dossier_chapters').length,4);assert.equal(f.calls.filter(call=>call.kind==='agent_review').length,22);assert.ok(f.events.some(event=>event.event==='artifact_saved'&&event.details.pageCount>=24));
});
