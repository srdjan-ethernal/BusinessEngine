// Simulation provider for the first server release. No external model or market data is used.
// Score/ranking parity with the static demo is covered by integration tests.
const AGENTS = [
  {id:'technical',name:'Technical architect',role:'Solution feasibility',category:'Product',description:'Checks the technical assumptions behind an idea, existing components and development complexity.',input:'Solution description, technology and available team.',output:'Independent feasibility score, development plan and technical risks.',phases:[1,2,3,4],code:'A01'},
  {id:'research',name:'User researcher',role:'Customer problems',category:'Product',description:'Assesses the severity of the problem, existing alternatives and the quality of evidence from customer interviews.',input:'Customer profile, problem and demo interview responses.',output:'Needs assessment and questions that still require validation.',phases:[1,2,3,4],code:'A03'},
  {id:'pmf',name:'PMF analyst',role:'Demand and value',category:'Product',description:'Assesses how well the problem, value proposition and customer willingness to pay align.',input:'Business plan, ideal customer profile and signals of interest.',output:'Independent product–market fit score and a proposed next experiment.',phases:[1,2,3,4],code:'A04'},
  {id:'product',name:'Product strategist',role:'Offer and scope',category:'Product',description:'Separates the initial offer from future features and determines what must be ready before offering paid pilots.',input:'Solution, customer expectations and pilot timeline.',output:'Minimum viable offer, scope and acceptance criteria.',phases:[1,2,3,4],code:'A05'},
  {id:'market',name:'Market analyst',role:'Segments and competitors',category:'Product',description:'Compares the size of the reachable market segment, competing offers and barriers to entry.',input:'Region, segment, competitors and number of reachable customer accounts.',output:'Market opportunity score and priority segments.',phases:[1,2,3,4],code:'A06'},
  {id:'finance',name:'Financial analyst',role:'Investment and ROI',category:'Capital',description:'Assesses investment requirements, cash flow and payback time using clearly stated assumptions.',input:'Initial capital, costs, prices and sales scenario.',output:'ROI estimate, payback period and sensitivity analysis.',phases:[1,2,3,4],code:'A07'},
  {id:'economics',name:'Unit economics expert',role:'Margins and acquisition costs',category:'Capital',description:'Checks the economics of each sale or subscription, service costs and customer acquisition costs.',input:'Pricing, delivery costs, customer acquisition cost and retention.',output:'Margin assessment, revenue-to-cost ratio and break-even point.',phases:[1,2,3,4],code:'A08'},
  {id:'vc',name:'Venture capital analyst',role:'Scaling and investment',category:'Capital',description:'Assesses growth potential, the size of the investment opportunity and future funding needs.',input:'Market, growth, capital requirements and business model.',output:'Investment readiness score and conditions for the next funding round.',phases:[1,2,3,4],code:'A09'},
  {id:'angel',name:'Angel investor',role:'Early validation',category:'Capital',description:'Assesses the team, early traction and how a small investment could accelerate testing of key assumptions.',input:'Founder advantages, pilot plan and early demand signals.',output:'Early investment readiness score and pilot objectives.',phases:[1,2,3,4],code:'A10'},
  {id:'exit',name:'Exit strategist',role:'Long-term value',category:'Capital',description:'Assesses which capabilities, customers and intellectual property could create value for a future buyer of the business.',input:'Business model, intellectual property, customer base and revenue mix.',output:'Strategic value assessment and potential exit scenarios.',phases:[1,2,3,4],code:'A12'},
  {id:'gtm',name:'Go-to-market strategist',role:'Reaching customers',category:'Growth',description:'Combines the region, ideal customer profile, channels and initial offer into a market launch plan.',input:'Selected business plan, founder advantages and region.',output:'Independent go-to-market score, channel priorities and a plan for the first customers.',phases:[1,2,3,4],code:'A13'},
  {id:'marketing',name:'Marketing strategist',role:'Campaigns and experiments',category:'Growth',description:'Assesses experiments with equal starting budgets and compares measurable signals of interest.',input:'Campaigns, budget allocation, visits and conversions.',output:'Marketing performance score and a proposed next experiment.',phases:[1,2,3,4],code:'A14'},
  {id:'sales',name:'Sales expert',role:'Paid pilots and annual sales',category:'Growth',description:'Assesses the sales process, lead quality and the reliability of paid-pilot and annual-offer evidence.',input:'Leads, conversations, offers and demo order confirmations.',output:'Sales readiness score and priority sales activities.',phases:[1,2,3,4],code:'A15'},
  {id:'pricing',name:'Pricing expert',role:'Pricing and packages',category:'Growth',description:'Assesses packages, billing models and price relative to value for different customer types.',input:'Ideal customer profile, product benefits, competing offers and costs.',output:'Proposed packages, pricing and a willingness-to-pay test.',phases:[1,2,3,4],code:'A16'},
  {id:'content',name:'Content expert',role:'Messaging and credibility',category:'Growth',description:'Checks whether the website, catalog and messaging clearly explain the problem, offer and next step.',input:'Landing page, catalog, emails and social posts.',output:'Messaging assessment and proposed content for each channel.',phases:[1,2,3,4],code:'A17'},
  {id:'partnerships',name:'Partnerships expert',role:'Partner channels',category:'Growth',description:'Assesses integrators, distributors and partner channels that could accelerate market access.',input:'Founder network, target markets and partner profile.',output:'Partner map, channel economics and a plan for the first partnerships.',phases:[1,2,3,4],code:'A18'},
  {id:'legal',name:'Legal expert',role:'Contracts and obligations',category:'Operations',description:'Identifies contractual, data and sales requirements to review before accepting paid pilots.',input:'Region, offer type, billing model and data flows.',output:'Legal questions and documents requiring expert review.',phases:[1,2,3,4],code:'A19'},
  {id:'operations',name:'Operations strategist',role:'Capacity and delivery',category:'Operations',description:'Checks whether the team can deliver the promised offer and support growing demand.',input:'Team, partners, suppliers and planned orders.',output:'Capacity plan, responsibilities and operational constraints.',phases:[1,2,3,4],code:'A20'},
  {id:'delivery',name:'Implementation expert',role:'Pilots and milestones',category:'Operations',description:'Assesses pilot timelines, dependencies and tasks needed to turn a preorder into a delivered product.',input:'Technical plan, responsibility matrix, milestones and customer requirements.',output:'Delivery plan, key dependencies and pilot acceptance criteria.',phases:[1,2,3,4],code:'A21'},
  {id:'support',name:'Customer success expert',role:'Service and retention',category:'Operations',description:'Checks onboarding, support and the service model, especially for Robot-as-a-Service offers.',input:'Offer, usage, service costs and service-level assumptions.',output:'Customer onboarding, support and retention tracking plan.',phases:[1,2,3,4],code:'A22'},
  {id:'data',name:'Data analyst',role:'Evidence and metrics',category:'Operations',description:'Checks metric consistency across phases and distinguishes interest from verified paid-pilot outcomes.',input:'Campaign costs, visits, leads, orders and demo evidence.',output:'Verified demo metrics, evidence quality and idea comparisons.',phases:[1,2,3,4],code:'A23'},
  {id:'risk',name:'Risk expert',role:'Independent critical review',category:'Operations',description:'Identifies decisive assumptions and tests whether conclusions hold under a less favorable scenario.',input:'Phase results, assumptions and planned decisions.',output:'Independent risk score and reasons to proceed or reject an idea.',phases:[1,2,3,4],code:'A24'}
];



  const STAGES = ['Product Market Fit', 'Go-To-Market', 'Marketing', 'Sales'];
  const CATEGORIES = ['Product', 'Capital', 'Growth', 'Operations'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));
  const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const number = value => numeric(value).toLocaleString('en-GB', {maximumFractionDigits: 1});
  const scoreLabel = value => numeric(value).toLocaleString('en-GB', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const money = value => numeric(value).toLocaleString('en-GB', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0});
  const excerpt = value => { const text = String(value || '').trim(); return text.length > 180 ? text.slice(0, 177) + '…' : text; };
  const route = value => typeof value === 'string' && value.startsWith('#') ? value : '#businesses';

  function hash(value) {
    let result = 0;
    for (const character of value) result = (result * 31 + character.charCodeAt(0)) >>> 0;
    return result;
  }

  function simulationParams(params){const copy={...params};if(copy.startStep===undefined||copy.startStep===2)delete copy.startStep;if(!copy.businessPlanId)delete copy.businessPlanId;if(!copy.gtmDocumentId)delete copy.gtmDocumentId;if(copy.innovationLevel===undefined||copy.innovationLevel==='standard')delete copy.innovationLevel;if(copy.ideaDiversity===undefined||copy.ideaDiversity==='balanced')delete copy.ideaDiversity;if(copy.planCount===undefined||copy.planCount===100)delete copy.planCount;delete copy.agentIds;return copy;}
  function simulationProposal(ctx,index,params){
    const novelty=['standard','incremental','innovative','disruptive','breakthrough','new_category'].includes(params.innovationLevel)?params.innovationLevel:'standard';
    const diversity=['concentrated','focused','balanced','broad','wide'].includes(params.ideaDiversity)?params.ideaDiversity:'balanced';
    const familyCount=diversity==='concentrated'?1:diversity==='focused'?Math.min(3,ctx.names.length):ctx.names.length;
    const segmentCount=diversity==='concentrated'?1:diversity==='focused'?Math.min(2,ctx.segments.length):ctx.segments.length;
    const nameIndex=index%familyCount,segmentIndex=Math.floor(index/familyCount)%segmentCount;
    const prefixes={standard:'',incremental:'Improved ',innovative:'New approach to ',disruptive:'Alternative model for ',breakthrough:'Advanced concept for ',new_category:'New category: '};
    const approaches={incremental:'Improve an established offer with a practical customer benefit.',innovative:'Combine familiar solutions into a new customer experience.',disruptive:'Test a different way to deliver or charge for an existing customer need.',breakthrough:'Explore a substantial technical or service advance and test its feasibility.',new_category:'Explore a new type of offer and test whether customers understand and need it.'};
    const scopes={concentrated:'Close variations of one core offer for the same customers.',focused:'Several related offers for a small set of customers.',broad:'Related offers for neighboring customer needs and sales channels.',wide:'Different business models and customer groups across the chosen industry value chain.'};
    let suffix='';
    if(diversity==='concentrated'||diversity==='focused')suffix=' · variation '+(Math.floor(index/(familyCount*segmentCount))+1);
    if(diversity==='broad')suffix=' · '+['adjacent customers','partner delivery','a new sales channel','a related service'][Math.floor(index/familyCount)%4];
    if(diversity==='wide')suffix=' · '+['value-chain services','a platform model','shared ownership','a licensing model','a new customer group'][index%5];
    return {name:prefixes[novelty]+ctx.names[nameIndex]+' '+ctx.segments[segmentIndex]+suffix,nameIndex,icpIndex:diversity==='concentrated'?0:diversity==='focused'?index%Math.min(2,ctx.icp.length):index%ctx.icp.length,innovationApproach:approaches[novelty],ideaScope:scopes[diversity]};
  }

  function scores(params, ideaId, stage, agents = AGENTS || []) {
    const seed = hash(JSON.stringify(simulationParams(params)));
    const index = Number(ideaId) - 1;
    return agents.filter(agent=>!Array.isArray(params.agentIds)||params.agentIds.includes(agent.id)).map((agent, agentIndex) => ({
      ...agent,
      score: 62 + (hash(seed + '|' + index + '|' + stage + '|' + (/^A\d+$/.test(agent.code)?Number(agent.code.slice(1))-1:agentIndex)) % 370) / 10
    }));
  }

  function average(ratings) {
    if (!ratings.length) return 0;
    return Math.round(ratings.reduce((total, rating) => total + rating.score, 0) / ratings.length * 10) / 10;
  }

  function evaluationContext(payload) {
    const params = payload.business?.params || {};
    const idea = payload.idea || {};
    const context = payload.context || {};
    const stage = Math.max(1, Math.min(4, numeric(payload.stage) || 1));
    const kind = context.kind || 'robot';
    const offer = kind === 'dropshipping' ? 'a curated store and supplier delivery' : kind === 'affiliate' ? 'comparison content and affiliate recommendations' : kind === 'custom' ? context.offer||'a proposed industry-specific product or service' : 'a robotic pilot, integration and service';
    const channels = kind === 'dropshipping' ? 'Instagram, search, content and email' : kind === 'affiliate' ? 'organic search, a newsletter and social media' : kind === 'custom' ? context.channels||'customer interviews, relevant communities and partnerships' : 'direct B2B outreach, LinkedIn and email';
    const stageEvidence = stage === 1 ? `Saved problem statement: ${excerpt(context.problem) || 'Customer problem still needs validation.'}`
      : stage === 2 ? `Proposed channels: ${channels}.`
      : stage === 3 ? `Demo campaign: ${number(idea.visits)} visits, ${number(idea.replies)} email replies and ${number(idea.subscribers)} subscriptions.`
      : `Simulated preorders: ${number(idea.preorders)}; order value: ${money(numeric(idea.preorders) * numeric(idea.price))}.`;
    const stageNext = stage === 1 ? 'Validate the customer problem before selecting the offer.'
      : stage === 2 ? 'Test the proposed offer and channel with a small customer sample.'
      : stage === 3 ? 'Connect campaign responses to qualified buyers and acquisition costs.'
      : 'Confirm order terms and delivery capacity before accepting a real payment.';
    return {params, idea, context, stage, kind, offer, channels, stageEvidence, stageNext};
  }

  function assessment(agent, view) {
    const {params: p, idea: x, context, stage, kind, offer, channels, stageEvidence, stageNext} = view;
    if(p.forgePolicyVersion===1&&x.forgeVenture){const v=x.forgeVenture;return {reasoning:agent.name+' examines this synthetic AI-first B2B proposal for '+v.buyerRole+'. '+['Research and role scores are preparation, not customer demand. Validate the domain data and held-out evaluation before selling.','The paid pilot needs frozen scope, baseline, target and measurement; annual tiers are separate follow-on offers.','LinkedIn is the only marketing network. Exact video and caption approval must precede publication; enquiries are simulated.','Paid, successful, refunded and guarantee-open pilots remain separate. Only a successful guarantee-closed pilot earns a 50% gross-price referral share.'][stage-1]+' This role summary and score are simulated, not an AI response or proof of model ownership.',evidence:['Proprietary AI: '+v.proprietaryModel.approach+'; status planned; actual rights and evaluation require evidence.','Gross pilot: '+money(v.paidPilot.grossPriceEur)+'; annual Starter / Growth / Enterprise: '+v.annualTiers.map(t=>money(t.annualPriceEur)).join(' / ')+'.',stage===4?'Synthetic example: three paid pilots, one successful and closed, one open, one refunded; no real money moved.':'Synthetic LinkedIn-only workflow; no external publication or customer result.'],next:'Review '+agent.role.toLowerCase()+' against licensed data, measured pilot criteria and real buyer evidence. Cash ROI and payback are not modeled.'};}

    const icp = x.icp || 'Target customer';
    const region = p.region || 'the target market';
    const model = context.model || 'The proposed business model';
    const roi = numeric(x.investment) > 0 ? Math.round((numeric(x.monthlyCash) * numeric(p.roi) / numeric(x.investment) - 1) * 100) : 0;
    const payback = numeric(x.monthlyCash) > 0 ? number(numeric(x.investment) / numeric(x.monthlyCash)) + ' months' : 'not yet established';
    const financialEvidence = `Demo investment: ${money(x.investment)}; assumed net cash flow: ${money(x.monthlyCash)} per month.`;
    const priceEvidence = `Demo offer price: ${money(x.price)}; model: ${model}.`;
    const audienceEvidence = `Target customer: ${icp}; market: ${region}.`;
    const briefing = {
      technical: {
        reasoning: `The idea proposes ${offer}, giving it a concrete implementation path. Technical readiness still depends on validating integrations and the scope of the first release.`,
        evidence: [`Solution in the brief: ${excerpt(context.solution) || offer + '.'}`, financialEvidence],
        next: kind === 'robot' ? 'Define the pilot interface, safety constraints and one measurable acceptance test.' : 'Prototype the core customer flow and check the supplier or content integrations.'
      },
      research: {
        reasoning: `The brief describes a problem for the target customer (${icp}), but a clear description alone does not establish demand. This review prioritizes the frequency and cost of the problem over general interest.`,
        evidence: [audienceEvidence, stageEvidence],
        next: 'Interview five target customers about their current workaround and the last time this problem occurred.'
      },
      pmf: {
        reasoning: `“${x.name}” connects a target customer to ${offer}. Its product–market fit still depends on whether the benefit is valuable enough to trigger a purchase or repeated use.`,
        evidence: [audienceEvidence, priceEvidence],
        next: stage >= 3 ? 'Ask qualified respondents to choose the offer at the stated price and record objections.' : 'Test the problem, value proposition and willingness to pay in one focused customer experiment.'
      },
      product: {
        reasoning: `The initial offer can be framed around ${offer}. Keeping the first version narrow helps distinguish the core customer benefit from features that add cost without validating demand.`,
        evidence: [priceEvidence, `Delivery assumptions: ${excerpt(context.plan) || 'Not yet specified.'}`],
        next: 'Define the minimum offer, exclusions and acceptance criteria that a first customer can understand.'
      },
      market: {
        reasoning: `The specified market, ${region}, gives the idea a starting segment. The demo audience estimate is useful for comparison, but reachable accounts and competitor alternatives still need verification.`,
        evidence: [audienceEvidence, `Illustrative addressable audience: ${number(1000 + numeric(x.id) * 87)} potential customers.`],
        next: 'Build a small list of reachable customers and compare three existing alternatives in this segment.'
      },
      finance: {
        reasoning: `The model compares the initial investment with assumed monthly net cash flow. Its ${roi}% illustrative ROI over ${number(p.roi)} months is sensitive to sales volume and delivery costs.`,
        evidence: [financialEvidence, `Available capital: ${money(p.capital)}; modeled payback: ${payback}.`],
        next: 'Recalculate cash flow with lower sales, higher costs and a delayed launch.'
      },
      economics: {
        reasoning: `The “${model}” model needs a positive contribution after acquisition, delivery and support costs. The demo price and cash flow do not yet establish an observed margin per customer.`,
        evidence: [priceEvidence, financialEvidence],
        next: 'Itemize one transaction and set the maximum affordable acquisition cost before scaling.'
      },
      vc: {
        reasoning: `The idea has a defined customer and revenue model, which makes its growth assumptions testable. Repeatable acquisition and expansion beyond ${region} remain unproven in this demo.`,
        evidence: [audienceEvidence, `Initial capital constraint: ${money(p.capital)}.`],
        next: 'Define a repeatable sales channel and the evidence required before seeking growth capital.'
      },
      angel: {
        reasoning: `Founder strengths can reduce the cost and time of the first experiment for “${x.name}”. This review looks for a small pilot that tests a decisive assumption before committing more capital.`,
        evidence: [`Founder strengths: ${excerpt(p.advantages) || 'Not provided.'}`, `Planned investment: ${money(x.investment)}.`],
        next: 'Choose one founder advantage to use in a low-cost pilot and define a clear success threshold.'
      },
      exit: {
        reasoning: `Long-term value would come from repeatable revenue, customer relationships and ownership of useful assets. The “${model}” model needs evidence that value can persist beyond the founder's daily work.`,
        evidence: [priceEvidence, `Proposed offer: ${offer}.`],
        next: 'Record ownership of key assets and identify which customer or delivery processes are transferable.'
      },
      gtm: {
        reasoning: `The route to the target customer (${icp}) combines ${channels}. A channel list is a useful starting point; prioritization depends on where this specific audience can be reached economically.`,
        evidence: [audienceEvidence, stageEvidence],
        next: 'Pick one primary channel, a specific offer and a measurable goal for the first customer test.'
      },
      marketing: {
        reasoning: stage >= 3 ? `The simulated responses show activity around “${x.name}”, but visits and subscriptions are weaker evidence than qualified buying intent. Compare channels by cost and lead quality before expanding the budget.` : `The proposed ${channels} can expose the offer to the target audience. Campaign performance is not available at this stage, so the review focuses on test design and measurable goals.`,
        evidence: [stageEvidence, stage >= 3 ? `Illustrative budget per idea: ${money(numeric(p.capital) * (stage === 3 ? 0.1 : 0.2) / Math.max(1,Math.ceil((p.planCount||100)/2**(stage-1))))}.` : priceEvidence],
        next: 'Run one controlled campaign with consistent budgets and track qualified responses alongside traffic.'
      },
      sales: {
        reasoning: stage === 4 ? `The ${number(x.preorders)} simulated preorders are stronger demo signals than traffic alone. They still require confirmed terms, customer identity and a delivery commitment to become real orders.` : `The ${money(x.price)} offer gives sales a concrete proposal to test. This stage has no confirmed real orders, so objections and qualified conversations matter more than a large contact list.`,
        evidence: [priceEvidence, stageEvidence],
        next: 'Define qualification criteria and record one clear next commitment for each prospect.'
      },
      pricing: {
        reasoning: `The price of ${money(x.price)} must be credible relative to the benefit for the target customer (${icp}). The model supplies a starting price, while willingness to pay and package preferences remain assumptions.`,
        evidence: [priceEvidence, financialEvidence],
        next: 'Compare two clearly described packages and ask customers to choose at the stated prices.'
      },
      content: {
        reasoning: `The message for “${x.name}” should explain who it helps, what changes and what to do next. Content credibility depends on clear claims and supporting evidence rather than broad promises.`,
        evidence: [`Proposed content channels: ${channels}.`, `Existing website: ${p.website || 'Not provided.'}`],
        next: 'Write one landing-page headline, one concrete benefit and one call to action for the target customer.'
      },
      partnerships: {
        reasoning: `Partners could improve access to ${region} or support delivery of ${offer}. Their value depends on incentives, responsibilities and whether the customer relationship stays clear.`,
        evidence: [`Founder network and strengths: ${excerpt(p.advantages) || 'Not provided.'}`, audienceEvidence],
        next: 'List three relevant partners and propose a specific customer benefit and commercial arrangement.'
      },
      legal: {
        reasoning: `The “${model}” offer needs clear responsibilities, sales terms and appropriate handling of customer data. This demo identifies review topics; it does not establish legal compliance.`,
        evidence: [`Target jurisdiction and audience: ${region} · ${icp}.`, priceEvidence],
        next: 'Have an appropriate expert review sales terms, data flows and any product-specific obligations.'
      },
      operations: {
        reasoning: `Delivering ${offer} requires clear ownership across the founder, suppliers and support. Capacity must be checked against promised demand before the idea becomes an operating business.`,
        evidence: [`Operating plan: ${excerpt(context.plan) || 'Not yet specified.'}`, stageEvidence],
        next: 'Map the delivery workflow, assign owners and calculate capacity for the first customer batch.'
      },
      delivery: {
        reasoning: `The proposed timeline gives “${x.name}” milestones, but dependencies can delay customer delivery. A useful pilot needs an acceptance test and explicit responsibility for each prerequisite.`,
        evidence: [`Demo milestones: ${excerpt(context.plan) || 'Not yet specified.'}`, financialEvidence],
        next: 'Define the first delivery milestone, its dependencies and the customer acceptance criteria.'
      },
      support: {
        reasoning: `The “${model}” offer needs an onboarding and support approach that customers can rely on. Service effort and repeat usage affect the economics as well as retention.`,
        evidence: [priceEvidence, `Target user: ${icp}.`],
        next: 'Document onboarding, the main support requests and a realistic response commitment.'
      },
      data: {
        reasoning: `The review separates saved assumptions from simulated outcomes. ${stage === 1 ? 'An idea score compares concepts; it does not measure customer demand.' : stage === 2 ? 'An offer and channel plan do not establish conversion performance.' : stage === 3 ? 'Visits, replies and subscriptions measure different levels of interest.' : 'Preorders and their value do not establish collected revenue.'}`,
        evidence: [stageEvidence, `Evaluation cohort: the same saved brief and idea ID ${number(x.id)}.`],
        next: 'Define each metric, its source and the condition under which it counts as a qualified signal.'
      },
      risk: {
        reasoning: `“${x.name}” depends on customer demand, delivery capacity and the stated cash-flow assumptions. This independent review looks for an assumption that could reverse the selection decision.`,
        evidence: [financialEvidence, `Desired payback: ${number(p.roi)} months; modeled payback: ${payback}.`],
        next: 'List the three biggest assumptions and test the one with the greatest downside first.'
      }
    };
    const details = briefing[agent.id] || {
      reasoning: `This review considers ${agent.role || 'the assigned expertise'} for “${x.name}” using the saved brief and the ${STAGES[stage - 1]} context.`,
      evidence: [audienceEvidence, stageEvidence],
      next: stageNext
    };
    const verdict = agent.score >= 85 ? 'The simulated score indicates a strong starting point with assumptions still to verify.'
      : agent.score >= 75 ? 'The simulated score indicates a workable starting point that needs more evidence.'
      : 'The simulated score indicates that important gaps need attention before progressing.';
    const phaseFocus = [
      {
        Product: 'the product review prioritizes the customer problem and whether this solution deserves a pilot',
        Capital: 'the capital review prioritizes whether the concept fits the available budget and desired payback',
        Growth: 'the growth review prioritizes a specific audience and an initial test of demand',
        Operations: 'the operations review prioritizes constraints that could make the concept impractical'
      },
      {
        Product: 'the product review prioritizes a clearly scoped offer and acceptance criteria for the first customer',
        Capital: 'the capital review prioritizes launch costs, pricing assumptions and funding the first customer deliveries',
        Growth: 'the growth review prioritizes the ideal customer, offer, pricing and route to first customers',
        Operations: 'the operations review prioritizes assigned owners, delivery dependencies and the requirements to launch'
      },
      {
        Product: `the product review treats ${number(x.replies)} demo replies as provisional feedback on the offer, rather than proof of product–market fit`,
        Capital: `the capital review compares the campaign's ${number(x.visits)} demo visits with the assumed spending; actual acquisition costs remain unverified`,
        Growth: `the growth review compares ${number(x.replies)} demo replies and ${number(x.subscribers)} subscriptions with the audience reached`,
        Operations: `the operations review checks how ${number(x.visits)} demo visits become replies and subscriptions, and whether those signals are consistently defined`
      },
      {
        Product: `the product review prioritizes whether the promised scope can satisfy the ${number(x.preorders)} simulated preorder commitments`,
        Capital: `the capital review separates the value of ${number(x.preorders)} simulated preorders from collected cash and tests downside assumptions`,
        Growth: `the growth review prioritizes buyer qualification and confirmed terms behind the ${number(x.preorders)} simulated preorders`,
        Operations: `the operations review prioritizes delivery capacity, responsibilities and the risks behind ${number(x.preorders)} simulated preorders`
      }
    ];
    const focus = phaseFocus[stage - 1][agent.category] || 'the review prioritizes the available evidence and the next validation decision';
    const stageFocus = `At ${STAGES[stage - 1]}, ${focus}.`;
    return {...details, reasoning: `${details.reasoning} ${stageFocus} ${verdict}`};
  }


