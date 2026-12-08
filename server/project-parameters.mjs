export const INNOVATION_LEVELS={
  standard:'Established, proven business models using familiar products, services and delivery methods.',
  incremental:'Practical incremental improvements to an established offer, process or customer experience.',
  innovative:'Meaningfully differentiated offers or business models with identifiable customer benefits.',
  disruptive:'Alternative economics or delivery models that challenge established approaches, with adoption risks made explicit.',
  breakthrough:'Ambitious technical or business advances whose feasibility and evidence gaps require explicit validation.',
  new_category:'Potentially new market categories requiring clear explanations of customer education, adoption and category-creation risk.'
};
export const IDEA_DIVERSITIES={
  concentrated:'Concentrate on one customer problem and a narrow customer group. Produce 100 distinct substantive variations in offer, delivery, pricing or implementation; avoid cosmetic renamings.',
  focused:'Explore closely related customer problems and adjacent niches around a coherent opportunity. Produce 100 distinct proposals.',
  balanced:'Balance depth and breadth across related customer problems and segments. Produce 100 distinct proposals.',
  broad:'Explore multiple customer segments, customer problems and commercial approaches across the chosen industry. Produce 100 distinct proposals.',
  wide:'Explore widely across customer segments and the industry value chain, including different offers, delivery models and business models. Produce 100 distinct proposals.'
};
export function canonicalBrief(params){
  const result={...params};
  if(result.innovationLevel===undefined||result.innovationLevel==='standard')delete result.innovationLevel;
  if(result.ideaDiversity===undefined||result.ideaDiversity==='balanced')delete result.ideaDiversity;
  return result;
}
export function ideationSettings(params){
  const innovationLevel=params.innovationLevel||'standard',ideaDiversity=params.ideaDiversity||'balanced';
  if(!Object.hasOwn(INNOVATION_LEVELS,innovationLevel)||!Object.hasOwn(IDEA_DIVERSITIES,ideaDiversity))throw new Error('Unsupported project ideation settings');
  return {innovationLevel,innovationDescription:INNOVATION_LEVELS[innovationLevel],ideaDiversity,diversityDescription:IDEA_DIVERSITIES[ideaDiversity],
    generationDirective:'Respect the requested novelty and diversity while staying inside the chosen industry, region, founder constraints and capital budget. Novelty is a design target, never proof of originality, technical feasibility, demand or returns. Mark unproven claims and validation needs explicitly.',
    evaluationDirective:'Assess each proposal against the requested novelty level and the intended diversity of the full portfolio. Do not automatically reward innovation or penalize a proven standard model. Judge customer value, evidence, feasibility, economics and fit; identify unsupported novelty claims and adoption risks.'};
}
export function publicIdeationKeywords(params){
  const innovation={incremental:'incremental improvement',innovative:'differentiated innovation',disruptive:'disruptive business models',breakthrough:'breakthrough technology',new_category:'new market category'};
  const diversity={concentrated:'one customer problem variants',focused:'related customer niches',broad:'multiple customer segments',wide:'industry value chain opportunities'};
  return [innovation[params.innovationLevel],diversity[params.ideaDiversity]].filter(Boolean).join(' ');
}
// Proposal labels are model-generated from the full brief. Exclude tokens from
// private founder fields before using a label in an external search query.
export function publicPlanSearchTerms(params,plan){
  const tokens=value=>String(value||'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_]+/gu)||[];
  const publicTokens=new Set(tokens(params.industry+' '+params.region));
  const privateTokens=new Set(tokens([params.name,params.advantages,params.notes,params.linkedin,params.website,params.capital].join(' ')).filter(token=>!publicTokens.has(token)));
  return [...new Set(tokens(plan.name).filter(token=>token.length>=3&&!/^\d+$/.test(token)&&!privateTokens.has(token)))].join(' ').slice(0,80);
}
