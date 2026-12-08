// Test-only, explicitly hypothetical content. Never use this fixture as a
// real business analysis or as an application fallback when AI is unavailable.
const euro=value=>'EUR '+Math.round(Number(value)||0).toLocaleString('en-GB');
const topics={
  executive_summary:'Compare the proposed offer, customer benefit and investment thesis before making a funding decision. State the conditions that would invalidate this proposal rather than presenting an attractive narrative as proof.',
  founder_fit:'Match the proposed scope to the founder strengths, available capital and chosen market. Identify capability gaps and separate an ambition for innovation from evidence that a new approach is practical.',
  customer_problem:'Observe the existing customer workflow and document its cost, frequency and current workaround. Identify who experiences the problem, who controls its budget and which alternatives already solve it adequately.',
  customer_segments:'Define a reachable beachhead by customer size, task, geography and buying process. Separate the user, economic buyer and procurement approver, then test access to each role before forecasting sales.',
  market_sizing:'Use a bottom-up TAM formula of eligible customers multiplied by annual spending. Restrict SAM by reachable geography and service fit. Bound SOM by qualified leads, conversion, annual purchase value and delivery capacity. All customer counts in this fixture are hypothetical.',
  market_dynamics:'Review demand timing, economic drivers and applicable regulation in the chosen geography. Separate dated public evidence from legal questions that require a qualified review before implementation or contracting.',
  customer_validation:'Recruit representative buyers and users independently, document contrary answers and test willingness to pay. Define success and failure thresholds before conducting the interviews so weak interest cannot be relabeled as demand.',
  competitors:'Compare named sourced offers only when those sources exist. Otherwise identify in-house work, specialist service providers and doing nothing as alternative categories, with public prices and performance left explicitly unknown.',
  positioning:'Compare customer outcomes, price, adoption effort and delivery reliability against current alternatives. Treat defensibility as a hypothesis and identify the observable behavior that would demonstrate a sustainable advantage.',
  offer:'Define the initial offer, customer acceptance criteria, delivery boundaries and exclusions. Keep the minimum viable scope narrow enough to test reliably, with future expansion conditional on successful paid usage.',
  business_model:'Identify the payer, charging unit, delivery obligation and retention mechanism. Separate recurring revenue assumptions from one-time implementation work and describe how payment terms affect working capital requirements.',
  unit_economics:'Use the canonical price, variable unit cost, monthly volume and fixed costs without changing the base case. Explain contribution margin, break-even units and the sensitivity to delayed acquisition and higher delivery effort.',
  technology:'Separate proven components from untested integrations and build decisions. Define a proof of concept, measurable technical acceptance criteria, dependencies, data protection requirements and a recovery plan if the architecture fails.',
  operations:'Map the delivery workflow, capacity ceiling, supplier selection and quality checks. Identify continuity dependencies and contractual acceptance criteria before assuming that a pilot can become a repeatable commercial service.',
  go_to_market:'Test a defined message with a reachable customer group through bounded channel experiments. Track qualified conversations, sales cycle, paid pilots and acquisition effort separately, with stop criteria for weak conversion.',
  implementation:'Sequence discovery, specification, pilot delivery and commercial rollout through relative week ranges. Assign an owner and acceptance criterion to each milestone, record dependencies and avoid treating an unfinished pilot as launch readiness.',
  team:'Use named roles rather than invented employees and document capability gaps. Assign responsibility, accountability, consultation and information duties explicitly, with contracting or hiring conditional on measured delivery needs.',
  budget:'Reconcile equipment, setup, working capital and contingency to the canonical initial investment. Treat every amount as an illustrative allocation requiring supplier quotes, and verify that the total remains within the saved capital constraint.',
  forecast:'Distinguish booked sales, gross contribution, operating profit and collected cash. Describe the assumed monthly ramp and payment timing, reconcile the stabilized model and explain why payback can disappear in a downside case.',
  risks:'Evaluate demand, acquisition, technical delivery, liquidity and compliance risks separately. For each risk assign likelihood, impact, an early warning, a mitigation owner, a residual exposure and a contingency decision.',
  scenarios:'Compare downside, base and upside assumptions for price, volume, unit cost and launch delay. Track leading indicators and cash exposure at scheduled decision gates, with explicit kill criteria rather than an automatic continuation.',
  due_diligence:'Separate retrieved facts, derived estimates and unvalidated hypotheses. Maintain source dates and coverage limits, identify the unknowns that could reverse the decision and assign concrete next diligence actions to responsible roles.'
};