const AgentEvaluations = {scores, average};
function businessKind(industry){const value=String(industry||'').toLocaleLowerCase();return value.includes('dropshipping')?'dropshipping':value.includes('affiliate')||value.includes('referral')?'affiliate':value.includes('robot')?'robot':'custom';}
function forgeDemoContext(params){return {kind:'custom',names:['AI evidence assistant','AI exception triage','AI compliance copilot','AI quality intelligence','AI supplier review','AI workflow audit','AI maintenance intelligence','AI contract evidence','AI service operations','AI risk prioritization'],segments:['for manufacturing SMEs','for procurement teams','for compliance teams','for operations directors','for quality teams','for European business groups'],prices:[6000,9000,12000,18000,24000,6000,9000,12000,18000,24000],icp:['Procurement director','Quality director','Compliance lead','Operations director'],model:'B2B AI · paid pilot → three annual subscription tiers',offer:'a proprietary domain-AI workflow with an agreed paid pilot',problem:'Business teams need auditable decisions over fragmented domain evidence. This synthetic scenario is a hypothesis, not researched demand.',solution:'An owned domain RAG pipeline over licensed business documents, with versioned retrieval, evaluation cases and human review. Model ownership, data rights and measured performance require real evidence.',channels:'LinkedIn only: explainer-video posts, reviewed captions and B2B enquiry capture on the existing or prepared website.',plan:'Research the B2B buyer; version the domain corpus and evaluation set; review the LinkedIn explainer; agree pilot scope and criteria; assess the outcome and guarantee before annual conversion. All demo outcomes are synthetic.'};}
function forgeDemoVenture(params,index=0){const price=6000+index%5*3000;return {customerType:'B2B',buyerRole:forgeDemoContext(params).icp[index%4],aiFirstWorkflow:'A proprietary domain AI retrieves licensed business evidence, prioritizes exceptions and drafts auditable recommendations for human review.',proprietaryModel:{status:'planned',approach:'owned_domain_rag',purpose:'Owned domain retrieval and evaluation assets for the entered B2B industry.',baseModelAndRights:'A licensed foundation model; base-model weight ownership is not claimed.',trainingDataAndRights:'Synthetic licensed corpus in this demo; actual consent and source rights must be documented.',trainingPlan:'Version the domain corpus, retrieval pipeline and evaluation suite before a real release.',evaluationPlan:'Compare evidence accuracy and task completion against a manual baseline on a held-out case set.',ownershipPlan:'Record company rights to the domain data, pipeline code and evaluation artifacts separately from base-model licences.'},paidPilot:{grossPriceEur:4000,durationDays:30,assessmentWindowDays:14,scope:'A supervised single-team domain-AI pilot on a bounded licensed document collection.',criteria:[{metric:'Evidence accuracy',baseline:'Manual baseline measured on the agreed set',target:'At least 95% supported answers',measurement:'Blind review of the same held-out cases with recorded source evidence.'},{metric:'Review time',baseline:'Ten minutes per case',target:'At most five minutes per case',measurement:'Compare timed case reviews before and after the pilot.'}],guarantee:'full_refund_if_agreed_criteria_not_met'},annualTiers:[{id:'starter',name:'Starter',annualPriceEur:price,scope:'A single business team and one supervised domain workflow.',limits:'One team and one licensed domain collection.'},{id:'growth',name:'Growth',annualPriceEur:price*2,scope:'Several teams with shared domain workflows and evaluation reports.',limits:'Three teams and five licensed collections.'},{id:'enterprise',name:'Enterprise',annualPriceEur:price*4,scope:'An agreed company deployment, data boundaries and service ownership.',limits:'Named business units and separately agreed service scope.'}],referral:{grossPilotSharePercent:50,eligibility:'fully_paid_after_guarantee_closed_without_refund'}};}
function forgeDemoDetails(params,index){const venture=forgeDemoVenture(params,index);return {forgeVenture:venture,price:venture.annualTiers[0].annualPriceEur,monthlyCash:null,cashFlowKnown:false,modelEvidenceStatus:'planned',dataKind:'synthetic_demo'};}
function forgeDemoSales(idea,index=0){const {preorders,...clean}=idea;return {...clean,pilotDemo:{paidPilots:3,grossReceiptsEur:12000,refundsEur:4000,netPilotReceiptsEur:8000,successfulClosedPilots:1,openPilots:1,refundedPilots:1,referralEligibleEur:2000,annualOffers:1,annualReceiptsEur:0,label:'Synthetic lifecycle example; no actual customers, money or model evaluation'}};}

