import {OpenAIRequestError,validateSchema} from './openai-client.mjs';

export const DOSSIER_VERSION=1;
export const DOSSIER_PAGE_COUNT=24;
export const DOSSIER_SECTIONS=[
  ['executive_summary','Executive summary','Investment thesis, offer, customer benefit, decision gates and reasons to stop.'],
  ['founder_fit','Project scope and founder fit','Fit to the saved industry, Europe or chosen market, capital, payback target, strengths, innovation and diversity settings.'],
  ['customer_problem','Customer problem and current alternatives','Specific workflow, cost of the problem, current workaround and evidence still needed.'],
  ['customer_segments','Customers and buying process','Primary and secondary ICP, buyer/user/budget holder, procurement, adoption barriers and a reachable beachhead.'],
  ['market_sizing','TAM, SAM and SOM','Define Total Addressable Market, Serviceable Available Market and Serviceable Obtainable Market. Show a bottom-up calculation, geography, year, currency, customer counts, spend, reach and capacity assumptions. Cite measured inputs; label unsupported inputs as hypotheses. Do not invent precision or claim the whole TAM is reachable.'],
  ['market_dynamics','Market dynamics and regulation','Demand drivers, timing, relevant regulation, applicable standards, geography, sources and unresolved legal checks.'],
  ['customer_validation','Customer discovery and validation','Interview recruitment, questions, sample targets, willingness-to-pay tests, success/failure thresholds and evidence needed before funding.'],
  ['competitors','Competitor landscape','Compare at least three named actual competitors or clearly identified alternative categories. Cite public offers and prices with retrieval dates where available; record unavailable data. Never invent a competitor or verified price.'],
  ['positioning','Positioning and defensibility','Comparison criteria, tradeoffs, entry barriers, imitation risks and defensibility tests; do not claim a moat without evidence.'],
  ['offer','Product, service and value proposition','Detailed initial offer, MVP scope, exclusions, customer outcome, acceptance criteria and expansion path.'],
  ['business_model','Business model and revenue mechanics','Payer, charging unit, revenue streams, contract terms, delivery costs, retention and working capital mechanics.'],
  ['unit_economics','Pricing and unit economics','Use the supplied canonical financial model. Explain price, variable cost, contribution margin, fixed costs, acquisition/payback assumptions and sensitivities. Distinguish modeled values from observed results.'],
  ['technology','Technology and delivery architecture','Build/buy decisions, integrations, data/security, operational dependencies, technical feasibility and proof-of-concept tests.'],
  ['operations','Operating model and suppliers','Delivery workflow, capacity, supplier selection, quality, service levels, continuity, contracts and measurable acceptance tests.'],
  ['go_to_market','Go-to-market and sales plan','Channel experiments, funnel, messaging, sales cycle, qualification, acquisition assumptions, launch sequence and stop/go criteria.'],
  ['implementation','Implementation roadmap','Work breakdown with concrete deliverables, owners, dependencies, week ranges and stage gates across the first twelve months.'],
  ['team','Team, responsibilities and RACI','Named roles rather than invented people, hiring/contracting needs, responsible/accountable/consulted/informed assignments and capability gaps.'],
  ['budget','Startup budget and funding plan','Reconcile to the canonical initial investment and saved capital. Itemize setup, pilot, technology/equipment, working capital and contingency, identify quote requirements, and do not imply confirmed funding. Use a budget table if useful.'],
  ['forecast','Financial forecast and cash runway','Reconcile to the canonical model. Explain month-by-month ramp assumptions, cash needs, revenue versus profit versus cash, break-even, taxes/VAT exclusions, runway, ROI and payback limitations. Use a forecast table if useful.'],
  ['risks','Risk register and mitigations','At least five distinct commercial, financial, technical, operational or regulatory risks, likelihood/impact, early warning, mitigation owner, residual risk and contingency. Use a risk table if useful.'],
  ['scenarios','Scenarios, KPIs and decision gates','Downside/base/upside assumptions, sensitivity to price/volume/cost/delay, leading and lagging KPIs, thresholds, review cadence and kill criteria. Use a scenario table if useful.'],
  ['due_diligence','Evidence, gaps and due diligence','Separate sourced facts, derived estimates and hypotheses; document source dates/coverage, critical unknowns, validation owners and next diligence actions. Source links appear on the relevant pages.']
].map(([id,title,instruction])=>({id,title,instruction}));
export const DOSSIER_PARTS=[DOSSIER_SECTIONS.slice(0,6),DOSSIER_SECTIONS.slice(6,12),DOSSIER_SECTIONS.slice(12,17),DOSSIER_SECTIONS.slice(17)];
const str=(minLength,maxLength)=>({type:'string',minLength,maxLength});
const arr=(items,minItems,maxItems)=>({type:'array',items,minItems,maxItems});
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const dossierPartSchema=sections=>obj({sections:arr(obj({id:{type:'string',enum:sections.map(section=>section.id)},body:str(1,200000),sourceIds:arr(str(2,20),0,160),table:obj({columns:arr(str(0,10000),0,12),rows:arr(arr(str(0,10000),0,12),0,1000)})}),sections.length,sections.length)});
const fail=(message,reason='invalid_schema',validationDetails)=>{throw Object.assign(new OpenAIRequestError(message,'validation'),{reason,...(validationDetails?{validationDetails}:{})});};
export const wordCount=text=>String(text).trim().split(/\s+/u).filter(Boolean).length;
export function normalizeDossierTable(table={columns:[],rows:[]}){
  const width=Math.max(table.columns.length,...table.rows.map(row=>row.length));
  if(!width)return {columns:[],rows:[]};
  return {columns:Array.from({length:width},(_,i)=>table.columns[i]||'Column '+(i+1)),rows:table.rows.map(row=>Array.from({length:width},(_,i)=>row[i]||''))};
}
export function validateDossierPart(data,sections,registry){
  validateSchema(data,dossierPartSchema(sections));
  const ids=new Set(data.sections.map(section=>section.id));
  if(ids.size!==sections.length||sections.some(section=>!ids.has(section.id)))fail('A detailed analysis is missing a required chapter.');
  for(const section of data.sections){
    if(!section.body.trim())fail('A detailed analysis chapter has no content.');
    const invalidSourceIds=section.sourceIds.filter(id=>!registry.has(id));
    if(invalidSourceIds.length)fail('A detailed analysis cites a source not retrieved in this run.','invalid_citation',{chapterId:section.id,invalidSourceIds:[...new Set(invalidSourceIds)]});
  }
  return sections.map(spec=>{const section=data.sections.find(section=>section.id===spec.id);return {...section,title:spec.title,sourceIds:[...new Set(section.sourceIds)],table:normalizeDossierTable(section.table)};});
}
export function canonicalFinancialModel(plan,brief){
  if(plan.forgeVenture){const f=plan.financials,tier=plan.forgeVenture.annualTiers.find(t=>t.id==='starter'),monthlyEquivalent=tier.annualPriceEur/12,revenue=monthlyEquivalent*f.expectedMonthlyUnits,contribution=(monthlyEquivalent-f.variableCostPerUnit)*f.expectedMonthlyUnits;return {...f,price:monthlyEquivalent,annualPriceEur:tier.annualPriceEur,annualTiers:plan.forgeVenture.annualTiers,capitalLimit:brief.capital,monthlyRevenueEstimate:revenue,monthlyContributionEstimate:contribution,monthlyOperatingProfitEstimate:contribution-f.monthlyFixedCosts,monthlyOperatingCashEstimate:null,breakEvenMonthlyUnits:monthlyEquivalent>f.variableCostPerUnit?f.monthlyFixedCosts/(monthlyEquivalent-f.variableCostPerUnit):null,paybackMonths:null,roiPercent:null,paybackHorizonMonths:brief.roi,currency:'EUR',cashFlowModeled:false,status:'Annual subscription only. price is an internal monthly revenue equivalent, not a monthly offer; expectedMonthlyUnits means assumed active annual accounts and variableCostPerUnit is monthly serving cost per account. Annual cash collection dates, churn/renewal, pilot refunds and partner payouts are not modeled here. Operating profit is not recurring monthly cash; payback and cash ROI remain unknown.'};}

  const f=plan.financials,revenue=f.price*f.expectedMonthlyUnits,contribution=(f.price-f.variableCostPerUnit)*f.expectedMonthlyUnits,cash=contribution-f.monthlyFixedCosts;
  return {...f,capitalLimit:brief.capital,monthlyRevenueEstimate:revenue,monthlyContributionEstimate:contribution,monthlyOperatingCashEstimate:cash,breakEvenMonthlyUnits:f.price>f.variableCostPerUnit?f.monthlyFixedCosts/(f.price-f.variableCostPerUnit):null,paybackMonths:cash>0?f.initialInvestment/cash:null,roiPercent:(cash*brief.roi/f.initialInvestment-1)*100,paybackHorizonMonths:brief.roi,currency:'EUR',status:'Unvalidated planning assumptions; revenue is not profit or collected cash.'};
}
const roleSections={technical:['technology','implementation'],research:['market_sizing','due_diligence'],pmf:['customer_problem','customer_validation'],product:['offer','positioning'],market:['market_sizing','competitors'],finance:['budget','forecast'],economics:['unit_economics','scenarios'],vc:['positioning','business_model'],angel:['founder_fit','budget'],exit:['positioning','business_model'],gtm:['go_to_market','customer_segments'],marketing:['positioning','go_to_market'],sales:['customer_segments','go_to_market'],pricing:['unit_economics','business_model'],content:['positioning','go_to_market'],partnerships:['operations','go_to_market'],legal:['market_dynamics','risks'],operations:['operations','implementation'],delivery:['technology','implementation'],support:['offer','operations'],data:['customer_validation','scenarios'],risk:['risks','scenarios']};
export function dossierReviewExtract(dossier,agent){
  const wanted=new Set([...(roleSections[agent.id]||['executive_summary','due_diligence']),'risks']);
  return {ideaId:dossier.ideaId,pageCount:dossier.pageCount,sections:dossier.sections.filter(section=>wanted.has(section.id)).map(section=>({...section})),coverage:'These are complete role-relevant chapters from the saved detailed analysis. Other chapters are not included in this request; do not claim to have independently reviewed them.'};
}