function tableFor(id,financial={}){
  const investment=Number(financial.initialInvestment)||50000;
  if(id==='budget')return {columns:['Budget item','Hypothetical allocation','Validation'],rows:[['Equipment and setup',euro(investment*.5),'Supplier quotes required'],['Pilot delivery',euro(investment*.25),'Measured pilot estimate'],['Working capital',euro(investment*.15),'Payment terms unverified'],['Contingency',euro(investment*.1),'Release at decision gate']]};
  if(id==='forecast')return {columns:['Forecast period','Modeled revenue','Modeled operating cash'],rows:[['Launch month','EUR 0','Initial investment '+euro(investment)],['Stabilized month',euro(financial.monthlyRevenueEstimate),'Forecast '+euro(financial.monthlyOperatingCashEstimate)],['Downside test','Volume20% below base','Recalculate cost and cash']]};
  if(id==='risks')return {columns:['Risk and warning','Mitigation owner','Residual exposure'],rows:[['Demand: no paid pilot','Founder: buyer discovery','Willingness to pay unknown'],['Delivery: missed acceptance','Delivery lead: bounded trial','Integration effort unknown'],['Liquidity: late payment','Finance role: cash gate','Runway may shorten'],['Compliance: approval gap','Legal role: local review','Rules need verification']]};
  if(id==='scenarios')return {columns:['Illustrative case','Assumptions','Decision gate'],rows:[['Downside','Volume-20%,cost+15%,delay8weeks','Stop if cash exceeds capital'],['Base','Canonical model,still unvalidated','Continue after paid pilot'],['Upside','Volume+20%,same capacity limit','Expand only after delivery proof']]};
  return {columns:[],rows:[]};
}

/** Match the model prompt contract used by live-pmf's dossier_chapters tasks. */
export function makeDossierPart(prompt){
  if(!Array.isArray(prompt?.requestedSections)||!prompt.requestedSections.length)throw new Error('Test dossier prompt needs requestedSections.');
  const plan=prompt.plan||prompt.concept||{},identity=String(plan.name||'Test proposal')+' (idea '+String(plan.id||prompt.concept?.id||1)+')';
  const registry=prompt.research?.sources||[],local=registry.find(source=>source.id?.startsWith('P'+String(plan.id||1).padStart(3,'0')+'S'))||registry.find(source=>source.id?.startsWith('P'));
  const sourceIds=[...new Set([local?.id,registry.find(source=>source.id!==local?.id)?.id].filter(Boolean))];
  if(!sourceIds.length)throw new Error('Test dossier prompt needs retrieved sources with IDs.');
  return {sections:prompt.requestedSections.map(section=>{
    const paragraphs=[
      'TEST FIXTURE ONLY: This chapter concerns '+section.title.toLowerCase()+' for '+identity+'. It contains fictional planning assumptions for software verification, not researched market advice. '+(topics[section.id]||'Investigate this specific decision with attributable evidence and a bounded customer test.'),
      'A practical pilot begins with one measured workflow and a documented baseline. The founder owns the commercial decision, a delivery lead owns the trial setup, and the customer approves the acceptance criteria. Record the quality rate, operator time, maintenance effort and safety review results using consistent definitions before and after the trial.',
      'Financial values are assumptions rather than verified demand. Estimate the reachable customer count, annual purchase frequency and net price separately. Apply an explicit conversion funnel and delivery capacity ceiling when estimating obtainable revenue. Reduce conversion and increase delivery effort together in the downside case because these risks can occur in the same account.',
      'Interview purchasing and operational stakeholders independently, compare the proposed service with in-house work and existing suppliers, and obtain written quotes for the largest cost items. A positive signal requires a paid trial or a documented purchasing step. Interest without a budget, deadline and responsible buyer remains an unresolved hypothesis.',
      'Review the pilot at a scheduled decision gate. Continue only if the measured benefit exceeds the agreed operating threshold and the remaining delivery cost fits the available capital. Assign every unresolved issue an owner, completion date and consequence. Preserve contrary evidence so the investment decision can change when assumptions fail.',
      'Maintain a dated assumptions register alongside the retrieved source material. Record who supplied each estimate, which market and period it covers and whether it is independently verified. Reconcile the largest uncertainties with the actual implementation capacity before turning this hypothetical opportunity into a funding request.'
    ];
    return {id:section.id,body:paragraphs.join('\n\n'),sourceIds,table:tableFor(section.id,prompt.canonicalFinancialModel)};
  })};
}