function calculation(state) {
const names=['Cobot palletizing','Vision QC platform','Robot-as-a-Service','AMR warehouse logistics','Robotic welding','Automated packaging','Robot cell servicing','Digital twin','Order picking robot','Cobot operator training','Modular grippers','Predictive maintenance','Robotic sorting','Laboratory automation','Mobile inspection'];
const segments=['for small businesses','for the food sector','for the automotive industry','for distribution centers','for the metal industry','for the electronics industry','for the pharmaceutical sector'];
function hash(s){let n=0;for(const c of s)n=(n*31+c.charCodeAt(0))>>>0;return n;}
function ideaContext(){
 if(state.params.forgePolicyVersion===1)return forgeDemoContext(state.params);
 const kind=businessKind(state.params.industry);
 if(kind==='custom')return {kind,names:['Specialist consulting','Managed service','Customer training','Product customization','Maintenance service','Equipment rental','Quality review','Planning support','Subscription service','Local delivery','Partner marketplace','Research service','Workflow support','Digital resources','Customer support'],segments:['for small businesses','for independent professionals','for local organizations','for growing teams','for established companies','for new customers','for specialist buyers'],prices:[500,1200,150,350,450,250,800,600,90,300,75,900,400,50,200],icp:['Business owner','Team manager','Independent professional','Service buyer'],model:'Industry-specific products and services',offer:'a proposed industry-specific product or service',problem:'The project brief suggests customer needs to investigate. The simulation does not establish demand or verified industry facts.',solution:'An illustrative offer, a small customer test and a delivery process adapted to the chosen industry.',channels:'Customer interviews, relevant professional communities, partnerships and a focused test page.',plan:'The founder defines the offer, a delivery owner prepares a small pilot, marketing tests the message and finance checks the assumptions. Demo timeline: customer research in 2 weeks, pilot preparation in 3 weeks and market testing in 4 weeks.'};
 if(kind==='dropshipping')return {kind,names:['Desk organizers','Home office accessories','Travel organizers','Smart kitchen equipment','Pet supplies','Fitness accessories','Home decor','Eco-friendly accessories','Personalized gifts','LED lighting','Phone accessories','Camping equipment','Practical household tools','Personal care accessories','Hobby equipment'],segments:['for home offices','for young families','for travel enthusiasts','for small apartments','for active shoppers','for gifts','for creative users'],prices:[39,59,29,69,45,55,49,35,65,79,25,89,49,35,59],icp:['Home office shopper','Online shopper','Home goods shopper','Gift shopper'],model:'Online sales',problem:'Online shoppers want practical products, clear information and reliable delivery. We test the problem through offer quality, pricing and the buying experience.',solution:'A test store, a curated product catalog, partner suppliers, an ordering flow and customer support.',channels:'Instagram, search, content and email. Catalog: a core product, bundles and accessories.',plan:'The founder manages the assortment and decisions, marketing manages ads, the partner ships products and support tracks orders. Demo timeline: supplier checks in 2 weeks, store in 3 weeks, campaign testing in 4 weeks.'};
 if(kind==='affiliate')return {kind,names:['Home office guide','Ergonomic chair comparisons','Headphone reviews','Smart home guide','Laptop accessory recommendations','Monitor comparisons','Travel accessory guide','Photography equipment reviews','Kitchen equipment recommendations','Fitness device guide','E-reader comparisons','Gaming equipment recommendations','Office lighting reviews','Hobby equipment guide','Household tool comparisons'],segments:['for beginners','for small budgets','for advanced users','for remote work','for freelancers','for small teams','for shoppers in DACH'],prices:[12,18,8,15,6,20,5,24,7,10,6,16,5,9,8],icp:['Buying guide reader','Comparison shopper','Newsletter subscriber','Search visitor'],model:'Affiliate commission',problem:'Shoppers struggle to choose between competing products. The idea adds value through clear content and help with buying decisions.',solution:'A content website with comparisons, reviews and demo affiliate recommendations. There is no active affiliate account or confirmed commission revenue.',channels:'Organic search, a newsletter and social media. Catalog: guides, comparisons and reviews.',plan:'The founder selects a niche, the editor prepares content, marketing tracks traffic and the analyst checks demo conversions. Demo timeline: research in 2 weeks, initial content in 4 weeks, audience testing in 4 weeks.'};
 return {kind,names,segments,prices:[18500,4200,12500,28000,35000,16000,2900,6400,22000,1200,3400,4800,19000,25000,7800],icp:['Operations director','Quality manager','Production director','Logistics manager'],model:'B2B sales + service',problem:'Manufacturers struggle with repetitive tasks, workforce availability and consistent quality.',solution:'A modular robotic solution with sensors, integration and training. A pilot cell with performance monitoring and a service package.',channels:'Direct B2B sales, LinkedIn and email. Catalog: a core package, integration and annual servicing.',plan:'The founder owns the decisions. The technical team runs the pilot, sales manages customers, and finance and legal agents provide assessments. Demo timeline: research in 2 weeks, pilot in 6 weeks, sales testing in 4 weeks.'};
}
function allIdeas(){const params=simulationParams(state.params),seed=hash(JSON.stringify(params)),ctx=ideaContext();return Array.from({length:Number.isInteger(state.params.planCount)&&state.params.planCount>=1&&state.params.planCount<=100?state.params.planCount:(state.params.forgePolicyVersion===1?10:100)},(_,i)=>{
 const proposal=simulationProposal(ctx,i,state.params),name=state.params.planCount===1?state.params.name:proposal.name;
 const rating=phase=>AgentEvaluations.average(AgentEvaluations.scores(state.params,i+1,phase));
 const price=ctx.prices[proposal.nameIndex],units=ctx.kind==='dropshipping'?100:ctx.kind==='affiliate'?120:1;
 return {id:i+1,name,score:rating(1),gtmScore:rating(2),marketingAgentScore:rating(3),salesScore:rating(4),metricScore:65+(hash('m'+seed+i)%300)/10,marketingScore:Math.round((rating(3)*.4+(65+(hash('m'+seed+i)%300)/10)*.6)*10)/10,price,investment:Math.round(state.params.capital*(.5+((i+1)%6)*.06)),monthlyCash:Math.round(price*units*(ctx.kind==='dropshipping'?.25:.6+((i+1)%5)*.1)),icp:ctx.icp[proposal.icpIndex],...(proposal.innovationApproach?{innovationApproach:proposal.innovationApproach}:{}),...(proposal.ideaScope?{ideaScope:proposal.ideaScope}:{}),visits:1800+hash('v'+seed+i)%6500,replies:20+hash('e'+seed+i)%160,subscribers:80+hash('s'+seed+i)%600,...(state.params.forgePolicyVersion===1?forgeDemoDetails(state.params,i):{})};
});}
function rankedIdeas(stage,all=false){let ideas=allIdeas();for(let current=1;current<=stage;current++){const key=['score','gtmScore','marketingScore','salesScore'][current-1];ideas.sort((a,b)=>b[key]-a[key]||a.id-b.id);if(current===4)return ideas.map((x,i)=>state.params.forgePolicyVersion===1?forgeDemoSales(x,i):({...x,preorders:Math.max(3,25-i+hash('o'+x.id)%10)}));if(current===stage&&all)return ideas;ideas=ideas.slice(0,state.params.forgePolicyVersion===1?Math.max(1,Math.ceil((state.params.planCount||10)*[1,.6,.4,.2][current])):Math.max(1,Math.ceil(ideas.length/2)));}return ideas;}
function financial(x){return {revenue:x.price*(x.preorders||0),roi:Math.round((x.monthlyCash*state.params.roi/x.investment-1)*100),payback:Math.round(x.investment/x.monthlyCash*10)/10};}

return {allIdeas, rankedIdeas, ideaContext};
}

export function generateStage(record, stage, generatedAt = Date.now()) {
  if (!Number.isInteger(stage) || stage < 1 || stage > 4) throw new Error('Invalid stage');
  const domain = calculation(record);
  const continuation = stage > 1 && Array.isArray(record.results?.[1]?.ideas) && Array.isArray(record.results?.[stage - 1]?.selectedIds);
  let ideas, selectedIds;
  if (continuation) {
    const simulated = new Map(domain.allIdeas().map(idea => [idea.id, idea]));
    const accepted = new Set(record.results[stage - 1]?.selectedIds || []);
    ideas = (record.results[stage - 1].ideas||record.results[1].ideas).filter(idea => accepted.has(idea.id)).map(idea => {
      const metrics = simulated.get(idea.id);
      return {...metrics, ...idea, gtmScore:metrics.gtmScore, marketingAgentScore:metrics.marketingAgentScore,
        metricScore:metrics.metricScore, marketingScore:metrics.marketingScore, salesScore:metrics.salesScore,
        visits:metrics.visits, replies:metrics.replies, subscribers:metrics.subscribers};
    });
    const ranking = stage === 2 ? 'gtmScore' : stage === 4 ? 'salesScore' : 'marketingScore';
    ideas.sort((a,b) => b[ranking] - a[ranking] || a.id - b.id);
    if (stage === 4) ideas = ideas.map((idea,index) => record.params.forgePolicyVersion===1?forgeDemoSales(idea,index):({...idea,preorders:Math.max(3,25-index+hash('o'+idea.id)%10)}));
    selectedIds = ideas.slice(0,stage === 4 ? ideas.length : record.params.forgePolicyVersion===1?Math.max(1,Math.ceil((record.params.planCount||10)*[1,.6,.4,.2][stage])):Math.max(1,Math.ceil(ideas.length/2))).map(idea => idea.id);
  } else {
    ideas = domain.rankedIdeas(stage, true);
    selectedIds = domain.rankedIdeas(stage).map(idea => idea.id);
  }
  const evaluations = Object.fromEntries(ideas.map(idea => {
    const context = idea.plan ? {...domain.ideaContext(),problem:idea.plan.problem,solution:idea.plan.solution,model:idea.plan.businessModel,channels:idea.plan.goToMarket} : domain.ideaContext();
    const view = evaluationContext({business:record, idea, stage, context});
    return [idea.id, scores(record.params, idea.id, stage).map(agent => ({
      ...agent, ...assessment(agent, view), provider:'simulation', model:'deterministic-v1', generatedAt
    }))];
  }));
  return {stage, provider:'simulation', generatedAt, ideas, selectedIds, evaluations,agentCount:scores(record.params,1,stage).length,agentIds:scores(record.params,1,stage).map(agent=>agent.id)};
}
export const phaseDurations = [18000, 20000, 24000, 22000];
export const agentDefinitions = AGENTS;
